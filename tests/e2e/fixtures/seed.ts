import type { Page } from '@playwright/test';

/**
 * Registers the E2E media root and indexes it so `/folders/cursed-dump` exists.
 * scripts/e2e-dev-server.ts writes the images into the temporary root; this call is idempotent.
 */
export async function ensureCursedDump(page: Page): Promise<void> {
	await page.goto('/', { waitUntil: 'domcontentloaded' });
	await page.evaluate(async () => {
		const headers = { 'Content-Type': 'application/json', 'x-local-app-request': '1' };
		const listed = await (await fetch('/api/folders?limit=500', { headers })).json();
		const folders: Array<{ id: string; parentId?: string | null }> = Array.isArray(listed) ? listed : (listed.data ?? []);
		if (folders.some((folder) => folder.id === 'cursed-dump')) return;
		let root = folders.find((folder) => !folder.parentId);
		if (!root) {
			const created = await fetch('/api/folders', {
				body: JSON.stringify({ name: 'E2E root', source: { relativePath: '', rootId: 'e2e-root' } }),
				headers,
				method: 'POST',
			});
			if (!created.ok) throw new Error(`Could not create the E2E root folder: ${created.status}`);
			root = await created.json();
		}
		const reindex = await fetch(`/api/folders/${encodeURIComponent(root!.id)}/reindex`, {
			body: '{}',
			headers,
			method: 'POST',
		});
		if (!reindex.ok) throw new Error(`Could not index the E2E root folder: ${reindex.status}`);
	});
}
