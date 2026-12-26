import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from './app.js';

// Never touch the real user data folder from tests.
process.env['PIGEONLAB_DATA_DIR'] = mkdtempSync(join(tmpdir(), 'pigeonlab-test-'));

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe('server', () => {
  it('reports health', async () => {
    app = await buildApp({ webRoot: null });
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ok: true, name: 'PigeonLab' });
  });

  it('explains how to build the UI when it is missing', async () => {
    app = await buildApp({ webRoot: null });
    const res = await app.inject({ method: 'GET', url: '/' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('npm run build');
  });
});

describe('security (FR-SRV-2, NFR-SEC)', () => {
  const token = 'test-token';
  const send = (headers: Record<string, string>) =>
    app!.inject({
      method: 'POST',
      url: '/api/send',
      headers,
      payload: { method: 'GET', url: 'http://127.0.0.1:1/' },
    });

  it('hands the token to its own page, and refuses other websites', async () => {
    app = await buildApp({ webRoot: null, token });
    const own = await app.inject({ url: '/api/session', headers: { origin: 'http://localhost:80' } });
    expect(own.json()).toEqual({ token });
    const evil = await app.inject({ url: '/api/session', headers: { origin: 'https://evil.example' } });
    expect(evil.statusCode).toBe(403);
    const crossSite = await app.inject({ url: '/api/session', headers: { 'sec-fetch-site': 'cross-site' } });
    expect(crossSite.statusCode).toBe(403);
  });

  it('refuses a foreign Host header (DNS rebinding), even with the token', async () => {
    app = await buildApp({ webRoot: null, token });
    const res = await send({ host: 'evil.example', 'x-pigeonlab-token': token });
    expect(res.statusCode).toBe(403);
  });

  it('requires the session token', async () => {
    app = await buildApp({ webRoot: null, token });
    expect((await send({})).statusCode).toBe(401);
    expect((await send({ 'x-pigeonlab-token': 'wrong' })).statusCode).toBe(401);
    const ok = await send({ 'x-pigeonlab-token': token });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ error: { code: 'REQUEST_FAILED', systemCode: 'ECONNREFUSED' } });
  });

  it('allows an extra dev origin only when configured', async () => {
    app = await buildApp({ webRoot: null, token, extraOrigins: ['http://localhost:5173'] });
    const res = await app.inject({ url: '/api/session', headers: { origin: 'http://localhost:5173' } });
    expect(res.statusCode).toBe(200);
  });
});

describe('POST /api/send', () => {
  it('sends a request and returns the response with a base64 body', async () => {
    const http = await import('node:http');
    const target = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => res.end(`${req.method} ${Buffer.concat(chunks).toString()}`));
    });
    await new Promise<void>((resolve) => target.listen(0, '127.0.0.1', resolve));
    const port = (target.address() as { port: number }).port;
    try {
      app = await buildApp({ webRoot: null, token: 't' });
      const res = await app.inject({
        method: 'POST',
        url: '/api/send',
        headers: { 'x-pigeonlab-token': 't' },
        payload: {
          method: 'PUT',
          url: `http://127.0.0.1:${port}/`,
          body: { type: 'binary', dataBase64: Buffer.from('hello').toString('base64') },
        },
      });
      const { response } = res.json() as { response: { status: number; bodyBase64: string } };
      expect(response.status).toBe(200);
      expect(Buffer.from(response.bodyBase64, 'base64').toString()).toBe('PUT hello');
    } finally {
      await new Promise((resolve) => target.close(resolve));
    }
  });
});

describe('history (FR-HIS)', () => {
  it('records sends without file bytes or URL credentials, and clears', async () => {
    app = await buildApp({
      webRoot: null,
      token: 't',
      dataDir: mkdtempSync(join(tmpdir(), 'pigeonlab-history-')),
    });
    const headers = { 'x-pigeonlab-token': 't' };
    await app.inject({
      method: 'POST',
      url: '/api/send',
      headers,
      payload: {
        method: 'post',
        url: 'http://ada:secret@127.0.0.1:1/x',
        body: { type: 'binary', dataBase64: Buffer.from('big file').toString('base64') },
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 50)); // recording happens after the reply
    const list = (await app.inject({ url: '/api/history', headers })).json() as {
      limit: number;
      entries: {
        method: string;
        url: string;
        error?: { code: string };
        request: { body: { dataBase64: string } };
      }[];
    };
    expect(list.limit).toBe(1000);
    expect(list.entries[0]).toMatchObject({
      method: 'POST',
      url: 'http://127.0.0.1:1/x',
      error: { code: 'REQUEST_FAILED' },
    });
    expect(list.entries[0]?.request.body.dataBase64).toBe('');
    expect((await app.inject({ url: '/api/history' })).statusCode).toBe(401);

    await app.inject({ method: 'DELETE', url: '/api/history', headers });
    expect(
      ((await app.inject({ url: '/api/history', headers })).json() as { entries: unknown[] }).entries,
    ).toEqual([]);
  });
});
