import { mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFile, stat } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { pathSegments, resolveInside, WorkspaceError } from './paths.js';
import { Workspace } from './store.js';

const temp = () => mkdtempSync(join(tmpdir(), 'pigeonlab-ws-'));
const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return 'ok';
  } catch (err) {
    return err instanceof WorkspaceError ? err.code : String(err);
  }
};

describe('path safety (FR-SRV-3)', () => {
  it('refuses paths that leave the workspace or that Windows cannot hold', () => {
    for (const bad of [
      '../x',
      'a/../../x',
      '/etc/passwd',
      'a\\..\\x',
      'C:/x',
      'a//b',
      './a',
      'a/con',
      'a/b.',
      'a/\u0000b',
      'a/x:stream',
    ]) {
      expect(() => pathSegments(bad), bad).toThrow(WorkspaceError);
    }
    expect(pathSegments('collections/payments/list.request.json')).toEqual([
      'collections',
      'payments',
      'list.request.json',
    ]);
  });

  it('refuses to follow a link out of the workspace', async () => {
    const outside = temp();
    const ws = await Workspace.open(join(temp(), 'ws'), { create: true });
    symlinkSync(outside, join(ws.root, 'collections', 'escape'));
    expect(await code(resolveInside(ws.root, 'collections/escape/x.request.json'))).toBe('BAD_PATH');
    expect(await code(ws.create('collection', '', 'Fine'))).toBe('ok');
  });
});

describe('workspace format v1 (FR-COL-1, FR-COL-4, FR-COL-5)', () => {
  it('creates only in a new or empty folder, and opens only real workspaces', async () => {
    const busy = temp();
    writeFileSync(join(busy, 'notes.txt'), 'mine');
    expect(await code(Workspace.open(busy, { create: true }))).toBe('NOT_EMPTY');
    expect(await code(Workspace.open(busy))).toBe('NOT_A_WORKSPACE');
    expect(await code(Workspace.open('relative/path', { create: true }))).toBe('NOT_ABSOLUTE');

    const dir = join(temp(), 'My APIs');
    const ws = await Workspace.open(dir, { create: true });
    expect(ws.name).toBe('My APIs');
    expect(JSON.parse(readFileSync(join(dir, 'pigeonlab.json'), 'utf8'))).toEqual({
      pigeonlab: 1,
      type: 'workspace',
      name: 'My APIs',
    });
    expect(readFileSync(join(dir, '.gitignore'), 'utf8')).toContain('.pigeonlab/');
    expect((await Workspace.open(dir)).id).toBe(ws.id);
  });

  it('stores one file per request, saves atomically and detects changes made on disk', async () => {
    const ws = await Workspace.open(join(temp(), 'ws'), { create: true });
    const col = await ws.create('collection', '', 'Payments API');
    const colDir = col.path.replace('/collection.json', '');
    const folder = await ws.create('folder', colDir, 'Auth');
    const req = await ws.create('request', colDir, 'List payments', {
      method: 'GET',
      url: 'https://api.example.com/payments',
    });
    const again = await ws.create('request', colDir, 'list payments');
    expect([col.path, folder.path, req.path, again.path]).toEqual([
      'collections/payments-api/collection.json',
      'collections/payments-api/auth/folder.json',
      'collections/payments-api/list-payments.request.json',
      'collections/payments-api/list-payments-2.request.json',
    ]);

    const tree = await ws.tree();
    expect(tree[0]).toMatchObject({ type: 'collection', name: 'Payments API' });
    expect(tree[0]?.children?.map((n) => `${n.type}:${n.name}`)).toEqual([
      'folder:Auth',
      'request:list payments',
      'request:List payments',
    ]);

    // Save with the revision we read: fine. Then the file changes on disk: our stale save is refused.
    const read = await ws.read(req.path);
    const saved = await ws.write(
      req.path,
      { ...read.data, url: 'https://api.example.com/v2/payments' },
      read.revision,
    );
    const before = await ws.fingerprint();
    writeFileSync(join(ws.root, req.path), JSON.stringify({ ...read.data, url: 'changed by git pull' }));
    expect(await ws.fingerprint()).not.toBe(before);
    expect(await code(ws.write(req.path, read.data, saved.revision))).toBe('CONFLICT');
    expect(readdirSync(join(ws.root, colDir)).some((n) => n.endsWith('.tmp'))).toBe(false);

    // Only format files, in the right places, with valid contents.
    expect(await code(ws.write('collections/payments-api/evil.sh', {}))).toBe('BAD_PATH');
    expect(await code(ws.write(req.path, { pigeonlab: 2, type: 'request' }))).toBe('BAD_FORMAT');
  });

  it('deletes only collections, folders and requests', async () => {
    const ws = await Workspace.open(join(temp(), 'ws'), { create: true });
    mkdirSync(join(ws.root, 'collections', 'not-a-collection'));
    expect(await code(ws.remove('pigeonlab.json'))).toBe('BAD_PATH');
    expect(await code(ws.remove('collections'))).toBe('BAD_PATH');
    expect(await code(ws.remove('collections/not-a-collection'))).toBe('BAD_PATH');
    const col = await ws.create('collection', '', 'Temp');
    expect(await code(ws.remove(col.path.replace('/collection.json', '')))).toBe('ok');
    expect(await ws.tree()).toEqual([]);
  });
});

describe('organizing (FR-COL-2, FR-COL-3)', () => {
  it('renames, duplicates and moves, and resolves inherited headers and auth', async () => {
    const ws = await Workspace.open(join(temp(), 'ws'), { create: true });
    await ws.create('collection', '', 'Shop');
    const shop = 'collections/shop';
    await ws.write(`${shop}/collection.json`, {
      pigeonlab: 1,
      type: 'collection',
      name: 'Shop',
      auth: { type: 'bearer', token: 'outer' },
      headers: [
        { name: 'X-Team', value: 'shop' },
        { name: 'Accept', value: 'text/plain' },
      ],
    });
    await ws.create('folder', shop, 'Orders');
    await ws.write(`${shop}/orders/folder.json`, {
      pigeonlab: 1,
      type: 'folder',
      name: 'Orders',
      headers: [{ name: 'accept', value: 'application/json' }],
    });
    const req = await ws.create('request', `${shop}/orders`, 'List orders');

    expect(await ws.inherited(req.path)).toEqual({
      headers: [
        { name: 'X-Team', value: 'shop', from: 'Shop' },
        { name: 'accept', value: 'application/json', from: 'Orders' },
      ],
      auth: { auth: { type: 'bearer', token: 'outer' }, from: 'Shop' },
    });

    const renamed = await ws.rename(req.path, 'All orders');
    expect(renamed.path).toBe(`${shop}/orders/all-orders.request.json`);
    expect((await ws.read(renamed.path)).data.name).toBe('All orders');

    const folder = await ws.rename(`${shop}/orders`, 'Purchases');
    expect(folder.path).toBe(`${shop}/purchases`);
    expect((await ws.read(`${shop}/purchases/folder.json`)).data.name).toBe('Purchases');

    const copy = await ws.duplicate(folder.path);
    expect(copy.path).toBe(`${shop}/purchases-copy`);
    expect((await ws.read(`${shop}/purchases-copy/all-orders.request.json`)).data.name).toBe('All orders');

    const moved = await ws.move(`${shop}/purchases/all-orders.request.json`, shop);
    expect(moved.path).toBe(`${shop}/all-orders.request.json`);
    expect(await code(ws.move(folder.path, `${folder.path}`))).toBe('BAD_PATH');
    expect(await code(ws.move(shop, `${shop}/purchases`))).toBe('BAD_PATH');
    expect((await ws.tree())[0]?.children?.map((n) => n.name)).toEqual([
      'Purchases',
      'Purchases copy',
      'All orders',
    ]);
  });
});

describe('environments and variables (FR-ENV-1, FR-ENV-2)', () => {
  it('stores environments as files and returns the variable levels for a request', async () => {
    const ws = await Workspace.open(join(temp(), 'ws'), { create: true });
    const staging = await ws.create('environment', '', 'Staging', {
      variables: [{ name: 'host', value: 'staging.example' }],
    });
    await ws.create('environment', '', 'Local');
    expect(staging.path).toBe('environments/staging.env.json');
    expect((await ws.environments()).map((e) => e.name)).toEqual(['Local', 'Staging']);

    const read = await ws.read('pigeonlab.json');
    await ws.write(
      'pigeonlab.json',
      { ...read.data, variables: [{ name: 'host', value: 'global.example' }] },
      read.revision,
    );
    await ws.create('collection', '', 'Shop');
    await ws.write('collections/shop/collection.json', {
      pigeonlab: 1,
      type: 'collection',
      name: 'Shop',
      variables: [{ name: 'token', value: 'abc' }],
    });
    const req = await ws.create('request', 'collections/shop', 'List');
    expect(await ws.variables(req.path, staging.path)).toEqual([
      { scope: 'global', name: 'Globals', variables: [{ name: 'host', value: 'global.example' }] },
      { scope: 'environment', name: 'Staging', variables: [{ name: 'host', value: 'staging.example' }] },
      { scope: 'collection', name: 'Shop', variables: [{ name: 'token', value: 'abc' }] },
    ]);
    expect(await code(ws.variables('', 'collections/shop/collection.json'))).toBe('BAD_PATH');

    expect((await ws.rename(staging.path, 'Stage')).path).toBe('environments/stage.env.json');
    expect((await ws.duplicate('environments/stage.env.json')).path).toBe('environments/stage-copy.env.json');
    await ws.remove('environments/stage.env.json');
    expect((await ws.environments()).map((e) => e.name)).toEqual(['Local', 'Stage copy']);
  });
});

describe('secret variables (FR-ENV-5)', () => {
  it('keeps secret values out of the workspace files, in a private, git-ignored file', async () => {
    const root = join(temp(), 'ws');
    const ws = await Workspace.open(root, { create: true });
    const env = await ws.create('environment', '', 'Prod', {
      variables: [
        { name: 'host', value: 'api.example' },
        { name: 'token', value: 's3cret', secret: true },
      ],
    });
    const onDisk = await readFile(join(root, env.path), 'utf8');
    expect(onDisk).not.toContain('s3cret');
    expect(JSON.parse(onDisk).variables[1]).toEqual({ name: 'token', value: '', secret: true });
    const secrets = join(root, '.pigeonlab', 'env-prod.secrets.json');
    expect(JSON.parse(await readFile(secrets, 'utf8'))).toEqual({ values: { token: 's3cret' } });
    expect(await readFile(join(root, '.pigeonlab', '.gitignore'), 'utf8')).toContain('*');
    if (process.platform !== 'win32') expect((await stat(secrets)).mode & 0o777).toBe(0o600);

    // Reads, and so sending, see the value; renaming and deleting take the secrets along.
    expect((await ws.read(env.path)).data).toMatchObject({ variables: [{}, { value: 's3cret' }] });
    const renamed = await ws.rename(env.path, 'Production');
    expect((await ws.variables('', renamed.path))[1]?.variables?.[1]?.value).toBe('s3cret');
    await expect(stat(secrets)).rejects.toThrow();
    await ws.remove(renamed.path);
    await expect(stat(join(root, '.pigeonlab', 'env-production.secrets.json'))).rejects.toThrow();
  });
});

describe('collection bundles (FR-IMP-3)', () => {
  it('exports a collection to one file and imports it back as a new collection', async () => {
    const ws = await Workspace.open(join(temp(), 'ws'), { create: true });
    await ws.create('collection', '', 'Shop');
    await ws.write('collections/shop/collection.json', {
      pigeonlab: 1,
      type: 'collection',
      name: 'Shop',
      auth: { type: 'bearer', token: '{{token}}' },
    });
    await ws.create('request', 'collections/shop', 'List', { method: 'GET', url: '{{base}}/items' });
    const folder = await ws.create('folder', 'collections/shop', 'Admin');
    await ws.create('request', 'collections/shop/admin', 'Delete', { method: 'DELETE', url: '/items/1' });
    expect(folder.path).toBe('collections/shop/admin/folder.json');

    const bundle = await ws.exportBundle('collections/shop');
    expect(bundle.collection).toMatchObject({
      name: 'Shop',
      auth: { type: 'bearer', token: '{{token}}' },
      items: [
        { type: 'folder', name: 'Admin', items: [{ type: 'request', name: 'Delete', method: 'DELETE' }] },
        { type: 'request', name: 'List', url: '{{base}}/items' },
      ],
    });

    const imported = await ws.importBundle(JSON.parse(JSON.stringify(bundle)));
    expect(imported).toEqual({ path: 'collections/shop-2', requests: 2 });
    expect((await ws.exportBundle('collections/shop-2')).collection).toEqual(bundle.collection);
    expect(readFileSync(join(ws.info().path, 'collections/shop-2/admin/folder.json'), 'utf8')).not.toContain(
      'items',
    );
    expect(
      await code(
        ws.importBundle({
          pigeonlab: 1,
          type: 'bundle',
          collection: { pigeonlab: 1, type: 'collection', name: 'X', items: [{ type: 'request' }] },
        }),
      ),
    ).toBe('BAD_FORMAT');
  });
});
