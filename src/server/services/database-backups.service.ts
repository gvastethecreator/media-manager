import { execFile } from 'node:child_process';
import { mkdir, readdir, readFile, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { requireDatabaseUrl, resolveLocalDatabaseFilePath } from '@/lib/drizzle/database-url';

// The verified backup/restore logic lives in the db:backup CLI (scripts/db/safe-backup.ts). It runs in a
// child process because it spawns its own SQLite helper scripts and must not hold file handles in the API.
const BACKUP_CLI = resolve(process.cwd(), 'scripts/db/safe-backup.ts');
const BACKUP_ID = /^media-manager-backup-[0-9A-Za-z-]+\.sqlite$/;
const MANIFEST_SUFFIX = '.manifest.json';
const runFile = promisify(execFile);

export type BackupSummary = {
	appVersion: string | null;
	byteSize: number;
	createdAt: string;
	id: string;
	restoreVerified: boolean;
	schemaVersion: number | null;
	sha256: string;
};

export type BackupOperation = {
	backupId: string | null;
	finishedAt: string | null;
	kind: 'create' | 'restore';
	message: string | null;
	restoredFile: string | null;
	startedAt: string;
	status: 'failed' | 'running' | 'succeeded';
};

export class BackupRequestError extends Error {
	constructor(
		readonly status: number,
		readonly code: string,
		message: string
	) {
		super(message);
	}
}

// ponytail: one in-process operation slot; a second API process would need a lock file in the backup dir.
let currentOperation: BackupOperation | null = null;

function resolveDatabaseFile(environment: Record<string, string | undefined>): string {
	const databasePath = resolveLocalDatabaseFilePath(requireDatabaseUrl(environment));
	if (!databasePath) {
		throw new BackupRequestError(503, 'BACKUPS_UNAVAILABLE', 'Backups require a local SQLite database.');
	}
	return databasePath;
}

export function resolveBackupDirectory(environment: Record<string, string | undefined> = process.env): string {
	const configured = environment.MEDIA_MANAGER_BACKUP_DIR?.trim();
	return configured ? resolve(configured) : join(dirname(resolveDatabaseFile(environment)), 'backups');
}

async function runBackupCli(args: string[]): Promise<Record<string, unknown>> {
	if (!(await stat(BACKUP_CLI).catch(() => null))) {
		throw new Error('The backup tool is not available in this runtime (scripts/db/safe-backup.ts is missing).');
	}
	try {
		const { stdout } = await runFile(process.execPath, [BACKUP_CLI, ...args, '--json'], {
			cwd: process.cwd(),
			env: process.env,
			maxBuffer: 16 * 1024 * 1024,
			windowsHide: true,
		});
		return JSON.parse(stdout) as Record<string, unknown>;
	} catch (error) {
		const stderr = String((error as { stderr?: unknown }).stderr ?? '').trim();
		throw new Error(stderr.replace(/^Error:\s*/, '') || (error instanceof Error ? error.message : String(error)));
	}
}

export async function listBackups(directory = resolveBackupDirectory()): Promise<BackupSummary[]> {
	const names = await readdir(directory).catch((error: NodeJS.ErrnoException) => {
		if (error.code === 'ENOENT') return [] as string[];
		throw error;
	});
	const present = new Set(names);
	const backups: BackupSummary[] = [];
	for (const name of names) {
		const id = name.slice(0, -MANIFEST_SUFFIX.length);
		if (!(name.endsWith(MANIFEST_SUFFIX) && BACKUP_ID.test(id) && present.has(id))) continue;
		const manifest = await readFile(join(directory, name), 'utf8')
			.then((text) => JSON.parse(text) as Record<string, unknown>)
			.catch(() => null);
		if (
			!manifest ||
			manifest.backupFile !== id ||
			typeof manifest.sha256 !== 'string' ||
			typeof manifest.createdAt !== 'string'
		) {
			continue;
		}
		backups.push({
			appVersion: typeof manifest.appVersion === 'string' ? manifest.appVersion : null,
			byteSize: (await stat(join(directory, id))).size,
			createdAt: manifest.createdAt,
			id,
			restoreVerified: manifest.restoreVerified === true,
			schemaVersion: typeof manifest.schemaVersion === 'number' ? manifest.schemaVersion : null,
			sha256: manifest.sha256,
		});
	}
	return backups.sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}

export function getBackupOperation(): BackupOperation | null {
	return currentOperation;
}

function startOperation(
	kind: BackupOperation['kind'],
	backupId: string | null,
	work: () => Promise<{ backupId: string | null; restoredFile: string | null }>
): BackupOperation {
	if (currentOperation?.status === 'running') {
		throw new BackupRequestError(409, 'BACKUP_OPERATION_RUNNING', 'Another backup operation is still running.');
	}
	const operation: BackupOperation = {
		backupId,
		finishedAt: null,
		kind,
		message: null,
		restoredFile: null,
		startedAt: new Date().toISOString(),
		status: 'running',
	};
	currentOperation = operation;
	void work().then(
		(result) => Object.assign(operation, result, { finishedAt: new Date().toISOString(), status: 'succeeded' }),
		(error: unknown) =>
			Object.assign(operation, {
				finishedAt: new Date().toISOString(),
				message: error instanceof Error ? error.message : String(error),
				status: 'failed',
			})
	);
	return { ...operation };
}

export function startBackup(environment: Record<string, string | undefined> = process.env): BackupOperation {
	const databasePath = resolveDatabaseFile(environment);
	const directory = resolveBackupDirectory(environment);
	return startOperation('create', null, async () => {
		const result = await runBackupCli(['backup', '--database', databasePath, '--output', directory]);
		const backupPath = String(result.backupPath ?? '');
		return { backupId: backupPath.split(/[\\/]/).pop() ?? null, restoredFile: null };
	});
}

export async function startRestore(
	backupId: string,
	environment: Record<string, string | undefined> = process.env
): Promise<BackupOperation> {
	if (!BACKUP_ID.test(backupId)) {
		throw new BackupRequestError(400, 'INVALID_BACKUP_ID', 'Backup id is not valid.');
	}
	const directory = resolveBackupDirectory(environment);
	if (!(await listBackups(directory)).some((backup) => backup.id === backupId)) {
		throw new BackupRequestError(404, 'BACKUP_NOT_FOUND', 'Backup not found.');
	}
	const timestamp = new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-');
	const restoredFile = `${backupId.slice(0, -'.sqlite'.length)}.restored-${timestamp}.sqlite`;
	const restoredDirectory = join(directory, 'restored');
	return startOperation('restore', backupId, async () => {
		await mkdir(restoredDirectory, { recursive: true });
		// The CLI verifies hash, integrity and counts, and refuses to overwrite an existing output file.
		await runBackupCli([
			'restore',
			'--backup',
			join(directory, backupId),
			'--output',
			join(restoredDirectory, restoredFile),
		]);
		return { backupId, restoredFile };
	});
}
