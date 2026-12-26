// Real-network tests for #10: redirects, timeout, cancel, timing phases, TLS, custom CA and proxies.
// Every server here listens on 127.0.0.1 only.
import { readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EngineError, sendRequest, type EngineResponse } from './index.js';

const fixture = (name: string) => readFileSync(new URL(`../test-fixtures/${name}`, import.meta.url), 'utf8');
const CA = fixture('ca.pem');

const servers: net.Server[] = [];
const sockets = new Set<net.Socket>();
async function listen<T extends net.Server>(server: T): Promise<{ server: T; port: number }> {
  // Track every socket, tunnels included, so the servers can always be closed.
  server.on('connection', (socket: net.Socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  servers.push(server);
  return { server, port: (server.address() as AddressInfo).port };
}
afterAll(async () => {
  for (const socket of sockets) socket.destroy();
  await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
});

const text = (res: EngineResponse) => Buffer.from(res.body).toString('utf8');
async function failure(promise: Promise<unknown>): Promise<EngineError> {
  const err = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(EngineError);
  return err as EngineError;
}

/** Answers with the method, path, body and selected headers it received. */
function echo(req: http.IncomingMessage, res: http.ServerResponse) {
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => chunks.push(c));
  req.on('end', () => {
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        method: req.method,
        url: req.url,
        body: Buffer.concat(chunks).toString(),
        auth: req.headers.authorization ?? null,
        cookie: req.headers.cookie ?? null,
        host: req.headers.host,
        proxyAuth: req.headers['proxy-authorization'] ?? null,
      }),
    );
  });
}

let base: string;
let otherOrigin: string;

beforeAll(async () => {
  const other = await listen(http.createServer(echo));
  otherOrigin = `http://127.0.0.1:${other.port}`;

  const main = await listen(
    http.createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://x');
      const go = (status: number, location: string) => {
        req.resume();
        res.writeHead(status, { Location: location }).end();
      };
      if (url.pathname.startsWith('/redirect/')) {
        // /redirect/<status>/<count>: redirects <count> times, then echoes.
        const [, , status = '302', count = '1'] = url.pathname.split('/');
        const left = Number(count);
        return left > 0 ? go(Number(status), `/redirect/${status}/${left - 1}`) : echo(req, res);
      }
      if (url.pathname === '/loop') return go(302, '/loop');
      if (url.pathname === '/to-other') return go(307, `${otherOrigin}/landed`);
      if (url.pathname === '/to-ftp') return go(302, 'ftp://files.test/x');
      if (url.pathname === '/no-location') {
        req.resume();
        return res.writeHead(302).end('moved, but where?');
      }
      if (url.pathname === '/slow') {
        req.resume();
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.write('first part…');
        const timer = setTimeout(() => res.end('done'), 1500);
        res.on('close', () => clearTimeout(timer));
        return;
      }
      if (url.pathname === '/hang') return req.resume(); // never answers
      return echo(req, res);
    }),
  );
  base = `http://127.0.0.1:${main.port}`;
});

describe('redirects', () => {
  it('follows redirects and records each hop', async () => {
    const res = await sendRequest({ method: 'GET', url: `${base}/redirect/302/3` });
    expect(res.status).toBe(200);
    expect(res.url).toBe(`${base}/redirect/302/0`);
    expect(res.redirects.map((hop) => [hop.status, new URL(hop.url).pathname])).toEqual([
      [302, '/redirect/302/3'],
      [302, '/redirect/302/2'],
      [302, '/redirect/302/1'],
    ]);
    expect(res.redirects[0]?.headers).toContainEqual(['Location', '/redirect/302/2']);
    expect(res.timings.redirect).toBeGreaterThan(0);
    expect(res.timings.total).toBeGreaterThanOrEqual(res.timings.redirect);
  });

  it('turns POST into GET on 303 and keeps it on 307', async () => {
    const body = { type: 'raw', language: 'text', text: 'payload' } as const;
    const after303 = await sendRequest({ method: 'POST', url: `${base}/redirect/303/1`, body });
    expect(JSON.parse(text(after303))).toMatchObject({ method: 'GET', body: '' });
    const after307 = await sendRequest({ method: 'POST', url: `${base}/redirect/307/1`, body });
    expect(JSON.parse(text(after307))).toMatchObject({ method: 'POST', body: 'payload' });
  });

  it('returns the redirect itself when following is off', async () => {
    const res = await sendRequest({
      method: 'GET',
      url: `${base}/redirect/301/1`,
      settings: { followRedirects: false },
    });
    expect(res.status).toBe(301);
    expect(res.headers).toContainEqual(['Location', '/redirect/301/0']);
    expect(res.redirects).toEqual([]);
  });

  it('fails with TOO_MANY_REDIRECTS past the limit', async () => {
    const err = await failure(sendRequest({ method: 'GET', url: `${base}/loop` }));
    expect(err.code).toBe('TOO_MANY_REDIRECTS');
    expect(err.message).toContain('10 redirects');
    const limited = await failure(
      sendRequest({ method: 'GET', url: `${base}/redirect/302/3`, settings: { maxRedirects: 2 } }),
    );
    expect(limited.code).toBe('TOO_MANY_REDIRECTS');
  });

  it('returns redirects it cannot follow as responses', async () => {
    expect((await sendRequest({ method: 'GET', url: `${base}/to-ftp` })).status).toBe(302);
    const noLocation = await sendRequest({ method: 'GET', url: `${base}/no-location` });
    expect([noLocation.status, text(noLocation)]).toEqual([302, 'moved, but where?']);
  });

  it('does not send credentials or cookies to another origin', async () => {
    const res = await sendRequest({
      method: 'GET',
      url: `${base}/to-other`,
      headers: [{ name: 'Cookie', value: 'session=secret' }],
      auth: { type: 'bearer', token: 'secret-token' },
    });
    expect(res.url).toBe(`${otherOrigin}/landed`);
    expect(JSON.parse(text(res))).toMatchObject({
      url: '/landed',
      auth: null,
      cookie: null,
      host: new URL(otherOrigin).host,
    });
  });
});

describe('timeout and cancel', () => {
  it('fails with TIMEOUT when the whole response takes too long', async () => {
    const started = Date.now();
    const err = await failure(
      sendRequest({ method: 'GET', url: `${base}/slow`, settings: { timeoutMs: 200 } }),
    );
    expect(err.code).toBe('TIMEOUT');
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('times out a server that never answers', async () => {
    const err = await failure(
      sendRequest({ method: 'GET', url: `${base}/hang`, settings: { timeoutMs: 150 } }),
    );
    expect(err.code).toBe('TIMEOUT');
  });

  it('finishes within the timeout', async () => {
    const res = await sendRequest({ method: 'GET', url: `${base}/slow`, settings: { timeoutMs: 5000 } });
    expect(text(res)).toBe('first part…done');
  });

  it('cancels a request in flight', async () => {
    const controller = new AbortController();
    const pending = sendRequest({ method: 'GET', url: `${base}/hang` }, { signal: controller.signal });
    setTimeout(() => controller.abort(), 50);
    expect((await failure(pending)).code).toBe('CANCELLED');
  });

  it('cancels before sending when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const err = await failure(sendRequest({ method: 'GET', url: base }, { signal: controller.signal }));
    expect(err.code).toBe('CANCELLED');
  });
});

describe('timings', () => {
  it('measures phases that add up to no more than the total', async () => {
    const res = await sendRequest({ method: 'GET', url: `${base}/slow` });
    const { redirect, dns, connect, tls, ttfb, download, total } = res.timings;
    expect(redirect).toBe(0);
    expect(dns).toBe(0); // an IP address needs no lookup
    expect(tls).toBe(0);
    expect(connect).toBeGreaterThan(0);
    expect(download).toBeGreaterThan(1000); // the server waits 1.5 s between parts
    expect(redirect + dns + connect + tls + ttfb + download).toBeLessThanOrEqual(total + 0.001);
  });

  it('measures a DNS lookup for a host name', async () => {
    const res = await sendRequest({ method: 'GET', url: base.replace('127.0.0.1', 'localhost') });
    expect(res.timings.dns).toBeGreaterThan(0);
  });
});

describe('TLS', () => {
  let secure: string;
  beforeAll(async () => {
    const { port } = await listen(
      https.createServer({ key: fixture('server.key'), cert: fixture('server.pem') }, (_req, res) =>
        res.end('secure'),
      ),
    );
    secure = `https://localhost:${port}/`;
  });

  it('refuses an untrusted certificate by default', async () => {
    const err = await failure(sendRequest({ method: 'GET', url: secure }));
    expect(err.code).toBe('REQUEST_FAILED');
    expect(err.systemCode).toBe('UNABLE_TO_VERIFY_LEAF_SIGNATURE');
  });

  it('trusts a custom CA and reports the handshake', async () => {
    const res = await sendRequest({ method: 'GET', url: secure, settings: { caCertificates: CA } });
    expect(text(res)).toBe('secure');
    expect(res.tls).toMatchObject({
      authorized: true,
      protocol: expect.stringMatching(/^TLSv1\.[23]$/),
      certificate: { subject: 'localhost', issuer: 'PigeonLab Test CA (tests only)' },
    });
    expect(res.timings.tls).toBeGreaterThan(0);
  });

  it('connects without verification when asked, and says why it would have failed', async () => {
    const res = await sendRequest({ method: 'GET', url: secure, settings: { verifyTls: false } });
    expect(text(res)).toBe('secure');
    expect(res.tls).toMatchObject({
      authorized: false,
      authorizationError: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
    });
  });

  it('checks the host name against the certificate', async () => {
    // The certificate covers localhost, 127.0.0.1 and ::1, but not this name.
    const err = await failure(
      sendRequest({
        method: 'GET',
        url: secure.replace('localhost', 'pigeonlab.localhost'),
        settings: { caCertificates: CA },
      }),
    );
    expect(err.systemCode).toBe('ERR_TLS_CERT_ALTNAME_INVALID');
  });
});

describe('proxy', () => {
  let proxyUrl: string;
  const seen: string[] = [];
  let secure: string;

  beforeAll(async () => {
    const proxy = http.createServer((req, res) => {
      // Forward plain HTTP requests, whose request line holds the absolute URL.
      seen.push(`${req.method} ${req.url} auth=${req.headers['proxy-authorization'] ?? '-'}`);
      const target = new URL(req.url ?? '');
      const headers = { ...req.headers };
      delete headers['proxy-authorization'];
      const upstream = http.request(
        {
          host: target.hostname,
          port: target.port,
          path: `${target.pathname}${target.search}`,
          method: req.method,
          headers,
        },
        (up) => {
          res.writeHead(up.statusCode ?? 502, { ...up.headers, 'X-Via-Test-Proxy': '1' });
          up.pipe(res);
        },
      );
      upstream.on('error', () => res.writeHead(502, 'Bad Gateway').end());
      req.pipe(upstream);
    });
    proxy.on('connect', (req, client: net.Socket) => {
      seen.push(`CONNECT ${req.url} auth=${req.headers['proxy-authorization'] ?? '-'}`);
      if (req.headers['proxy-authorization'] !== `Basic ${Buffer.from('pu:pp').toString('base64')}`) {
        client.end('HTTP/1.1 407 Proxy Authentication Required\r\n\r\n');
        return;
      }
      const [host = '', port = ''] = (req.url ?? '').split(':');
      const upstream = net.connect(Number(port), host, () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        upstream.pipe(client);
        client.pipe(upstream);
      });
    });
    const { port } = await listen(proxy);
    proxyUrl = `http://pu:pp@127.0.0.1:${port}`;

    const tlsServer = await listen(
      https.createServer({ key: fixture('server.key'), cert: fixture('server.pem') }, (_req, res) =>
        res.end('tunnelled'),
      ),
    );
    secure = `https://localhost:${tlsServer.port}/s`;
  });

  it('sends http requests through the proxy with the absolute URL and proxy credentials', async () => {
    const res = await sendRequest({
      method: 'GET',
      url: `${base}/via?x=1`,
      settings: { proxy: { mode: 'url', url: proxyUrl } },
    });
    expect(res.headers).toContainEqual(['X-Via-Test-Proxy', '1']);
    expect(JSON.parse(text(res))).toMatchObject({ url: '/via?x=1', proxyAuth: null });
    expect(seen.at(-1)).toBe(`GET ${base}/via?x=1 auth=Basic ${Buffer.from('pu:pp').toString('base64')}`);
    expect(res.proxy).toBe(new URL(proxyUrl).origin);
    expect(res.proxy).not.toContain('pp');
  });

  it('tunnels https through CONNECT and still verifies the target certificate', async () => {
    const res = await sendRequest({
      method: 'GET',
      url: secure,
      settings: { proxy: { mode: 'url', url: proxyUrl }, caCertificates: CA },
    });
    expect(text(res)).toBe('tunnelled');
    expect(res.tls?.authorized).toBe(true);
    expect(seen.at(-1)).toMatch(/^CONNECT localhost:\d+ auth=Basic /);

    const untrusted = await failure(
      sendRequest({ method: 'GET', url: secure, settings: { proxy: { mode: 'url', url: proxyUrl } } }),
    );
    expect(untrusted.systemCode).toBe('UNABLE_TO_VERIFY_LEAF_SIGNATURE');
  });

  it('reports a refused tunnel', async () => {
    const err = await failure(
      sendRequest({
        method: 'GET',
        url: secure,
        settings: { proxy: { mode: 'url', url: proxyUrl.replace('pu:pp@', '') }, caCertificates: CA },
      }),
    );
    expect(err.systemCode).toBe('PROXY_AUTH_REQUIRED');
    expect(err.message).toContain('407');
  });

  it('uses HTTP_PROXY from the environment, but never for loopback', async () => {
    const env = { HTTP_PROXY: proxyUrl };
    const before = seen.length;
    await sendRequest({ method: 'GET', url: base }, { env });
    expect(seen.length).toBe(before); // 127.0.0.1 skips the proxy

    // A name that is not loopback goes to the proxy, which cannot resolve it and answers 502.
    const res = await sendRequest({ method: 'GET', url: 'http://pigeonlab-test.invalid/' }, { env });
    expect(res.status).toBe(502);
    expect(seen.at(-1)).toContain('GET http://pigeonlab-test.invalid/');
  });
});
