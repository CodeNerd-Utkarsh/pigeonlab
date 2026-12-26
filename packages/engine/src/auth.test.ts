import { describe, expect, it } from 'vitest';
import { authParts, type Auth } from './auth.js';
import { EngineError } from './errors.js';
import { prepareRequest } from './request.js';

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (err) {
    return err instanceof EngineError ? err.code : 'not an EngineError';
  }
  return undefined;
}

const decodeBasic = (value: string) => Buffer.from(value.replace(/^Basic /, ''), 'base64').toString('utf8');

describe('authParts', () => {
  it('adds nothing for no auth', () => {
    expect(authParts(undefined)).toEqual({});
    expect(authParts({ type: 'none' })).toEqual({});
  });

  it('encodes Basic auth as UTF-8 base64 (RFC 7617)', () => {
    const { header } = authParts({ type: 'basic', username: 'José', password: 'p:ä ss' });
    expect(header?.name).toBe('Authorization');
    expect(header?.value).toMatch(/^Basic [A-Za-z0-9+/=]+$/);
    expect(decodeBasic(header?.value ?? '')).toBe('José:p:ä ss');
  });

  it('allows an empty Basic username or password', () => {
    expect(decodeBasic(authParts({ type: 'basic', username: '', password: 'x' }).header?.value ?? '')).toBe(
      ':x',
    );
  });

  it('refuses a colon in the Basic username', () => {
    expect(codeOf(() => authParts({ type: 'basic', username: 'a:b', password: '' }))).toBe('INVALID_AUTH');
  });

  it('sends a Bearer token, trimmed', () => {
    expect(authParts({ type: 'bearer', token: '  abc.def.ghi \n' }).header).toEqual({
      name: 'Authorization',
      value: 'Bearer abc.def.ghi',
    });
  });

  it('refuses line breaks inside a token or key (header injection)', () => {
    expect(codeOf(() => authParts({ type: 'bearer', token: 'abc\r\nX-Evil: 1' }))).toBe('INVALID_AUTH');
    expect(codeOf(() => authParts({ type: 'apikey', name: 'X-Key', value: 'a\nb', in: 'header' }))).toBe(
      'INVALID_AUTH',
    );
  });

  it('sends an API key as a header or a query param', () => {
    expect(authParts({ type: 'apikey', name: ' X-Api-Key ', value: 'k1', in: 'header' })).toEqual({
      header: { name: 'X-Api-Key', value: 'k1' },
    });
    expect(authParts({ type: 'apikey', name: 'api key', value: 'k&1', in: 'query' })).toEqual({
      param: { name: 'api key', value: 'k&1' },
    });
  });

  it('refuses an API key with no name, or an invalid header name', () => {
    expect(codeOf(() => authParts({ type: 'apikey', name: ' ', value: 'k', in: 'query' }))).toBe(
      'INVALID_AUTH',
    );
    expect(codeOf(() => authParts({ type: 'apikey', name: 'bad name', value: 'k', in: 'header' }))).toBe(
      'INVALID_AUTH',
    );
  });
});

describe('prepareRequest with auth', () => {
  const prepare = (auth: Auth | undefined, url = 'http://h/p', headers = [{ name: 'x', value: '1' }]) =>
    prepareRequest({ method: 'GET', url, headers, ...(auth ? { auth } : {}) }, 'ua');

  it('replaces a header of the same name the user set, in any case', () => {
    const prepared = prepare({ type: 'bearer', token: 't' }, 'http://h/', [
      { name: 'authorization', value: 'Bearer old' },
    ]);
    expect(prepared.headers).toEqual({ 'User-Agent': ['ua'], Authorization: ['Bearer t'] });
  });

  it('appends a query API key after the URL query and params, encoded', () => {
    const prepared = prepareRequest(
      {
        method: 'GET',
        url: 'http://h/p?a=1',
        params: [{ name: 'b', value: '2' }],
        auth: { type: 'apikey', name: 'api_key', value: 's p&c', in: 'query' },
      },
      'ua',
    );
    expect(prepared.url.search).toBe('?a=1&b=2&api_key=s%20p%26c');
    expect(prepare({ type: 'apikey', name: 'k', value: 'v', in: 'query' }).url.href).toBe('http://h/p?k=v');
  });

  it('uses URL credentials as Basic auth when no auth is set, and removes them from the URL', () => {
    const prepared = prepare(undefined, 'http://ada:s%40cret@h/p');
    expect(decodeBasic(prepared.headers['Authorization']?.[0] ?? '')).toBe('ada:s@cret');
    expect(prepared.url.href).toBe('http://h/p');
  });

  it('lets explicit auth win over URL credentials, and still removes them', () => {
    const prepared = prepare({ type: 'bearer', token: 't' }, 'http://ada:pw@h/p');
    expect(prepared.headers['Authorization']).toEqual(['Bearer t']);
    expect(prepared.url.href).toBe('http://h/p');
  });
});
