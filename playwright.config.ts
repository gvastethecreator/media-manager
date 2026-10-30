import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
	testDir: './tests/e2e',
	timeout: 60_000,
	expect: { timeout: 10_000 },
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 2 : 0,
	workers: process.env.CI ? 2 : undefined,
	reporter: [['list']],
	webServer: {
		// A fresh temporary database per run; never attach to a running dev server, which may hold db.sqlite.
		command: 'bun scripts/e2e-dev-server.ts',
		url: 'http://localhost:5173',
		reuseExistingServer: false,
		timeout: 120_000,
	},
	use: {
		baseURL: 'http://localhost:5173',
		trace: 'retain-on-failure',
		actionTimeout: 10_000,
		navigationTimeout: 60_000,
	},
	projects: [
		{
			name: 'chromium',
			use: { ...devices['Desktop Chrome'] },
		},
	],
});
