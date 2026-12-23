import { describe, expect, it } from 'vitest';
import { EngineError } from './errors.js';
import { buildHeaders, buildUrl, normalizeMethod, prepareRequest } from './request.js';

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (err) {
    return err instanceof EngineError ? err.code : 'not an EngineError';
  }
  return undefined;
}

describe('normalizeMethod', () => {
  it.each(['GET', 'post', ' Patch ', 'PROPFIND', 'MY-METHOD'])('accepts %j', (method) => {
    expect(normalizeMethod(method)).toBe(method.trim().toUpperCase());
  });

  it.each(['', 'GET /', 'GE\nT', 'BAD(METHOD)'])('rejects %j', (method) => {
    expect(codeOf(() => normalizeMethod(method))).toBe('INVALID_METHOD');
  });
});

describe('buildUrl', () => {
  it('keeps a full URL as it is', () => {
    expect(buildUrl('https://api.example.com/v1/items?x=1#top').href).toBe(
      'https://api.example.com/v1/items?x=1#top',
    );
  });

  it('adds http:// when the scheme is missing', () => {
    expect(buildUrl('localhost:3000/api').href).toBe('http://localhost:3000/api');
  });

  it('appends enabled params after the existing query, encoded, in order', () => {
    const url = buildUrl('http://h/p?a=1', [
      { name: 'q', value: 'hello world & more' },
      { name: 'skip', value: 'x', enabled: false },
      { name: '', value: 'empty row' },
      { name: 'q', value: 'second' },
      { name: 'flag', value: '' },
    ]);
    expect(url.search).toBe('?a=1&q=hello%20world%20%26%20more&q=second&flag=');
  });

  it('leaves the existing query exactly as written', () => {
    expect(buildUrl('http://h/?a=%20b+c', [{ name: 'd', value: 'e' }]).search).toBe('?a=%20b+c&d=e');
  });

  it('adds a query to a URL that has none', () => {
    expect(buildUrl('http://h/p', [{ name: 'a', value: '1' }]).href).toBe('http://h/p?a=1');
  });

  it('rejects text that is not a URL', () => {
    expect(codeOf(() => buildUrl('http://exa mple.com'))).toBe('INVALID_URL');
    expect(codeOf(() => buildUrl(''))).toBe('INVALID_URL');
  });

  it('rejects schemes other than http and https', () => {
    expect(codeOf(() => buildUrl('ftp://example.com/file'))).toBe('UNSUPPORTED_PROTOCOL');
    expect(codeOf(() => buildUrl('file:///etc/passwd'))).toBe('UNSUPPORTED_PROTOCOL');
  });
});

describe('buildHeaders', () => {
  it('keeps enabled rows in order, groups repeated names and adds the default User-Agent', () => {
    expect(
      buildHeaders(
        [
          { name: 'Accept', value: 'application/json' },
          { name: 'X-Off', value: '1', enabled: false },
          { name: ' ', value: 'blank row' },
          { name: 'X-Multi', value: 'a' },
          { name: 'X-Multi', value: 'b' },
          { name: 'X-Empty', value: '' },
        ],
        'PigeonLab/test',
      ),
    ).toEqual({
      Accept: ['application/json'],
      'X-Multi': ['a', 'b'],
      'X-Empty': [''],
      'User-Agent': ['PigeonLab/test'],
    });
  });

  it('lets the user override User-Agent, in any case', () => {
    expect(buildHeaders([{ name: 'user-agent', value: 'mine' }], 'PigeonLab/test')).toEqual({
      'user-agent': ['mine'],
    });
  });

  it('uses the default User-Agent when the user’s one is disabled', () => {
    expect(buildHeaders([{ name: 'User-Agent', value: 'mine', enabled: false }], 'PigeonLab/test')).toEqual({
      'User-Agent': ['PigeonLab/test'],
    });
  });

  it('rejects invalid names and values with line breaks (header injection)', () => {
    expect(codeOf(() => buildHeaders([{ name: 'Bad Name', value: 'x' }], 'ua'))).toBe('INVALID_HEADER');
    expect(codeOf(() => buildHeaders([{ name: 'X', value: 'a\r\nInjected: 1' }], 'ua'))).toBe(
      'INVALID_HEADER',
    );
  });
});

describe('prepareRequest', () => {
  it('combines method, URL and headers', () => {
    const prepared = prepareRequest(
      { method: 'delete', url: 'api.test/items/1', params: [{ name: 'force', value: 'true' }] },
      'ua',
    );
    expect(prepared.method).toBe('DELETE');
    expect(prepared.url.href).toBe('http://api.test/items/1?force=true');
    expect(prepared.headers).toEqual({ 'User-Agent': ['ua'] });
  });
});
