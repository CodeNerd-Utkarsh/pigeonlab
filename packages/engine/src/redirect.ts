import type { PreparedRequest } from './request.js';

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export function isRedirect(status: number): boolean {
  return REDIRECT_STATUSES.has(status);
}

/**
 * The next URL for a redirect, or `undefined` when the response cannot be followed (no `Location`, or a
 * scheme other than http/https). The fragment of the original URL carries over when the new one has none.
 */
export function redirectTarget(from: URL, location: string | undefined): URL | undefined {
  if (!location?.trim()) return undefined;
  let next: URL;
  try {
    next = new URL(location.trim(), from);
  } catch {
    return undefined;
  }
  if (next.protocol !== 'http:' && next.protocol !== 'https:') return undefined;
  next.username = '';
  next.password = '';
  if (!next.hash && from.hash) next.hash = from.hash;
  return next;
}

function drop(headers: Record<string, string[]>, names: Iterable<string>): void {
  const lower = new Set([...names].map((name) => name.toLowerCase()));
  for (const key of Object.keys(headers)) if (lower.has(key.toLowerCase())) delete headers[key];
}

/**
 * The request to send after a redirect, following the Fetch standard (§4.4 HTTP-redirect fetch):
 * - 303 (except for HEAD), and 301/302 after POST, become GET without a body.
 * - 307 and 308 keep the method and body.
 * - Moving to another origin drops credentials (`Authorization`, `Cookie`, `Proxy-Authorization`, the auth
 *   header the user chose) and any `Host` the user set, so a redirect cannot leak them to another site.
 */
export function redirectRequest(previous: PreparedRequest, status: number, next: URL): PreparedRequest {
  const headers: Record<string, string[]> = {};
  for (const [name, values] of Object.entries(previous.headers)) headers[name] = [...values];

  let { method, body } = previous;
  const toGet =
    (status === 303 && method !== 'HEAD') || ((status === 301 || status === 302) && method === 'POST');
  if (toGet) {
    method = 'GET';
    body = undefined;
    drop(headers, [
      'content-type',
      'content-length',
      'content-encoding',
      'content-language',
      'content-location',
    ]);
  }
  if (next.origin !== previous.url.origin) {
    drop(headers, [
      'authorization',
      'cookie',
      'proxy-authorization',
      'host',
      ...(previous.authHeader ? [previous.authHeader] : []),
    ]);
  }
  const request: PreparedRequest = { method, url: next, headers };
  if (body) request.body = body;
  if (previous.authHeader && next.origin === previous.url.origin) request.authHeader = previous.authHeader;
  return request;
}
