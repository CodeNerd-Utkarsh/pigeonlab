// The on-disk workspace format, version 1 (FR-COL-4, spec §6). Pure: no file access here.
//
// my-workspace/
// ├── pigeonlab.json                     WorkspaceFile
// ├── collections/<slug>/collection.json  CollectionFile
// │   ├── <folder-slug>/folder.json      FolderFile (optional)
// │   └── <slug>.request.json            RequestFile
// ├── environments/<slug>.env.json       (#18)
// └── .pigeonlab/                        git-ignored: secrets (#20)
import type { Auth } from './auth.js';
import type { RawLanguage } from './body.js';
import type { KeyValue } from './request.js';
import type { RequestSettings } from './settings.js';

export const FORMAT_VERSION = 1;

export const WORKSPACE_FILE = 'pigeonlab.json';
export const COLLECTIONS_DIR = 'collections';
export const COLLECTION_FILE = 'collection.json';
export const FOLDER_FILE = 'folder.json';
export const REQUEST_SUFFIX = '.request.json';
export const ENVIRONMENTS_DIR = 'environments';
export const ENVIRONMENT_SUFFIX = '.env.json';

/**
 * A variable in an environment or the globals. A `secret` one is stored with an empty value: the
 * real value lives in `.pigeonlab/*.secrets.json`, which git ignores (FR-ENV-5).
 */
export interface Variable extends KeyValue {
  secret?: boolean;
}

/** Where secret values live, inside the workspace; ignored by git. */
export const SECRETS_DIR = '.pigeonlab';

export interface WorkspaceFile {
  pigeonlab: 1;
  type: 'workspace';
  name: string;
  /** Globals: the outermost variable scope (FR-ENV-2). */
  variables?: Variable[];
}

/** `environments/<slug>.env.json`; one is active at a time (FR-ENV-1). */
export interface EnvironmentFile {
  pigeonlab: 1;
  type: 'environment';
  name: string;
  variables?: Variable[];
}

/**
 * Auth as stored. `inherit` (or no `auth` at all) takes the nearest collection or folder auth;
 * `none` sends no credentials even if a parent has some (FR-COL-3).
 */
export type StoredAuth = Auth | { type: 'inherit' };

/** Shared by collections and folders: inherited by the requests inside (FR-COL-3). */
export interface Container {
  pigeonlab: 1;
  name: string;
  description?: string;
  auth?: StoredAuth;
  headers?: KeyValue[];
  variables?: KeyValue[];
}

export interface CollectionFile extends Container {
  type: 'collection';
}

export interface FolderFile extends Container {
  type: 'folder';
}

/** File contents are never stored: a file field or binary body keeps only its name. */
export type StoredMultipartField =
  | { kind: 'text'; name: string; value: string; enabled?: boolean }
  | { kind: 'file'; name: string; fileName: string; contentType?: string; enabled?: boolean };

export type StoredBody =
  | { type: 'none' }
  | { type: 'raw'; language: RawLanguage; text: string }
  | { type: 'urlencoded'; fields: KeyValue[] }
  | { type: 'multipart'; fields: StoredMultipartField[] }
  | { type: 'binary'; fileName?: string; contentType?: string };

export interface RequestFile {
  pigeonlab: 1;
  type: 'request';
  name: string;
  method: string;
  /** The URL as typed, query string included; `{{variables}}` kept as is. */
  url: string;
  params?: KeyValue[];
  headers?: KeyValue[];
  body?: StoredBody;
  auth?: StoredAuth;
  settings?: RequestSettings;
  /** Request variables: the innermost scope (FR-ENV-2). */
  variables?: KeyValue[];
}

export type FormatFile = WorkspaceFile | EnvironmentFile | CollectionFile | FolderFile | RequestFile;

export class FormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FormatError';
  }
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function checkKeyValues(v: unknown, field: string): void {
  if (v === undefined) return;
  if (
    !Array.isArray(v) ||
    !v.every(
      (kv) =>
        isObject(kv) &&
        typeof kv['name'] === 'string' &&
        typeof kv['value'] === 'string' &&
        (kv['secret'] === undefined || typeof kv['secret'] === 'boolean'),
    )
  ) {
    throw new FormatError(`"${field}" must be a list of { name, value }.`);
  }
}

/** Checks a parsed file against format v1 and returns it typed. Unknown extra fields are kept. */
export function parseFormatFile(value: unknown, expected: FormatFile['type']): FormatFile {
  if (!isObject(value)) throw new FormatError('Expected a JSON object.');
  const version = value['pigeonlab'];
  if (typeof version === 'number' && version > FORMAT_VERSION) {
    throw new FormatError(
      `Made by a newer PigeonLab (format ${version}); this version reads format ${FORMAT_VERSION}.`,
    );
  }
  if (version !== FORMAT_VERSION) throw new FormatError('Not a PigeonLab file: "pigeonlab": 1 is missing.');
  if (value['type'] !== expected)
    throw new FormatError(`Expected a ${expected} file, found "${String(value['type'])}".`);
  if (typeof value['name'] !== 'string' || !value['name'].trim())
    throw new FormatError('"name" is required.');
  checkKeyValues(value['headers'], 'headers');
  checkKeyValues(value['variables'], 'variables');
  if (
    value['auth'] !== undefined &&
    !(isObject(value['auth']) && typeof value['auth']['type'] === 'string')
  ) {
    throw new FormatError('"auth" must be an object with a "type".');
  }
  if (expected === 'request') {
    if (typeof value['method'] !== 'string' || typeof value['url'] !== 'string') {
      throw new FormatError('A request needs "method" and "url".');
    }
    checkKeyValues(value['params'], 'params');
    const body = value['body'];
    if (body !== undefined && !(isObject(body) && typeof body['type'] === 'string')) {
      throw new FormatError('"body" must be an object with a "type".');
    }
  }
  return value as unknown as FormatFile;
}

/** Stable, diff-friendly JSON: two-space indent and a final newline (FR-COL-4). */
export function serializeFormatFile(file: FormatFile): string {
  // A fixed head (version, type, name) keeps files easy to read and diffs stable, whatever built them.
  const { pigeonlab, type, name, ...rest } = file;
  return `${JSON.stringify({ pigeonlab, type, name, ...rest }, null, 2)}\n`;
}

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;

/** A file or folder name for a display name: lowercase, `a-z0-9-`, safe on every OS. */
export function slugify(name: string, fallback = 'untitled'): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
  if (!slug || WINDOWS_RESERVED.test(slug)) return slug ? `${slug}-1` : fallback;
  return slug;
}

/** The first of `base`, `base-2`, `base-3`… that `taken` does not have. */
export function uniqueName(base: string, taken: (candidate: string) => boolean, suffix = ''): string {
  if (!taken(`${base}${suffix}`)) return `${base}${suffix}`;
  for (let i = 2; ; i++) {
    const candidate = `${base}-${i}${suffix}`;
    if (!taken(candidate)) return candidate;
  }
}

export interface Inherited {
  /** Enabled headers from the collection and folders, inner ones replacing outer ones by name. */
  headers: (KeyValue & { from: string })[];
  /** The nearest auth that is not `inherit`, if any. */
  auth?: { auth: Auth; from: string };
}

/**
 * What a request inherits from the collection and folders around it, outermost first (FR-COL-3).
 * Header names compare case-insensitively.
 */
export function inheritFrom(chain: Pick<Container, 'name' | 'auth' | 'headers'>[]): Inherited {
  const headers = new Map<string, KeyValue & { from: string }>();
  let auth: Inherited['auth'];
  for (const level of chain) {
    for (const header of level.headers ?? []) {
      if (header.enabled === false || !header.name.trim()) continue;
      headers.set(header.name.toLowerCase(), { name: header.name, value: header.value, from: level.name });
    }
    if (level.auth && level.auth.type !== 'inherit') auth = { auth: level.auth, from: level.name };
  }
  return { headers: [...headers.values()], ...(auth ? { auth } : {}) };
}

/** Applies inherited headers and auth to a request's own (FR-COL-3). The request's own always win. */
export function applyInherited<T extends { headers?: KeyValue[]; auth?: StoredAuth }>(
  request: T,
  inherited: Inherited,
): Omit<T, 'auth'> & { headers: KeyValue[]; auth: Auth } {
  const own = request.headers ?? [];
  const ownNames = new Set(own.filter((h) => h.enabled !== false).map((h) => h.name.toLowerCase()));
  const headers = [
    ...inherited.headers
      .filter((h) => !ownNames.has(h.name.toLowerCase()))
      .map(({ name, value }) => ({ name, value })),
    ...own,
  ];
  const ownAuth = request.auth;
  const auth: Auth =
    !ownAuth || ownAuth.type === 'inherit' ? (inherited.auth?.auth ?? { type: 'none' }) : ownAuth;
  return { ...request, headers, auth };
}

/** A folder or request inside a bundle; folders carry their own items (FR-IMP-3). */
export type BundleItem = (FolderFile & { items: BundleItem[] }) | RequestFile;

/** A whole collection in one file, for sharing outside git (FR-IMP-3). Secrets are never included. */
export interface BundleFile {
  pigeonlab: 1;
  type: 'bundle';
  exportedAt: string;
  collection: CollectionFile & { items: BundleItem[] };
}

/** The file name a bundle is saved as. */
export const BUNDLE_SUFFIX = '.pigeonlab.json';

const MAX_BUNDLE_ITEMS = 10_000;

/** Checks a parsed bundle: every collection, folder and request against format v1. */
export function parseBundle(value: unknown): BundleFile {
  if (!isObject(value)) throw new FormatError('Expected a JSON object.');
  if (value['pigeonlab'] !== FORMAT_VERSION || value['type'] !== 'bundle') {
    throw new FormatError('Not a PigeonLab collection bundle: "type": "bundle" is missing.');
  }
  let count = 0;
  const items = (list: unknown, where: string): void => {
    if (!Array.isArray(list)) throw new FormatError(`${where}: "items" must be a list.`);
    for (const item of list) {
      if (++count > MAX_BUNDLE_ITEMS) throw new FormatError('The bundle has too many items.');
      if (!isObject(item)) throw new FormatError(`${where}: every item must be an object.`);
      const type = item['type'] === 'folder' ? 'folder' : 'request';
      try {
        parseFormatFile(item, type);
      } catch (err) {
        throw new FormatError(`${where} › ${String(item['name'] ?? '?')}: ${(err as Error).message}`);
      }
      if (type === 'folder') items(item['items'], `${where} › ${String(item['name'])}`);
    }
  };
  const collection = value['collection'];
  parseFormatFile(collection, 'collection');
  items(
    (collection as Record<string, unknown>)['items'],
    String((collection as Record<string, unknown>)['name']),
  );
  return value as unknown as BundleFile;
}
