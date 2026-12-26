import { X509Certificate } from 'node:crypto';
import { isIP } from 'node:net';
import { EngineError } from './errors.js';

/** Where requests go through an HTTP proxy. */
export type ProxySetting =
  /** Use `HTTPS_PROXY` / `HTTP_PROXY` and `NO_PROXY` from the environment (the default). */
  | { mode: 'env' }
  /** Never use a proxy. */
  | { mode: 'none' }
  /** Always use this proxy, for example `http://user:pass@proxy.local:3128`. */
  | { mode: 'url'; url: string };

/** Settings for one request (FR-REQ-6). Every field is optional. */
export interface RequestSettings {
  /** Milliseconds for the whole request, redirects included. 0 means no limit (the default); cancel instead. */
  timeoutMs?: number;
  /** Follow redirects (default true). */
  followRedirects?: boolean;
  /** How many redirects to follow before failing (default 10). */
  maxRedirects?: number;
  /** Check the server's TLS certificate (default true). Turning it off is unsafe; the UI warns. */
  verifyTls?: boolean;
  /** Default `{ mode: 'env' }`. */
  proxy?: ProxySetting;
  /** Extra trusted CA certificates in PEM, added to Node's built-in list, for example a company's own CA. */
  caCertificates?: string;
}

export interface ResolvedSettings {
  timeoutMs: number;
  followRedirects: boolean;
  maxRedirects: number;
  verifyTls: boolean;
  proxy: ProxySetting;
  /** Parsed PEM certificates, or empty. */
  ca: string[];
}

export const DEFAULT_MAX_REDIRECTS = 10;

const PEM = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g;

function wholeNumber(value: number | undefined, fallback: number, what: string): number {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < 0) {
    throw new EngineError('INVALID_SETTINGS', `${what} must be a whole number of 0 or more.`);
  }
  return value;
}

/** Splits and checks a PEM bundle. Throws `INVALID_CA` if it holds no readable certificate. */
export function parseCaBundle(pem: string): string[] {
  const certs = pem.match(PEM) ?? [];
  if (certs.length === 0) {
    throw new EngineError('INVALID_CA', 'The custom CA file has no PEM certificate in it.');
  }
  for (const cert of certs) {
    try {
      new X509Certificate(cert);
    } catch (err) {
      throw new EngineError('INVALID_CA', 'The custom CA file has a certificate that cannot be read.', {
        cause: err,
      });
    }
  }
  return certs;
}

/** Fills in defaults and validates. Throws `EngineError` for bad values. */
export function resolveSettings(settings: RequestSettings = {}): ResolvedSettings {
  return {
    timeoutMs: wholeNumber(settings.timeoutMs, 0, 'The timeout'),
    followRedirects: settings.followRedirects ?? true,
    maxRedirects: wholeNumber(settings.maxRedirects, DEFAULT_MAX_REDIRECTS, 'The redirect limit'),
    verifyTls: settings.verifyTls ?? true,
    proxy: settings.proxy ?? { mode: 'env' },
    ca: settings.caCertificates?.trim() ? parseCaBundle(settings.caCertificates) : [],
  };
}

type Env = Record<string, string | undefined>;

function envValue(env: Env, name: string): string | undefined {
  const value = env[name.toLowerCase()] ?? env[name.toUpperCase()];
  return value?.trim() ? value.trim() : undefined;
}

function isLoopback(hostname: string): boolean {
  const host = hostname.replace(/^\[(.*)\]$/, '$1').toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host === '::1') return true;
  return isIP(host) === 4 && host.startsWith('127.');
}

/** Splits a `NO_PROXY` entry: `host`, `host:port`, `[v6]`, `[v6]:port` or a bare IPv6 address. */
function splitHostPort(entry: string): { host: string; port: string | undefined } {
  const bracketed = /^\[([^\]]+)\](?::(\d+))?$/.exec(entry);
  if (bracketed) return { host: bracketed[1] ?? '', port: bracketed[2] };
  if ((entry.match(/:/g) ?? []).length > 1) return { host: entry, port: undefined }; // bare IPv6
  const [host = '', port] = entry.split(':');
  return { host, port };
}

/**
 * True when `NO_PROXY` says to skip the proxy for this host: `*`, an exact host, or a domain suffix
 * (`example.com` and `.example.com` both match `api.example.com`). An entry may name a port (`host:8080`).
 */
export function bypassesProxy(url: URL, noProxy: string | undefined): boolean {
  if (!noProxy) return false;
  const host = url.hostname.replace(/^\[(.*)\]$/, '$1').toLowerCase();
  const port = url.port || (url.protocol === 'https:' ? '443' : '80');
  return noProxy
    .split(/[\s,]+/)
    .filter(Boolean)
    .some((rawEntry) => {
      const entry = rawEntry.toLowerCase();
      if (entry === '*') return true;
      const { host: entryHostRaw, port: entryPort } = splitHostPort(entry);
      const entryHost = entryHostRaw.replace(/^\*?\./, '');
      if (entryPort && entryPort !== port) return false;
      return host === entryHost || host.endsWith(`.${entryHost}`);
    });
}

/**
 * The proxy to use for a URL, or `undefined` to connect directly. Loopback hosts never use a proxy from the
 * environment, so a developer's own local servers always work.
 */
export function proxyFor(url: URL, setting: ProxySetting, env: Env): URL | undefined {
  let raw: string | undefined;
  if (setting.mode === 'none') return undefined;
  if (setting.mode === 'url') {
    raw = setting.url.trim();
  } else {
    if (isLoopback(url.hostname)) return undefined;
    if (bypassesProxy(url, envValue(env, 'no_proxy'))) return undefined;
    raw = url.protocol === 'https:' ? envValue(env, 'https_proxy') : envValue(env, 'http_proxy');
    if (!raw) return undefined;
  }
  let proxy: URL;
  try {
    proxy = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `http://${raw}`);
  } catch (err) {
    throw new EngineError('INVALID_PROXY', `"${raw}" is not a valid proxy URL.`, { cause: err });
  }
  if (proxy.protocol !== 'http:') {
    throw new EngineError(
      'INVALID_PROXY',
      `Only http:// proxies are supported, not ${proxy.protocol.slice(0, -1)}.`,
    );
  }
  return proxy;
}
