import { describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { formatLine, safeUrl } from './logging.js';

describe('server logs (FR-SRV-4)', () => {
  it('keeps credentials and query strings out of logged URLs', () => {
    expect(safeUrl('https://ada:pw@api.test/v1/users?token=abc#x')).toBe('https://api.test/v1/users?…');
    expect(safeUrl('not a url?key=1')).toBe('not a url?…');
    expect(formatLine(JSON.stringify({ level: 30, time: 0, msg: 'hello' }), false)).toMatch(
      /^\d\d:\d\d:\d\d INFO {2}hello\n$/,
    );
  });

  it('logs one line per API call, without the query string', async () => {
    const lines: string[] = [];
    const app = await buildApp({
      webRoot: null,
      dataDir: '/tmp/pigeonlab-log-test',
      logger: { level: 'info', stream: { write: (line: string) => lines.push(line) } },
    });
    await app.inject({ url: '/api/nope?token=s3cret', headers: { host: '127.0.0.1:5199' } });
    await app.inject({ url: '/api/health', headers: { host: '127.0.0.1:5199' } });
    await app.close();
    const text = lines.join('');
    expect(text).toContain('GET /api/nope?… →');
    expect(text).not.toContain('s3cret');
    expect(text).not.toContain('/api/health'); // polling stays quiet at info
  });
});
