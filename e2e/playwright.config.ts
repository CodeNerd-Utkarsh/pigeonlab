// End-to-end tests (task 28): the built app, served by the real server, driven in a real browser.
// Run with `npm run test:e2e`. They use the installed Google Chrome (no browser download), a free
// port and a throwaway data folder, and call only the server's built-in echo endpoint: no network.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';

const PORT = Number(process.env['E2E_PORT'] ?? 5299);
const dataDir = mkdtempSync(join(tmpdir(), 'pigeonlab-e2e-data-'));

export default defineConfig({
  testDir: '.',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  outputDir: join(tmpdir(), 'pigeonlab-e2e-results'),
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    channel: process.env['E2E_CHANNEL'] ?? 'chrome',
    viewport: { width: 1280, height: 800 },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node apps/server/dist/index.js',
    cwd: '..',
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: false,
    env: { PIGEONLAB_PORT: String(PORT), PIGEONLAB_DATA_DIR: dataDir, PIGEONLAB_LOG_LEVEL: 'warn' },
  },
});
