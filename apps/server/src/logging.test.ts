import { Writable } from 'node:stream';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { CENSOR, loggerOptions, safeUrl } from './logging.js';

/** A logger that writes JSON lines into an array. */
function capture() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _enc, done) {
      lines.push(String(chunk));
      done();
    },
  });
  return { lines, options: loggerOptions({ PIGEONLAB_LOG_LEVEL: 'debug' }, stream) };
}

const SECRETS = [
  's3cret-token',
  'hunter2',
  'Bearer abc.def',
  'session=xyz',
  'ghp_fake',
  '-----BEGIN',
  'user body text',
];

describe('server logs (FR-SRV-4)', () => {
  it('redacts secrets at the logger, whatever a call site passes in', async () => {
    const { lines, options } = capture();
    const app = Fastify({ logger: options });
    // A careless call site: whole objects full of fake secrets.
    app.log.info(
      {
        req: {
          headers: {
            authorization: 'Bearer abc.def',
            cookie: 'session=xyz',
            'x-pigeonlab-token': 's3cret-token',
          },
        },
        user: { password: 'hunter2', token: 's3cret-token', apiKey: 'ghp_fake' },
        request: {
          auth: { password: 'hunter2' },
          headers: [{ name: 'X-Key', value: 'ghp_fake' }],
          body: 'user body text',
        },
        settings: { caCertificates: '-----BEGIN CERTIFICATE-----' },
        deep: { a: { b: { secret: 's3cret-token' } } },
      },
      'careless',
    );
    await app.close();
    const text = lines.join('');
    for (const secret of SECRETS) expect(text).not.toContain(secret);
    expect(text).toContain(CENSOR);
  });

  it('keeps credentials and query strings out of logged URLs', () => {
    expect(safeUrl('https://ada:pw@api.test/v1/users?token=abc#x')).toBe('https://api.test/v1/users?…');
    expect(safeUrl('not a url?key=1')).toBe('not a url?…');
  });

  it('logs each API call once, with a request id, and never its query string', async () => {
    const { lines, options } = capture();
    const app = await buildApp({ webRoot: null, dataDir: '/tmp/pigeonlab-log-test', logger: options });
    const res = await app.inject({
      url: '/api/nope?token=s3cret-token',
      headers: { host: '127.0.0.1:5199', 'x-request-id': 'abc-123' },
    });
    await app.close();
    expect(res.headers['x-request-id']).toBe('abc-123');
    const records = lines.map((l) => JSON.parse(l) as Record<string, unknown>);
    const done = records.find((r) => r['msg'] === 'request completed');
    expect(done).toMatchObject({
      reqId: 'abc-123',
      req: { method: 'GET', path: '/api/nope?…' },
      res: { statusCode: 401 },
    });
    expect(lines.join('')).not.toContain('s3cret-token');
  });
});
