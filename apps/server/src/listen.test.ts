import { createServer, type Server } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.js';
import { DEFAULT_PORT, HOST, choosePort, listenWithFallback, readyLine } from './listen.js';

const blockers: Server[] = [];
let app: FastifyInstance | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
  await Promise.all(blockers.splice(0).map((s) => new Promise((r) => s.close(r))));
});

/** Occupies a free loopback port and returns it. */
async function occupyFreePort(): Promise<number> {
  const server = createServer();
  blockers.push(server);
  await new Promise<void>((resolve) => server.listen(0, HOST, resolve));
  const address = server.address();
  if (typeof address !== 'object' || address === null) throw new Error('no address');
  return address.port;
}

describe('choosePort', () => {
  it('defaults to 5199 and allows fallback', () => {
    expect(choosePort({})).toEqual({ port: DEFAULT_PORT, explicit: false });
  });

  it('treats PIGEONLAB_PORT as explicit', () => {
    expect(choosePort({ PIGEONLAB_PORT: '8080' })).toEqual({ port: 8080, explicit: true });
  });

  it.each(['abc', '0', '70000', '12.5'])('rejects %s', (value) => {
    expect(() => choosePort({ PIGEONLAB_PORT: value })).toThrow(/PIGEONLAB_PORT/);
  });
});

describe('listenWithFallback', () => {
  it('moves to the next port when the default one is busy', async () => {
    const busy = await occupyFreePort();
    app = await buildApp({ webRoot: null });
    const port = await listenWithFallback(app, { port: busy, explicit: false });
    expect(port).toBeGreaterThan(busy);
  });

  it('fails clearly when an explicit port is busy', async () => {
    const busy = await occupyFreePort();
    app = await buildApp({ webRoot: null });
    await expect(listenWithFallback(app, { port: busy, explicit: true })).rejects.toThrow(
      `Port ${busy} is already in use`,
    );
  });
});

describe('readyLine', () => {
  it('prints a loopback URL', () => {
    expect(readyLine(5199)).toBe('PigeonLab is running at http://127.0.0.1:5199');
  });
});
