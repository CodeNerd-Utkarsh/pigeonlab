import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

/** A fresh, empty folder for a workspace. */
const folder = () => join(mkdtempSync(join(tmpdir(), 'pigeonlab-e2e-ws-')), 'My Workspace');

const send = async (page: Page) => {
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/^200 OK/).first()).toBeVisible();
};

/** The response body, parsed: the echo endpoint describes the request it received. */
const echoed = async (page: Page) =>
  JSON.parse(await page.getByRole('textbox', { name: 'Response body' }).innerText()) as {
    method: string;
    path: string;
    query: Record<string, string>;
    headers: Record<string, string>;
    body: unknown;
  };

test.beforeEach(async ({ page, request }) => {
  // Each test starts as a first run: no remembered tabs and no recent workspaces.
  const { token } = (await (await request.get('/api/session')).json()) as { token: string };
  const headers = { 'x-pigeonlab-token': token };
  const { recent } = (await (await request.get('/api/workspaces', { headers })).json()) as {
    recent: { path: string }[];
  };
  for (const r of recent) await request.delete('/api/workspaces/recent', { headers, data: { path: r.path } });
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByText('Connected to the local server')).toBeVisible();
});

test('first run: create the sample workspace and send its requests', async ({ page }) => {
  await page.getByLabel('Workspace folder').fill(folder());
  await page.getByRole('button', { name: 'Create the sample workspace' }).click();
  await expect(page.getByRole('combobox', { name: /environment/i })).toHaveValue(/local/);

  await page.getByRole('treeitem', { name: '1. Say hello' }).click();
  await send(page);
  const hello = await echoed(page);
  expect(hello.query).toEqual({ name: 'pigeon' });
  expect(hello.headers['authorization']).toBe('Bearer sample-token-123'); // a secret, inherited

  await page.getByRole('treeitem', { name: '2. Create an item (JSON)' }).click();
  await send(page);
  const item = (await echoed(page)).body as { id: string; quantity: number };
  expect(item.id).toMatch(/^[0-9a-f-]{36}$/);
  expect(typeof item.quantity).toBe('number');
});

test('import a cURL command, send it, and find it in history', async ({ page, baseURL }) => {
  await page.getByRole('button', { name: 'Import' }).click();
  await page
    .getByRole('dialog')
    .getByRole('textbox')
    .first()
    .fill(`curl -X PUT '${baseURL}/echo/things/7?force=1' -H 'X-Trace: abc' --data-raw '{"ok":true}'`);
  await page.getByRole('dialog').getByRole('button', { name: 'Import', exact: true }).click();
  await send(page);
  const put = await echoed(page);
  expect(put).toMatchObject({
    method: 'PUT',
    path: '/echo/things/7',
    query: { force: '1' },
    body: { ok: true },
  });
  expect(put.headers['x-trace']).toBe('abc');

  await page.getByRole('tab', { name: 'History' }).click();
  const entry = page
    .getByRole('tabpanel', { name: 'History' })
    .getByRole('button', { name: /^PUT .*\/echo\/things\/7\?force=1 200/ });
  await expect(entry).toBeVisible();
});

test('save a new request into a collection and reopen it', async ({ page, baseURL }) => {
  await page.getByLabel('Workspace folder').fill(folder());
  await page.getByRole('button', { name: 'Create new' }).click();
  await page.getByRole('button', { name: 'New collection' }).click();
  await page.keyboard.type('Things');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('treeitem', { name: 'Things' })).toBeVisible();

  await page.getByLabel('URL', { exact: true }).fill(`${baseURL}/echo/saved`);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('dialog').getByLabel('Name').fill('Saved echo');
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('treeitem', { name: 'Saved echo' })).toBeVisible();

  await page.reload();
  await page.getByRole('treeitem', { name: 'Saved echo' }).click();
  await expect(page.getByLabel('URL', { exact: true })).toHaveValue(`${baseURL}/echo/saved`);
});

test('the command palette finds requests and runs commands', async ({ page }) => {
  await page.getByLabel('Workspace folder').fill(folder());
  await page.getByRole('button', { name: 'Create the sample workspace' }).click();
  await expect(page.getByRole('treeitem', { name: 'Basic auth' })).toBeVisible();

  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('basic');
  await page.keyboard.press('Enter');
  await send(page);
  expect((await echoed(page)).headers['authorization']).toMatch(/^Basic /);

  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('history');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('tab', { name: 'History', selected: true })).toBeVisible();
});
