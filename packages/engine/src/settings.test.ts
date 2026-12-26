import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EngineError } from './errors.js';
import { bypassesProxy, parseCaBundle, proxyFor, resolveSettings } from './settings.js';

const CA = readFileSync(new URL('../test-fixtures/ca.pem', import.meta.url), 'utf8');
const SERVER = readFileSync(new URL('../test-fixtures/server.pem', import.meta.url), 'utf8');

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (err) {
    return err instanceof EngineError ? err.code : 'not an EngineError';
  }
  return undefined;
}

describe('resolveSettings', () => {
  it('fills in safe defaults', () => {
    expect(resolveSettings()).toEqual({
      timeoutMs: 0,
      followRedirects: true,
      maxRedirects: 10,
      verifyTls: true,
      proxy: { mode: 'env' },
      ca: [],
    });
  });

  it('rejects negative or fractional numbers', () => {
    expect(codeOf(() => resolveSettings({ timeoutMs: -1 }))).toBe('INVALID_SETTINGS');
    expect(codeOf(() => resolveSettings({ maxRedirects: 1.5 }))).toBe('INVALID_SETTINGS');
    expect(resolveSettings({ maxRedirects: 0 }).maxRedirects).toBe(0);
  });

  it('treats a blank CA field as none', () => {
    expect(resolveSettings({ caCertificates: '  \n' }).ca).toEqual([]);
  });
});

describe('parseCaBundle', () => {
  it('splits a bundle into certificates', () => {
    expect(parseCaBundle(`${CA}\n${SERVER}`)).toHaveLength(2);
  });

  it('rejects text with no certificate, or a damaged one', () => {
    expect(codeOf(() => parseCaBundle('not a certificate'))).toBe('INVALID_CA');
    const damaged = CA.replace(/\n[A-Za-z0-9+/]{20}/, '\n!!!!!!!!!!!!!!!!!!!!');
    expect(codeOf(() => parseCaBundle(damaged))).toBe('INVALID_CA');
  });
});

describe('bypassesProxy', () => {
  const url = (href: string) => new URL(href);

  it.each([
    ['*', 'http://anything.test/', true],
    ['example.com', 'http://example.com/', true],
    ['example.com', 'http://api.example.com/', true],
    ['.example.com', 'http://api.example.com/', true],
    ['*.example.com', 'http://api.example.com/', true],
    ['example.com', 'http://notexample.com/', false],
    ['internal:8080', 'http://internal:8080/', true],
    ['internal:8080', 'http://internal:9090/', false],
    ['internal:443', 'https://internal/', true],
    ['a.test, b.test ,c.test', 'http://b.test/', true],
    ['10.0.0.5', 'http://10.0.0.5/', true],
    ['[::2]', 'http://[::2]/', true],
    ['::2', 'http://[::2]/', true],
    ['[::2]:8080', 'http://[::2]:8080/', true],
    ['[::2]:8080', 'http://[::2]/', false],
    ['', 'http://example.com/', false],
  ])('NO_PROXY=%j and %s → %s', (noProxy, href, expected) => {
    expect(bypassesProxy(url(href), noProxy)).toBe(expected);
  });
});

describe('proxyFor', () => {
  const env = { HTTP_PROXY: 'http://proxy:3128', https_proxy: 'proxy-s:3129', NO_PROXY: 'internal.test' };

  it('picks the proxy for the scheme from the environment, either case', () => {
    expect(proxyFor(new URL('http://api.test/'), { mode: 'env' }, env)?.href).toBe('http://proxy:3128/');
    expect(proxyFor(new URL('https://api.test/'), { mode: 'env' }, env)?.href).toBe('http://proxy-s:3129/');
  });

  it('skips NO_PROXY hosts and loopback hosts', () => {
    expect(proxyFor(new URL('http://internal.test/'), { mode: 'env' }, env)).toBeUndefined();
    for (const href of [
      'http://localhost:3000/',
      'http://127.0.0.1/',
      'http://[::1]/',
      'http://app.localhost/',
    ]) {
      expect(proxyFor(new URL(href), { mode: 'env' }, env)).toBeUndefined();
    }
  });

  it('connects directly when the environment sets no proxy, or with mode none', () => {
    expect(proxyFor(new URL('http://api.test/'), { mode: 'env' }, {})).toBeUndefined();
    expect(proxyFor(new URL('http://api.test/'), { mode: 'none' }, env)).toBeUndefined();
  });

  it('always uses an explicit proxy, even for loopback', () => {
    expect(proxyFor(new URL('http://localhost/'), { mode: 'url', url: 'http://u:p@px:8080' }, {})?.host).toBe(
      'px:8080',
    );
  });

  it('rejects proxies that are not http://', () => {
    expect(
      codeOf(() => proxyFor(new URL('http://a.test/'), { mode: 'url', url: 'socks5://px:1080' }, {})),
    ).toBe('INVALID_PROXY');
    expect(codeOf(() => proxyFor(new URL('http://a.test/'), { mode: 'url', url: 'http://' }, {}))).toBe(
      'INVALID_PROXY',
    );
  });
});
