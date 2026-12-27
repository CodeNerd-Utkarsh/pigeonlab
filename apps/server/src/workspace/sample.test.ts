import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { createSampleWorkspace } from './sample.js';

describe('sample workspace (spec §10)', () => {
  it('creates a collection, an environment and globals that point at the echo endpoint', async () => {
    const root = join(mkdtempSync(join(tmpdir(), 'pl-sample-')), 'My Workspace');
    const ws = await createSampleWorkspace(root, 5199);
    const [collection] = await ws.tree();
    const names = JSON.stringify(collection);
    for (const name of [
      '1. Say hello',
      '2. Create an item (JSON)',
      '3. Submit a form',
      'Auth examples',
      'Basic auth',
    ]) {
      expect(names).toContain(name);
    }
    expect(await ws.environments()).toEqual([{ path: 'environments/local.env.json', name: 'Local' }]);
    const env = readFileSync(join(root, 'environments/local.env.json'), 'utf8');
    expect(env).toContain('http://127.0.0.1:5199');
    expect(env).not.toContain('sample-token-123'); // a secret: kept in .pigeonlab/
    await expect(createSampleWorkspace(root, 5199)).rejects.toThrow('already a workspace');
  });

  it('echoes the method, path, query, headers and body it receives', async () => {
    const app = await buildApp({ webRoot: null, dataDir: mkdtempSync(join(tmpdir(), 'pl-echo-')) });
    const host = { host: '127.0.0.1:5199' };
    const json = await app.inject({
      method: 'POST',
      url: '/echo/items?x=1',
      headers: { ...host, 'content-type': 'application/json', authorization: 'Bearer t' },
      payload: '{"a":1}',
    });
    expect(json.json()).toMatchObject({
      echo: true,
      method: 'POST',
      path: '/echo/items',
      query: { x: '1' },
      body: { a: 1 },
      headers: { authorization: 'Bearer t' },
    });
    const form = await app.inject({
      method: 'POST',
      url: '/echo/login',
      headers: { ...host, 'content-type': 'application/x-www-form-urlencoded' },
      payload: 'username=ada&remember=true',
    });
    expect(form.json()).toMatchObject({ body: { username: 'ada', remember: 'true' } });
    expect((await app.inject({ url: '/echo', headers: { host: 'evil.example' } })).statusCode).toBe(403);
    await app.close();
  });
});
