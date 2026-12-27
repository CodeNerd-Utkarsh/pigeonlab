import { describe, expect, it } from 'vitest';
import { generateCode, type CodeRequest } from './codegen.js';
import { parseCurl } from './curl.js';

const request: CodeRequest = {
  method: 'POST',
  url: 'https://api.test/items?tag=a b',
  params: [{ name: 'page', value: '2' }],
  headers: [
    { name: 'X-Note', value: `it's "quoted" & 100%` },
    { name: 'Off', value: 'x', enabled: false },
  ],
  body: { type: 'raw', language: 'json', text: '{"name":"Ada","admin":true,"tags":null}' },
  auth: { type: 'basic', username: 'ada', password: 'pw' },
  settings: { followRedirects: false, verifyTls: false, timeoutMs: 5000 },
};

describe('code export (FR-IMP-2)', () => {
  it('writes cURL for bash and cmd that imports back to the same request', () => {
    for (const target of ['curl-bash', 'curl-cmd'] as const) {
      const code = generateCode(request, target);
      const back = parseCurl(code).request;
      expect(back).toMatchObject({
        method: 'POST',
        url: 'https://api.test/items?tag=a b&page=2',
        headers: [
          { name: 'X-Note', value: `it's "quoted" & 100%` },
          { name: 'Content-Type', value: 'application/json' },
        ],
        body: { type: 'raw', language: 'json', text: '{"name":"Ada","admin":true,"tags":null}' },
        auth: { type: 'basic', username: 'ada', password: 'pw' },
        settings: { verifyTls: false, followRedirects: false, timeoutMs: 5000 },
      });
    }
  });

  it('writes fetch and Python requests code', () => {
    const fetch = generateCode(request, 'fetch');
    expect(fetch).toContain('await fetch("https://api.test/items?tag=a b&page=2", {');
    expect(fetch).toContain('"Authorization": "Basic YWRhOnB3"');
    expect(fetch).toContain('body: JSON.stringify({');
    expect(fetch).toContain('redirect: "manual"');
    const python = generateCode(request, 'python');
    expect(python).toContain('response = requests.post(');
    expect(python).toContain('"admin": True');
    expect(python).toContain('"tags": None');
    expect(python).toContain('auth=("ada", "pw")');
    expect(python).toContain('allow_redirects=False');
    expect(python).toContain('verify=False');
    expect(python).toContain('timeout=5');
    expect(generateCode({ method: 'PROPFIND', url: 'x.test' }, 'python')).toContain(
      'requests.request(\n    "PROPFIND",',
    );
  });
});
