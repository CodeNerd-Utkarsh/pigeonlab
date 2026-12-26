import { mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
