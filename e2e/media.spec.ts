// README media (task 64): screenshots in light and dark, and a GIF of the main flow.
// Regenerate with `npm run media` whenever the UI changes; files go to docs/media/.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { writeGif, type Frame } from './gif.js';

const OUT = resolve(import.meta.dirname, '../docs/media');
const shot = (page: Page, name: string) => page.screenshot({ path: join(OUT, `${name}.png`) });

test.use({ viewport: { width: 1280, height: 760 } });

test('README media @media', async ({ page, request }) => {
  test.setTimeout(60_000);
  const { token } = (await (await request.get('/api/session')).json()) as { token: string };
  const headers = { 'x-pigeonlab-token': token };
  const { recent } = (await (await request.get('/api/workspaces', { headers })).json()) as {
    recent: { path: string }[];
  };
  for (const r of recent) await request.delete('/api/workspaces/recent', { headers, data: { path: r.path } });

  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByText('Connected to the local server')).toBeVisible();
  await page
    .getByLabel('Workspace folder')
    .fill(join(mkdtempSync(join(tmpdir(), 'pigeonlab-media-')), 'My Workspace'));
  await shot(page, 'first-run');

  // The GIF: open the sample, send requests, look at the response.
  const frames: Frame[] = [];
  const frame = async (delay: number) => {
    await page.waitForTimeout(150);
    frames.push({
      png: await page.screenshot({ scale: 'css', clip: { x: 0, y: 0, width: 1280, height: 760 } }),
      delay,
    });
  };
  await frame(1200);
  await page.getByRole('button', { name: 'Create the sample workspace' }).click();
  await expect(page.getByRole('treeitem', { name: '1. Say hello' })).toBeVisible();
  await frame(1400);
  await page.getByRole('treeitem', { name: '1. Say hello' }).click();
  await frame(1000);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/^200 OK/).first()).toBeVisible();
  await frame(2000);
  await page.getByRole('treeitem', { name: '2. Create an item (JSON)' }).click();
  await page.getByRole('tab', { name: /^Body/ }).first().click();
  await frame(1600);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/^200 OK/).first()).toBeVisible();
  await frame(2400);
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('basic');
  await frame(1400);
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/^200 OK/).first()).toBeVisible();
  await frame(2400);
  writeGif(join(OUT, 'demo.gif'), frames);

  // Screenshots.
  await page.getByRole('treeitem', { name: '2. Create an item (JSON)' }).click();
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/^200 OK/).first()).toBeVisible();
  await shot(page, 'main-light');
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.waitForTimeout(300);
  await shot(page, 'main-dark');
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });

  // Optional shots: a failing step is reported, and the others still run.
  const failed: string[] = [];
  const optional = async (name: string, steps: () => Promise<void>) => {
    try {
      await steps();
      await shot(page, name);
    } catch (err) {
      failed.push(`${name}: ${String(err).split('\n')[0]}`);
    }
    await page.keyboard.press('Escape');
  };
  page.setDefaultTimeout(5000);
  await optional('command-palette', async () => {
    await page.keyboard.press('ControlOrMeta+k');
    await page.keyboard.type('env');
  });
  await optional('code-export', async () => {
    await page.getByRole('button', { name: 'Code' }).click();
  });
  await optional('curl-import', async () => {
    await page.getByRole('button', { name: 'Import' }).click();
    await page
      .getByRole('dialog')
      .getByRole('textbox')
      .first()
      .fill(
        `curl -X POST 'http://127.0.0.1:5299/echo/orders' -H 'Content-Type: application/json' -d '{"sku":"P-1"}'`,
      );
  });
  await optional('history', async () => {
    await page.getByRole('tab', { name: 'History' }).click();
  });
  expect(failed).toEqual([]);
});
