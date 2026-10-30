import { serverLogger } from '@/lib/logger/server-logger';
import { getDbClient } from './index';

const log = serverLogger.withContext('FTS5');

let supported: boolean | null = null; // null = desconocido
let initialized = false;
let initialization: Promise<void> | null = null;
let hardDisabled = false;
let firstErrorLogged = false;

function envDisabled() {
	return process.env.DISABLE_FTS5 === '1';
}

export function isFts5Enabled() {
	return initialized && supported === true && !hardDisabled && !envDisabled();
}

async function detectSupport(client: any): Promise<boolean> {
	if (supported !== null) {
		return supported;
	}
	if (!client) {
		return false;
	}
	if (envDisabled()) {
		supported = false;
		hardDisabled = true;
		log.warn('FTS5 deshabilitado por variable de entorno DISABLE_FTS5=1');
		return false;
	}
	try {
		// Método estándar: pragma_module_list
		const res = await client.execute("SELECT 1 FROM pragma_module_list WHERE name='fts5' LIMIT 1");
		supported = res.rows.length > 0;
		if (!supported) {
			log.warn('Modulo fts5 no disponible en este build de SQLite/libsql. Se usará fallback LIKE.');
		}
		return supported;
	} catch (e) {
		supported = false;
		log.warn('No se pudo detectar soporte FTS5; asumiendo no soportado.', e);
		return false;
	}
}

// scripts/db/schema-fingerprint.ts pins this root SQL and the trigger SQL below by hash.
const CREATE_TABLE = `CREATE VIRTUAL TABLE files_fts USING fts5(
  entity_id,
  entity_type,
  name,
  content,
  tags,
  tokenize = 'unicode61 remove_diacritics 2'
)`;

/**
 * Canonical media tables that feed files_fts. Each source owns one rowid slot,
 * files_fts.rowid = source.rowid * 4 + slot, so triggers replace and delete by rowid
 * instead of scanning the FTS content for entity_id.
 */
const FTS_SOURCES = [
	{ table: 'Image', type: 'image', slot: 0, prefix: 'images', text: ['description'] },
	{ table: 'Video', type: 'video', slot: 1, prefix: 'videos', text: ['description'] },
	{ table: 'Audio', type: 'audio', slot: 2, prefix: 'audios', text: ['title', 'artist', 'album'] },
	{
		table: 'Document',
		type: 'document',
		slot: 3,
		prefix: 'documents',
		text: ['title', 'author', 'subject', 'keywords'],
	},
] as const;

type FtsSource = (typeof FTS_SOURCES)[number];

/** files_fts rowid slot per media type; search maps hits back with `rowid / 4` where `rowid % 4 = slot`. */
export const FTS_ROWID_SLOT = Object.fromEntries(FTS_SOURCES.map((source) => [source.type, source.slot])) as Record<
	FtsSource['type'],
	number
>;

function contentSql(source: FtsSource, row: string) {
	return [`${row}.name`, `${row}.path`, ...source.text.map((column) => `COALESCE(${row}.${column}, '')`)].join(
		" || ' ' || "
	);
}

function upsertSql(source: FtsSource) {
	return `INSERT OR REPLACE INTO files_fts(rowid, entity_id, entity_type, name, content, tags) VALUES (new.rowid * 4 + ${source.slot}, new.id, '${source.type}', new.name, ${contentSql(source, 'new')}, '')`;
}

const FTS_TRIGGERS = FTS_SOURCES.flatMap((source) => [
	{
		name: `${source.prefix}_ai`,
		sql: `CREATE TRIGGER ${source.prefix}_ai AFTER INSERT ON ${source.table} BEGIN ${upsertSql(source)}; END`,
	},
	{
		name: `${source.prefix}_au`,
		sql: `CREATE TRIGGER ${source.prefix}_au AFTER UPDATE OF id, name, path, ${source.text.join(', ')} ON ${source.table} BEGIN ${upsertSql(source)}; END`,
	},
	{
		name: `${source.prefix}_ad`,
		sql: `CREATE TRIGGER ${source.prefix}_ad AFTER DELETE ON ${source.table} BEGIN DELETE FROM files_fts WHERE rowid = old.rowid * 4 + ${source.slot}; END`,
	},
]);

const REBUILD = [
	'DELETE FROM files_fts',
	...FTS_SOURCES.map(
		(source) =>
			`INSERT INTO files_fts(rowid, entity_id, entity_type, name, content, tags) SELECT rowid * 4 + ${source.slot}, id, '${source.type}', name, ${contentSql(source, source.table)}, '' FROM ${source.table}`
	),
];

// In sync when every source row has its rowid-slot entry with the same id and nothing else is indexed.
const SYNC_CHECK = `SELECT
  (SELECT COUNT(1) FROM files_fts),
  ${FTS_SOURCES.map((source) => `(SELECT COUNT(1) FROM ${source.table})`).join(' + ')},
  ${FTS_SOURCES.map((source) => `(SELECT COUNT(1) FROM ${source.table} s JOIN files_fts f ON f.rowid = s.rowid * 4 + ${source.slot} AND f.entity_id = s.id)`).join(' + ')}`;

function normalizeSql(sql: unknown) {
	return String(sql ?? '')
		.replaceAll(/\s+/g, ' ')
		.trim();
}

/**
 * Idempotent startup sync: create the index, replace triggers whose SQL is not current
 * (older entity_id triggers or historical media_fts feeders), and rebuild when the index drifted.
 */
async function syncIndex(client: any) {
	const root = await client.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='files_fts'");
	const triggers = await client.execute("SELECT name, sql FROM sqlite_master WHERE type='trigger'");
	const installed = new Map(triggers.rows.map((row: any) => [String(row[0]), normalizeSql(row[1])]));
	let inSync =
		root.rows.length > 0 && FTS_TRIGGERS.every((trigger) => installed.get(trigger.name) === normalizeSql(trigger.sql));
	if (inSync) {
		const check = await client.execute(SYNC_CHECK);
		const [indexed, sources, aligned] = Array.from(check.rows[0] as ArrayLike<unknown>, Number);
		inSync = indexed === sources && aligned === sources;
	}
	if (inSync) return;

	const started = performance.now();
	await client.batch(
		[
			...(root.rows.length > 0 ? [] : [CREATE_TABLE]),
			...FTS_TRIGGERS.map((trigger) => `DROP TRIGGER IF EXISTS ${trigger.name}`),
			...FTS_TRIGGERS.map((trigger) => trigger.sql),
			...REBUILD,
		],
		'write'
	);
	log.info('FTS5 index rebuilt', { ms: Math.round(performance.now() - started) });
}

function handleInitError(e: any) {
	supported = false;
	initialized = true;
	if (!firstErrorLogged) {
		firstErrorLogged = true;
		const code = e?.code || e?.rawCode;
		if (code === 'SQLITE_ERROR' || code === 'SQLITE_MISMATCH' || code === 20) {
			log.warn('FTS5 no disponible (probable build sin módulo). Fallback LIKE. Código:', code);
		} else {
			log.error('Error inicializando FTS5', e);
		}
	}
}

async function initializeFts5() {
	const client = getDbClient();
	if (!client || initialized) {
		return;
	}
	if (!(await detectSupport(client))) {
		initialized = true;
		return;
	}
	try {
		await syncIndex(client);
		supported = true;
		initialized = true;
	} catch (e) {
		handleInitError(e);
	}
}

export async function ensureFts5Ready() {
	if (!initialization) initialization = initializeFts5();
	await initialization;
}

export function getFts5Status() {
	return { supported, initialized, disabledEnv: envDisabled() };
}
