// Two-way sync between the URL's query string and the params table (FR-REQ-2).
// The URL is the source of truth for enabled params; editing the table rewrites the query.
import { newId, type Row } from './model.js';

function decode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part; // a stray % stays as typed
  }
}

/** Encodes a name or value for a query string, leaving `{{variables}}` readable. */
export function encodeQueryPart(part: string): string {
  return encodeURIComponent(part)
    .replace(/%7B%7B/gi, '{{')
    .replace(/%7D%7D/gi, '}}');
}

function split(url: string): { base: string; query: string | undefined; hash: string } {
  const hashAt = url.indexOf('#');
  const beforeHash = hashAt === -1 ? url : url.slice(0, hashAt);
  const hash = hashAt === -1 ? '' : url.slice(hashAt);
  const queryAt = beforeHash.indexOf('?');
  return queryAt === -1
    ? { base: beforeHash, query: undefined, hash }
    : { base: beforeHash.slice(0, queryAt), query: beforeHash.slice(queryAt + 1), hash };
}

/**
 * The params in a URL's query, decoded. `previous` lets rows keep their ids while the user types, so focus and
 * React keys stay stable.
 */
export function parseQuery(url: string, previous: Row[] = []): Row[] {
  const { query } = split(url);
  if (!query) return [];
  return query
    .split('&')
    .filter((part) => part !== '')
    .map((part, index) => {
      const eq = part.indexOf('=');
      const name = decode(eq === -1 ? part : part.slice(0, eq));
      const value = eq === -1 ? '' : decode(part.slice(eq + 1));
      return { id: previous[index]?.id ?? newId(), name, value, enabled: true };
    });
}

/** The URL with its query replaced by these rows (names without a value keep no `=`). */
export function withQuery(url: string, rows: Row[]): string {
  const { base, hash } = split(url);
  const parts = rows
    .filter((row) => row.name !== '' || row.value !== '')
    .map((row) =>
      row.value === ''
        ? encodeQueryPart(row.name)
        : `${encodeQueryPart(row.name)}=${encodeQueryPart(row.value)}`,
    );
  return `${base}${parts.length > 0 ? `?${parts.join('&')}` : ''}${hash}`;
}
