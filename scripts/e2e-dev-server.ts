#!/usr/bin/env bun
/**
 * Playwright web server for `test:e2e`: runs `dev:full` against a fresh temporary database and media root.
 * It ignores DATABASE_URL and MEDIA_MANAGER_USE_REAL_DB from `.env` or the shell, so E2E never opens db.sqlite.
 */
import { mkdir, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { USE_REAL_DATABASE_FLAG } from './development-database';

// Playwright stops this server with a hard kill, so cleanup cannot run on exit. E2E uses fixed ports and cannot
// run twice at once: reuse one ignored directory and wipe it on every start instead.
const temporaryRoot = resolve(import.meta.dir, '..', '.scratch', 'e2e-run');
await rm(temporaryRoot, { force: true, recursive: true });
await mkdir(temporaryRoot, { recursive: true });
const mediaRoot = join(temporaryRoot, 'media');
await Promise.all([mkdir(mediaRoot), mkdir(join(temporaryRoot, 'uploads'))]);

// Specs browse /folders/cursed-dump; tests/e2e/fixtures/seed.ts registers and indexes it through the API.
const seedFolder = join(mediaRoot, 'cursed-dump');
await mkdir(seedFolder);
const sharp = (await import('sharp')).default;
await Promise.all(
	Array.from({ length: 24 }, (_, index) =>
		sharp({ create: { background: { b: 90, g: (index * 10) % 255, r: 40 }, channels: 3, height: 96, width: 128 } })
			.png()
			.toFile(join(seedFolder, `seed-${String(index + 1).padStart(2, '0')}.png`))
	)
);

const environment: Record<string, string | undefined> = {
	...process.env,
	DATABASE_URL: pathToFileURL(join(temporaryRoot, 'media-manager.sqlite')).href,
	MEDIA_MANAGER_E2E_ROOT_PATH: mediaRoot,
	MEDIA_MANAGER_ROOT_GRANTS: JSON.stringify([
		{
			id: 'e2e-root',
			label: 'E2E fixture',
			path: mediaRoot,
			permissions: ['read', 'index', 'write', 'delete', 'export'],
		},
	]),
	UPLOADS_DIR: join(temporaryRoot, 'uploads'),
};
delete environment[USE_REAL_DATABASE_FLAG];
console.log(`[E2E] Temporary database and media root: ${temporaryRoot}`);

const child = Bun.spawn([process.execPath, resolve(import.meta.dir, 'dev-full.js')], {
	cwd: resolve(import.meta.dir, '..'),
	env: environment,
	stderr: 'inherit',
	stdout: 'inherit',
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => child.kill(signal));
process.exit(await child.exited);
