import { Database } from 'bun:sqlite';
import { afterAll, describe, expect, it } from 'bun:test';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import request from 'supertest';
import backupsRouter from '../src/server/routes/backups';
import { sanitizeJsonResponses } from '../src/server/security/sanitize-public-payload';

const root = await mkdtemp(join(tmpdir(), 'media-manager-backups-http-'));
const databasePath = join(root, 'library.sqlite');
const backupDirectory = join(root, 'backups');
const database = new Database(databasePath);
database.run('CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT NOT NULL)');
database.run("INSERT INTO items (name) VALUES ('one'), ('two')");
database.close();
// Tooling files share one process: restore these after the suite so later files keep the runner's database.
const previousEnvironment = {
	DATABASE_URL: process.env.DATABASE_URL,
	MEDIA_MANAGER_BACKUP_DIR: process.env.MEDIA_MANAGER_BACKUP_DIR,
};
process.env.DATABASE_URL = `file:${databasePath}`;
process.env.MEDIA_MANAGER_BACKUP_DIR = backupDirectory;

const app = express();
app.use(express.json());
app.use('/api', sanitizeJsonResponses);
app.use('/api/backups', backupsRouter);

async function waitForOperation() {
	for (let attempt = 0; attempt < 300; attempt += 1) {
		const response = await request(app).get('/api/backups');
		if (response.body.operation?.status !== 'running') return response.body;
		await Bun.sleep(100);
	}
	throw new Error('backup operation did not finish');
}

afterAll(async () => {
	for (const [key, value] of Object.entries(previousEnvironment)) {
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	}
	await rm(root, { force: true, maxRetries: 40, recursive: true, retryDelay: 250 });
});

describe('database backups HTTP contract', () => {
	it('creates, lists and restores into a new file without touching the live database or accepting paths', async () => {
		const liveBefore = await readFile(databasePath);
		expect((await request(app).get('/api/backups')).body).toEqual({ backups: [], operation: null });

		const created = await request(app).post('/api/backups');
		expect(created.status).toBe(202);
		expect(created.body.operation).toMatchObject({ kind: 'create', status: 'running' });
		const afterCreate = await waitForOperation();
		expect(afterCreate.operation).toMatchObject({ kind: 'create', message: null, status: 'succeeded' });
		expect(afterCreate.backups).toHaveLength(1);
		const [backup] = afterCreate.backups;
		expect(backup).toMatchObject({ id: afterCreate.operation.backupId, restoreVerified: true });
		expect(backup.sha256).toMatch(/^[a-f0-9]{64}$/);
		expect(JSON.stringify(afterCreate)).not.toContain(root);

		for (const [id, status] of [
			['..%2F..%2Flibrary.sqlite', 400],
			['..%5Clibrary.sqlite', 400],
			['media-manager-backup-unknown.sqlite', 404],
		] as const) {
			const rejected = await request(app).post(`/api/backups/${id}/restore`);
			expect(rejected.status).toBe(status);
		}

		for (let round = 0; round < 2; round += 1) {
			const restore = await request(app).post(`/api/backups/${encodeURIComponent(backup.id)}/restore`);
			expect(restore.status).toBe(202);
			const afterRestore = await waitForOperation();
			expect(afterRestore.operation).toMatchObject({ backupId: backup.id, kind: 'restore', status: 'succeeded' });
			expect(afterRestore.operation.restoredFile).toMatch(/\.restored-.*\.sqlite$/);
			// Restores never land in the backup list or overwrite each other.
			expect(afterRestore.backups).toHaveLength(1);
			await Bun.sleep(5);
		}
		const restoredFiles = (await readdir(join(backupDirectory, 'restored'))).filter((name) => name.endsWith('.sqlite'));
		expect(restoredFiles).toHaveLength(2);
		const restored = new Database(join(backupDirectory, 'restored', restoredFiles[0] ?? ''), { readonly: true });
		expect(restored.query('SELECT name FROM items ORDER BY id').all()).toEqual([{ name: 'one' }, { name: 'two' }]);
		restored.close();
		expect(Buffer.compare(await readFile(databasePath), liveBefore)).toBe(0);
	}, 120_000);
});
