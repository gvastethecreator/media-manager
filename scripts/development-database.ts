import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { resolveLocalDatabaseFilePath } from '../src/lib/drizzle/database-url';
import { applyProductionDatabaseMigrations } from './apply-production-database';

/** Development and E2E open the personal library only when this is exactly `1`. */
export const USE_REAL_DATABASE_FLAG = 'MEDIA_MANAGER_USE_REAL_DB';

const workspaceRoot = resolve(import.meta.dir, '..');
export const REAL_DATABASE_PATH = resolve(workspaceRoot, 'db.sqlite');
export const DEVELOPMENT_DATABASE_PATH = resolve(workspaceRoot, '.scratch', 'dev', 'media-manager.dev.sqlite');

type Environment = Record<string, string | undefined>;
export type DevelopmentDatabaseKind = 'custom' | 'development' | 'real';

const samePath = (left: string, right: string) =>
	process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;

export function isRealDatabaseUrl(databaseUrl: string, cwd = workspaceRoot): boolean {
	const databasePath = resolveLocalDatabaseFilePath(databaseUrl.split('?')[0], cwd);
	return databasePath !== null && samePath(databasePath, REAL_DATABASE_PATH);
}

/**
 * Chooses the database for a development process. The personal `db.sqlite` (the `.env` default) needs the
 * explicit flag; without it, development falls back to a disposable database under `.scratch/dev`.
 */
export function selectDevelopmentDatabase(environment: Environment): {
	databaseUrl: string;
	kind: DevelopmentDatabaseKind;
} {
	const configured = environment.DATABASE_URL?.trim();
	if (configured && !isRealDatabaseUrl(configured)) return { databaseUrl: configured, kind: 'custom' };
	if (configured && environment[USE_REAL_DATABASE_FLAG] === '1') return { databaseUrl: configured, kind: 'real' };
	mkdirSync(dirname(DEVELOPMENT_DATABASE_PATH), { recursive: true });
	return { databaseUrl: pathToFileURL(DEVELOPMENT_DATABASE_PATH).href, kind: 'development' };
}

/** Backups must live outside the workspace (the backup tool refuses repo paths), so development uses app data. */
export function defaultDevelopmentBackupDirectory(environment: Environment): string {
	return join(environment.LOCALAPPDATA || join(homedir(), '.local', 'share'), 'MediaManagerDev', 'backups');
}

/**
 * Selects the database and creates or upgrades its schema. The personal library is never migrated here;
 * production startup and `db:upgrade` own that, with backups.
 */
export async function prepareDevelopmentDatabase(
	environment: Environment
): Promise<{ databaseUrl: string; description: string; kind: DevelopmentDatabaseKind }> {
	const selection = selectDevelopmentDatabase(environment);
	if (selection.kind !== 'real') {
		await applyProductionDatabaseMigrations({ ...environment, DATABASE_URL: selection.databaseUrl }, workspaceRoot);
	}
	const description = {
		custom: 'DATABASE_URL override (schema migrated)',
		development: `disposable development database at ${DEVELOPMENT_DATABASE_PATH}. Set ${USE_REAL_DATABASE_FLAG}=1 to open db.sqlite`,
		real: `personal library db.sqlite (${USE_REAL_DATABASE_FLAG}=1)`,
	}[selection.kind];
	return { ...selection, description };
}
