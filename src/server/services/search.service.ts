// Usar servicio de imágenes en lugar de server action

import { and, asc, desc, like, or, sql } from 'drizzle-orm';
import { Effect } from 'effect';
import { db, getDbClient } from '@/lib/drizzle';
import { FTS_ROWID_SLOT, isFts5Enabled } from '@/lib/drizzle/fts5';
import { audios, documents, images, videos } from '@/lib/drizzle/schema/index';
import { serverLogger } from '@/lib/logger/server-logger';
import { convertServerImageToFileItem, type ServerImage } from '@/services/image/converter.service';
import { favoriteService } from '@/services/favorite/favorite.service';
import { visibleAssetLifecycleCondition } from '@/services/media-core/canonical-media-persistence';
import { getAll } from '@/services/image/image.service.effect';
import { FavoriteEntityType } from '@/types/entities/favorite';
import type { FileItem } from '@/types/files';

const log = serverLogger.withContext('SearchService');

export async function searchImages(query: string, limit = 100, offset = 0): Promise<FileItem[]> {
	try {
		log.debug('🔎 Buscando imágenes', { query });
		const result = await Effect.runPromise(getAll({ search: query, limit, offset }));
		const items = result.images.map((img: any) => convertServerImageToFileItem(img as unknown as ServerImage));
		return items;
	} catch (error) {
		log.error('❌ Error buscando imágenes', error);
		return [];
	}
}

export type SearchEngine = 'fts5' | 'like';

export interface SearchFilesResult {
	engine: SearchEngine;
	items: Array<{ id: string; name: string; path: string; tags: string; score?: number }>;
	total: number;
}

/**
 * Turns free text into an FTS5 query over the `content` column (name, path and cheap text).
 * Every token is a quoted prefix term, so type-ahead "suns" finds "sunset" and FTS syntax in
 * user input stays inert. Returns null when the input has no indexable token.
 */
export function toFtsPrefixQuery(query: string): string | null {
	const terms = query.match(/[\p{L}\p{N}\p{M}]+/gu);
	return terms ? terms.map((term) => `content:"${term}"*`).join(' ') : null;
}

/** Same visibility as visibleAssetLifecycleCondition: legacy rows stay visible, tombstoned Assets do not. */
const VISIBLE_ASSET_SQL = (assetId: string) =>
	`NOT EXISTS (SELECT 1 FROM Asset x WHERE x.id = ${assetId} AND x.status = 'deleted')`;

const FTS_FILES_FROM = `FROM files_fts
LEFT JOIN Image i ON files_fts.entity_type = 'image' AND i.id = files_fts.entity_id
LEFT JOIN Video v ON files_fts.entity_type = 'video' AND v.id = files_fts.entity_id
LEFT JOIN Audio a ON files_fts.entity_type = 'audio' AND a.id = files_fts.entity_id
LEFT JOIN Document d ON files_fts.entity_type = 'document' AND d.id = files_fts.entity_id
WHERE files_fts MATCH ? AND COALESCE(i.id, v.id, a.id, d.id) IS NOT NULL
AND ${VISIBLE_ASSET_SQL('COALESCE(i.assetId, v.assetId, a.assetId, d.assetId)')}`;

const LIKE_FILES_FROM = `FROM (
SELECT id, assetId, name, path FROM Image UNION ALL
SELECT id, assetId, name, path FROM Video UNION ALL
SELECT id, assetId, name, path FROM Audio UNION ALL
SELECT id, assetId, name, path FROM Document) m
WHERE (m.name LIKE ? OR m.path LIKE ?) AND ${VISIBLE_ASSET_SQL('m.assetId')}`;

async function querySearchFiles(match: string | null, query: string, limit: number, offset: number) {
	const client = getDbClient();
	if (!client) throw new Error('client.execute no disponible');
	const args = match ? [match] : [`%${query}%`, `%${query}%`];
	const [page, count] = await Promise.all([
		client.execute({
			sql: match
				? `SELECT COALESCE(i.id, v.id, a.id, d.id), COALESCE(i.name, v.name, a.name, d.name), COALESCE(i.path, v.path, a.path, d.path), bm25(files_fts) AS score ${FTS_FILES_FROM} ORDER BY score, files_fts.rowid LIMIT ? OFFSET ?`
				: `SELECT m.id, m.name, m.path ${LIKE_FILES_FROM} ORDER BY m.name, m.id LIMIT ? OFFSET ?`,
			args: [...args, limit, offset],
		}),
		client.execute({ sql: `SELECT COUNT(1) ${match ? FTS_FILES_FROM : LIKE_FILES_FROM}`, args }),
	]);
	return {
		items: page.rows.map((row: any) => ({
			id: String(row[0]),
			name: String(row[1]),
			path: String(row[2]),
			tags: '[]',
			...(match ? { score: Number(row[3]) } : {}),
		})),
		total: Number(count.rows[0]?.[0] ?? 0),
	};
}

export async function searchFilesFts(query: string, limit = 50, offset = 0): Promise<SearchFilesResult> {
	const started = performance.now();
	const match = isFts5Enabled() ? toFtsPrefixQuery(query) : null;
	let result: Omit<SearchFilesResult, 'engine'> | null = null;
	if (match) {
		try {
			result = await querySearchFiles(match, query, limit, offset);
		} catch (error) {
			log.warn('search.fts.error', { query, error });
		}
	}
	const engine: SearchEngine = result ? 'fts5' : 'like';
	result ??= await querySearchFiles(null, query, limit, offset);
	log.debug('search.fts', {
		query,
		rows: result.items.length,
		engine,
		ms: Math.round((performance.now() - started) * 100) / 100,
	});
	return { ...result, engine };
}

// === NUEVA FUNCIÓN: BÚSQUEDA GLOBAL UNIFICADA ===

export type SearchResultType = 'image' | 'video' | 'audio' | 'document';

export interface SearchResponse {
	engine: SearchEngine;
	query: string;
	results: Array<{
		type: SearchResultType;
		data: any;
	}>;
	total: number;
	type: SearchResultType | 'all';
}

const UNIFIED_SOURCES = {
	image: { table: images, favoriteType: FavoriteEntityType.IMAGE },
	video: { table: videos, favoriteType: FavoriteEntityType.VIDEO },
	audio: { table: audios, favoriteType: FavoriteEntityType.AUDIO },
	document: { table: documents, favoriteType: FavoriteEntityType.DOCUMENT },
} as const;

async function searchTypeUnified(
	type: SearchResultType,
	query: string,
	match: string | null,
	limit: number,
	offset: number
) {
	const { table, favoriteType } = UNIFIED_SOURCES[type];
	// Unary + keeps SQLite on the createdAt index and probes the rowid-only FTS hit set, so a common
	// prefix stops after `limit` rows instead of sorting every hit, and no FTS content row is read.
	const textCondition = match
		? sql`+${table}.rowid IN (SELECT rowid / 4 FROM files_fts WHERE files_fts MATCH ${match} AND rowid % 4 = ${FTS_ROWID_SLOT[type]})`
		: or(like(table.name, `%${query}%`), like(table.path, `%${query}%`));
	const rows = await db
		.select()
		.from(table)
		.where(and(textCondition, visibleAssetLifecycleCondition(table.assetId)))
		.orderBy(desc(table.createdAt), asc(table.id))
		.limit(limit)
		.offset(offset);
	const projected = await favoriteService.projectEntities(favoriteType, rows);
	return projected.map((data: any) => ({ type, data }));
}

export async function performSearch(
	query: string,
	type: 'all' | SearchResultType,
	limit = 50,
	offset = 0
): Promise<SearchResponse> {
	if (!query.trim()) {
		return { engine: 'like', query, type, total: 0, results: [] };
	}

	const typesToSearch: SearchResultType[] = type === 'all' ? ['image', 'video', 'audio', 'document'] : [type];
	const run = async (match: string | null) =>
		(await Promise.all(typesToSearch.map((t) => searchTypeUnified(t, query, match, limit, offset)))).flat();

	const match = isFts5Enabled() ? toFtsPrefixQuery(query) : null;
	let results: SearchResponse['results'] | null = null;
	if (match) {
		try {
			results = await run(match);
		} catch (error) {
			log.warn('search.unified.fts.error', { query, error });
		}
	}
	const engine: SearchEngine = results ? 'fts5' : 'like';
	results ??= await run(null);

	return { engine, query, type, total: results.length, results };
}
