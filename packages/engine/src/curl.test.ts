import { describe, expect, it } from 'vitest';
import { CurlError, looksLikeCurl, parseCurl, shellWords } from './curl.js';

describe('cURL import (FR-IMP-1)', () => {
  it('splits words like bash and Windows cmd do', () => {
    expect(shellWords(`curl 'a b' "c \\"d\\"" e\\ f $'g\\nh' \\\n  -k`)).toEqual([
      'curl',
      'a b',
      'c "d"',
      'e f',
      'g\nh',
      '-k',
    ]);
    expect(shellWords('curl ^"https://x.test/?a=1^&b=2^" ^\n  -H ^"Accept: */*^"')).toEqual([
      'curl',
      'https://x.test/?a=1&b=2',
      '-H',
      'Accept: */*',
    ]);
    expect(looksLikeCurl('  curl https://x')).toBe(true);
    expect(looksLikeCurl('https://curl.se')).toBe(false);
  });

  it('imports method, URL, headers, JSON body, basic auth, -k and -L', () => {
    const { request, warnings } = parseCurl(
      `curl -sSL -k -X PATCH 'https://api.test/users/42' -H 'Content-Type: application/json' -H "X-Id: 7" ` +
        `--data-raw '{"name":"Ada"}' -u ada:pw --compressed`,
    );
    expect(request).toMatchObject({
      name: 'PATCH /users/42',
      method: 'PATCH',
      url: 'https://api.test/users/42',
      headers: [
        { name: 'Content-Type', value: 'application/json' },
        { name: 'X-Id', value: '7' },
      ],
      body: { type: 'raw', language: 'json', text: '{"name":"Ada"}' },
      auth: { type: 'basic', username: 'ada', password: 'pw' },
      settings: { verifyTls: false, followRedirects: true },
    });
    expect(warnings).toEqual([]);
  });

  it('imports forms, -G, --json and HEAD, and warns about what it cannot carry over', () => {
    expect(parseCurl('curl https://x.test/login -d user=ada -d "pass=a%26b"').request).toMatchObject({
      method: 'POST',
      body: {
        type: 'urlencoded',
        fields: [
          { name: 'user', value: 'ada' },
          { name: 'pass', value: 'a&b' },
        ],
      },
    });
    expect(parseCurl('curl -G https://x.test/s -d q=1 -d page=2').request).toMatchObject({
      method: 'GET',
      url: 'https://x.test/s?q=1&page=2',
    });
    expect(parseCurl(`curl --json '{"a":1}' x.test/j`).request).toMatchObject({
      method: 'POST',
      headers: [
        { name: 'Content-Type', value: 'application/json' },
        { name: 'Accept', value: 'application/json' },
      ],
    });
    expect(parseCurl('curl -I https://x.test').request.method).toBe('HEAD');
    const upload = parseCurl(
      'curl -F name=Ada -F "avatar=@/tmp/me.png;type=image/png" --cert c.pem https://x.test/u',
    );
    expect(upload.request.body).toEqual({
      type: 'multipart',
      fields: [
        { kind: 'text', name: 'name', value: 'Ada' },
        { kind: 'file', name: 'avatar', fileName: 'me.png', contentType: 'image/png' },
      ],
    });
    expect(upload.warnings).toHaveLength(2);
    expect(() => parseCurl('wget https://x.test')).toThrow(CurlError);
    expect(() => parseCurl("curl 'https://x.test")).toThrow(CurlError);
  });
});
