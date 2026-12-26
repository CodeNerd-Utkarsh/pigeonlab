import http from 'node:http';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EngineError, ENGINE_VERSION, STANDARD_METHODS, sendRequest } from './index.js';

interface Echo {
  method: string;
  url: string;
  rawHeaders: string[];
  /** The request body, base64. */
  body: string;
}

let server: http.Server;
let base: string;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    if (req.url === '/binary') {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      res.end(Buffer.from([0, 1, 2, 254, 255]));
      return;
    }
    if (req.url === '/teapot') {
      res.writeHead(418, 'I Am A Teapot', [
        ['Set-Cookie', 'a=1'],
        ['Set-Cookie', 'b=2'],
        ['X-Note', 'short and stout'],
      ]);
      res.end('no coffee');
      return;
    }
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const echo: Echo = {
        method: req.method ?? '',
        url: req.url ?? '',
        rawHeaders: req.rawHeaders,
        body: Buffer.concat(chunks).toString('base64'),
      };
      const body = JSON.stringify(echo);
      res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
      res.end(body);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

function echoOf(body: Uint8Array): Echo {
  return JSON.parse(Buffer.from(body).toString('utf8')) as Echo;
}

/** The values the server received for a header, matched case-insensitively. */
function received(echo: Echo, name: string): string[] {
  const values: string[] = [];
  for (let i = 0; i < echo.rawHeaders.length; i += 2) {
    if (echo.rawHeaders[i]?.toLowerCase() === name.toLowerCase()) values.push(echo.rawHeaders[i + 1] ?? '');
  }
  return values;
}

describe('sendRequest', () => {
  it.each(STANDARD_METHODS.filter((m) => m !== 'HEAD'))('sends %s', async (method) => {
    const res = await sendRequest({ method, url: `${base}/items` });
    expect(res.status).toBe(200);
    expect(echoOf(res.body).method).toBe(method);
  });

  it('sends HEAD and gets no body', async () => {
    const res = await sendRequest({ method: 'head', url: `${base}/items` });
    expect(res.method).toBe('HEAD');
    expect(res.status).toBe(200);
    expect(res.body.byteLength).toBe(0);
    expect(res.headers.find(([name]) => name.toLowerCase() === 'content-length')?.[1]).not.toBe('0');
  });

  it('sends a custom method', async () => {
    const res = await sendRequest({ method: 'propfind', url: `${base}/dav` });
    expect(echoOf(res.body).method).toBe('PROPFIND');
  });

  it('sends params appended to the URL’s own query', async () => {
    const res = await sendRequest({
      method: 'GET',
      url: `${base}/search?page=2`,
      params: [
        { name: 'q', value: 'pigeon & dove' },
        { name: 'off', value: '1', enabled: false },
      ],
    });
    expect(echoOf(res.body).url).toBe('/search?page=2&q=pigeon%20%26%20dove');
    expect(res.url).toBe(`${base}/search?page=2&q=pigeon%20%26%20dove`);
  });

  it('does not send the #fragment', async () => {
    const res = await sendRequest({ method: 'GET', url: `${base}/page#section` });
    expect(echoOf(res.body).url).toBe('/page');
  });

  it('sends enabled headers, repeated names and the default User-Agent', async () => {
    const res = await sendRequest({
      method: 'GET',
      url: base,
      headers: [
        { name: 'X-Trace', value: 'one' },
        { name: 'X-Trace', value: 'two' },
        { name: 'X-Off', value: 'nope', enabled: false },
      ],
    });
    const echo = echoOf(res.body);
    expect(received(echo, 'x-trace')).toEqual(['one', 'two']);
    expect(received(echo, 'x-off')).toEqual([]);
    expect(received(echo, 'user-agent')).toEqual([`PigeonLab/${ENGINE_VERSION}`]);
    expect(received(echo, 'host')).toHaveLength(1);
  });

  it('lets the user replace the User-Agent', async () => {
    const res = await sendRequest({
      method: 'GET',
      url: base,
      headers: [{ name: 'user-agent', value: 'curl/8' }],
    });
    expect(received(echoOf(res.body), 'user-agent')).toEqual(['curl/8']);
  });

  it('turns credentials in the URL into Basic auth', async () => {
    const url = new URL(base);
    url.username = 'ada';
    url.password = 'p@ss word';
    const res = await sendRequest({ method: 'GET', url: url.href });
    const header = received(echoOf(res.body), 'authorization')[0] ?? '';
    expect(Buffer.from(header.replace('Basic ', ''), 'base64').toString()).toBe('ada:p@ss word');
  });

  it('sends Bearer auth over the wire and never returns URL credentials', async () => {
    const url = new URL(base);
    url.username = 'ada';
    url.password = 'secret';
    const res = await sendRequest({ method: 'GET', url: url.href, auth: { type: 'bearer', token: 'tok' } });
    expect(received(echoOf(res.body), 'authorization')).toEqual(['Bearer tok']);
    expect(res.url).toBe(`${base}/`);
    expect(res.url).not.toContain('secret');
  });

  it('sends an API key in the query', async () => {
    const res = await sendRequest({
      method: 'GET',
      url: `${base}/items`,
      auth: { type: 'apikey', name: 'key', value: 'k 1', in: 'query' },
    });
    expect(echoOf(res.body).url).toBe('/items?key=k%201');
  });

  it('returns non-2xx statuses with status text, repeated headers and sizes', async () => {
    const res = await sendRequest({ method: 'GET', url: `${base}/teapot` });
    expect(res.status).toBe(418);
    expect(res.statusText).toBe('I Am A Teapot');
    expect(res.httpVersion).toBe('1.1');
    expect(res.headers.filter(([name]) => name === 'Set-Cookie')).toEqual([
      ['Set-Cookie', 'a=1'],
      ['Set-Cookie', 'b=2'],
    ]);
    expect(Buffer.from(res.body).toString()).toBe('no coffee');
    expect(res.size.body).toBe(9);
    // "HTTP/1.1 418 I Am A Teapot\r\n" alone is 28 bytes; the headers add more.
    expect(res.size.headers).toBeGreaterThan(28 + 'Set-Cookie: a=1\r\n'.length * 2);
    expect(res.timings.total).toBeGreaterThan(0);
  });

  it('returns binary bodies byte for byte', async () => {
    const res = await sendRequest({ method: 'GET', url: `${base}/binary` });
    expect([...res.body]).toEqual([0, 1, 2, 254, 255]);
  });

  it('reaches IPv6 hosts written in brackets', async () => {
    const v6 = http.createServer((_req, res) => res.end('v6'));
    const listening = await new Promise<boolean>((resolve) => {
      v6.once('error', () => resolve(false));
      v6.listen(0, '::1', () => resolve(true));
    });
    if (!listening) return; // No IPv6 loopback on this machine.
    try {
      const res = await sendRequest({
        method: 'GET',
        url: `http://[::1]:${(v6.address() as AddressInfo).port}/`,
      });
      expect(Buffer.from(res.body).toString()).toBe('v6');
    } finally {
      await new Promise((resolve) => v6.close(resolve));
    }
  });

  it('sends any token as a method, even ones Node’s own server rejects', async () => {
    let requestLine = '';
    const raw = net.createServer((socket) => {
      socket.once('data', (data) => {
        requestLine = data.toString().split('\r\n')[0] ?? '';
        socket.end('HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n');
      });
    });
    await new Promise<void>((resolve) => raw.listen(0, '127.0.0.1', resolve));
    try {
      const res = await sendRequest({
        method: 'Frobnicate',
        url: `http://127.0.0.1:${(raw.address() as AddressInfo).port}/x?y=1`,
      });
      expect(requestLine).toBe('FROBNICATE /x?y=1 HTTP/1.1');
      expect(res.status).toBe(204);
    } finally {
      await new Promise((resolve) => raw.close(resolve));
    }
  });

  it('reports network failures as REQUEST_FAILED with the system code', async () => {
    const closed = net.createServer();
    await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve));
    const port = (closed.address() as AddressInfo).port;
    await new Promise((resolve) => closed.close(resolve));

    const err = await sendRequest({ method: 'GET', url: `http://127.0.0.1:${port}/` }).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(EngineError);
    expect((err as EngineError).code).toBe('REQUEST_FAILED');
    expect((err as EngineError).systemCode).toBe('ECONNREFUSED');
  });

  it('sends a JSON body with its Content-Type and length', async () => {
    const res = await sendRequest({
      method: 'POST',
      url: base,
      body: { type: 'raw', language: 'json', text: '{"name":"Pidge","emoji":"🐦"}' },
    });
    const echo = echoOf(res.body);
    expect(Buffer.from(echo.body, 'base64').toString()).toBe('{"name":"Pidge","emoji":"🐦"}');
    expect(received(echo, 'content-type')).toEqual(['application/json']);
    expect(received(echo, 'content-length')).toEqual([
      String(Buffer.byteLength('{"name":"Pidge","emoji":"🐦"}')),
    ]);
  });

  it('sends a multipart form with a file that the server parses back', async () => {
    const file = new Uint8Array([0, 10, 13, 45, 45, 255]); // includes CR, LF and "--"
    const res = await sendRequest({
      method: 'PUT',
      url: base,
      body: {
        type: 'multipart',
        fields: [
          { kind: 'text', name: 'note', value: 'hi' },
          { kind: 'file', name: 'upload', fileName: 'x.bin', data: file },
        ],
      },
    });
    const echo = echoOf(res.body);
    const form = await new Response(Buffer.from(echo.body, 'base64'), {
      headers: { 'content-type': received(echo, 'content-type')[0] ?? '' },
    }).formData();
    expect(form.get('note')).toBe('hi');
    expect([...new Uint8Array(await (form.get('upload') as File).arrayBuffer())]).toEqual([...file]);
  });

  it('sends a body with GET and binary bytes unchanged', async () => {
    const res = await sendRequest({
      method: 'GET',
      url: base,
      body: { type: 'binary', data: new Uint8Array([255, 0, 128]) },
    });
    const echo = echoOf(res.body);
    expect([...Buffer.from(echo.body, 'base64')]).toEqual([255, 0, 128]);
    expect(received(echo, 'content-type')).toEqual(['application/octet-stream']);
  });

  it('sends a URL-encoded form', async () => {
    const res = await sendRequest({
      method: 'POST',
      url: base,
      body: { type: 'urlencoded', fields: [{ name: 'a b', value: 'c&d' }] },
    });
    const echo = echoOf(res.body);
    expect(Buffer.from(echo.body, 'base64').toString()).toBe('a+b=c%26d');
    expect(new URLSearchParams(Buffer.from(echo.body, 'base64').toString()).get('a b')).toBe('c&d');
  });

  it('rejects bad input before sending anything', async () => {
    const err = await sendRequest({ method: 'GET', url: 'ftp://example.com' }).catch((e: unknown) => e);
    expect((err as EngineError).code).toBe('UNSUPPORTED_PROTOCOL');
  });
});
