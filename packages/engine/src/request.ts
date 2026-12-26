import { authParts, type Auth } from './auth.js';
import { encodeBody, type RequestBody } from './body.js';
import type { RequestSettings } from './settings.js';
import { EngineError } from './errors.js';

/** The standard methods offered in the UI (FR-REQ-1). Any other valid HTTP token works as a custom method. */
export const STANDARD_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const;

/** One row of a key-value table (query params, headers). Rows with `enabled: false` or an empty name are skipped. */
export interface KeyValue {
  name: string;
  value: string;
  enabled?: boolean;
}

/** A request as the user built it. */
export interface RequestSpec {
  /** Any HTTP token; sent upper-cased. */
  method: string;
  /** Absolute http(s) URL. A URL without a scheme gets `http://`. It may already contain a query string. */
  url: string;
  /** Appended to the URL's own query string, in order. */
  params?: KeyValue[];
  /** Sent in order. The same name may appear more than once. */
  headers?: KeyValue[];
  /** Defaults to no body. Any method may carry one. */
  body?: RequestBody;
  /**
   * Defaults to none. With no auth set, credentials in the URL (`user:pass@`) are sent as Basic auth.
   * Either way they are removed from the URL.
   */
  auth?: Auth;
  /** Timeout, redirects, TLS, proxy and CA (FR-REQ-6). */
  settings?: RequestSettings;
}

/** A validated request, ready to send. */
export interface PreparedRequest {
  method: string;
  /** The URL to request. It never carries credentials: those become an `Authorization` header. */
  url: URL;
  /** Header name → values, in the order given. Names keep the user's spelling. */
  headers: Record<string, string[]>;
  /** The encoded body, if any. */
  body?: Uint8Array;
  /** The name of the header auth added, so a redirect to another site can drop it. */
  authHeader?: string;
}

// RFC 9110 §5.6.2 token characters.
const TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
// Header values may not contain CR, LF or NUL (RFC 9110 §5.5).
const BAD_VALUE = /[\r\n\0]/;

function activeRows(rows: KeyValue[] | undefined): KeyValue[] {
  return (rows ?? []).filter((row) => row.enabled !== false && row.name.trim() !== '');
}

/** Upper-cases and validates a method. */
export function normalizeMethod(method: string): string {
  const upper = method.trim().toUpperCase();
  if (!TOKEN.test(upper)) {
    throw new EngineError('INVALID_METHOD', `"${method}" is not a valid HTTP method.`);
  }
  return upper;
}

/**
 * Builds the final URL: parses `url` (adding `http://` if it has no scheme) and appends the enabled params.
 * The URL's existing query string is kept exactly as written.
 */
export function buildUrl(url: string, params?: KeyValue[]): URL {
  const trimmed = url.trim();
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch (err) {
    throw new EngineError('INVALID_URL', `"${url}" is not a valid URL.`, { cause: err });
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new EngineError(
      'UNSUPPORTED_PROTOCOL',
      `Only http and https URLs are supported, not ${parsed.protocol.slice(0, -1)}.`,
    );
  }
  const extra = activeRows(params).map(
    (row) => `${encodeURIComponent(row.name)}=${encodeURIComponent(row.value)}`,
  );
  if (extra.length > 0) {
    const existing = parsed.search.slice(1);
    parsed.search = [existing, ...extra].filter((part) => part !== '').join('&');
  }
  return parsed;
}

/** Validates the enabled headers and groups them by name, adding the default `User-Agent` if none is set. */
export function buildHeaders(headers: KeyValue[] | undefined, userAgent: string): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  let hasUserAgent = false;
  for (const { name: rawName, value } of activeRows(headers)) {
    const name = rawName.trim();
    if (!TOKEN.test(name)) {
      throw new EngineError('INVALID_HEADER', `"${rawName}" is not a valid header name.`);
    }
    if (BAD_VALUE.test(value)) {
      throw new EngineError('INVALID_HEADER', `The value of header "${name}" contains a line break.`);
    }
    if (name.toLowerCase() === 'user-agent') hasUserAgent = true;
    (result[name] ??= []).push(value);
  }
  if (!hasUserAgent) result['User-Agent'] = [userAgent];
  return result;
}

function findHeader(headers: Record<string, string[]>, name: string): string | undefined {
  return Object.keys(headers).find((key) => key.toLowerCase() === name);
}

function dropHeader(headers: Record<string, string[]>, name: string): void {
  for (const key of Object.keys(headers)) if (key.toLowerCase() === name) delete headers[key];
}

/**
 * Validates a request and turns it into what goes on the wire. Throws `EngineError` for bad input.
 *
 * The engine owns message framing: any `Content-Length` or `Transfer-Encoding` the user set is replaced, since
 * a wrong one makes the request hang or be cut short. A user's `Content-Type` wins, except for multipart bodies,
 * which need the engine's boundary. Auth is applied last and replaces a header of the same name.
 */
export function prepareRequest(spec: RequestSpec, userAgent: string, boundary?: string): PreparedRequest {
  const headers = buildHeaders(spec.headers, userAgent);
  dropHeader(headers, 'content-length');
  dropHeader(headers, 'transfer-encoding');
  const url = buildUrl(spec.url, spec.params);
  let auth = spec.auth;
  if ((auth === undefined || auth.type === 'none') && (url.username || url.password)) {
    auth = {
      type: 'basic',
      username: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
    };
  }
  url.username = '';
  url.password = '';
  const { header, param } = authParts(auth);
  if (param) {
    const pair = `${encodeURIComponent(param.name)}=${encodeURIComponent(param.value)}`;
    url.search = url.search ? `${url.search}&${pair}` : `?${pair}`;
  }
  if (header) {
    dropHeader(headers, header.name.toLowerCase());
    headers[header.name] = [header.value];
  }
  const prepared: PreparedRequest = { method: normalizeMethod(spec.method), url, headers };
  if (header) prepared.authHeader = header.name;
  const encoded = encodeBody(spec.body, boundary);
  if (encoded) {
    if (encoded.required) dropHeader(headers, 'content-type');
    if (!findHeader(headers, 'content-type')) headers['Content-Type'] = [encoded.contentType];
    headers['Content-Length'] = [String(encoded.bytes.byteLength)];
    prepared.body = encoded.bytes;
  }
  return prepared;
}
