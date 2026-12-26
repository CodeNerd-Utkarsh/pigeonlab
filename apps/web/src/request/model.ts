import type {
  Auth,
  RawLanguage,
  RequestSettings,
  WireBody,
  WireMultipartField,
  WireRequest,
} from '../api/types.js';

/** One editable row of a key-value table. */
export interface Row {
  id: string;
  name: string;
  value: string;
  enabled: boolean;
}

export interface FileValue {
  fileName: string;
  contentType: string;
  size: number;
  dataBase64: string;
}

export interface MultipartRow extends Row {
  kind: 'text' | 'file';
  file?: FileValue;
}

export type BodyMode = 'none' | 'raw' | 'urlencoded' | 'multipart' | 'binary';
export type AuthMode = Auth['type'];

/**
 * A request as edited in the UI. Every body and auth type keeps its own values, so switching the type back and
 * forth never loses what was typed.
 */
export interface RequestDraft {
  id: string;
  name: string;
  method: string;
  url: string;
  /** Params that are switched off. Enabled params live in the URL itself (FR-REQ-2). */
  disabledParams: Row[];
  headers: Row[];
  body: {
    mode: BodyMode;
    raw: { language: RawLanguage; text: string };
    urlencoded: Row[];
    multipart: MultipartRow[];
    binary?: FileValue;
  };
  auth: {
    mode: AuthMode;
    basic: { username: string; password: string };
    bearer: { token: string };
    apikey: { name: string; value: string; in: 'header' | 'query' };
  };
  settings: {
    timeoutMs: number;
    followRedirects: boolean;
    maxRedirects: number;
    verifyTls: boolean;
    proxy: 'env' | 'none' | 'url';
    proxyUrl: string;
    caCertificates: string;
  };
  /** True once edited since it was opened (FR-REQ-8). */
  dirty: boolean;
}

export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const;

let counter = 0;
export const newId = () => `${Date.now().toString(36)}-${(counter++).toString(36)}`;

export const emptyRow = (): Row => ({ id: newId(), name: '', value: '', enabled: true });
export const emptyMultipartRow = (): MultipartRow => ({ ...emptyRow(), kind: 'text' });

export function newDraft(): RequestDraft {
  return {
    id: newId(),
    name: 'Untitled request',
    method: 'GET',
    url: '',
    disabledParams: [],
    headers: [],
    body: { mode: 'none', raw: { language: 'json', text: '' }, urlencoded: [], multipart: [] },
    auth: {
      mode: 'none',
      basic: { username: '', password: '' },
      bearer: { token: '' },
      apikey: { name: 'X-API-Key', value: '', in: 'header' },
    },
    settings: {
      timeoutMs: 0,
      followRedirects: true,
      maxRedirects: 10,
      verifyTls: true,
      proxy: 'env',
      proxyUrl: '',
      caCertificates: '',
    },
    dirty: false,
  };
}

/** A short name for a tab: the method and the URL's path. */
export function tabTitle(draft: RequestDraft): string {
  if (draft.name !== 'Untitled request') return draft.name;
  const url = draft.url.trim();
  if (!url) return 'Untitled request';
  return url.replace(/^[a-z]+:\/\//i, '').replace(/[?#].*$/, '') || url;
}

const used = (row: Row) => row.name.trim() !== '';
const pair = ({ name, value, enabled }: Row) => ({ name, value, enabled });

function wireBody(body: RequestDraft['body']): WireBody | undefined {
  switch (body.mode) {
    case 'none':
      return undefined;
    case 'raw':
      return { type: 'raw', language: body.raw.language, text: body.raw.text };
    case 'urlencoded':
      return { type: 'urlencoded', fields: body.urlencoded.filter(used).map(pair) };
    case 'multipart':
      return {
        type: 'multipart',
        fields: body.multipart.filter(used).flatMap((row): WireMultipartField[] => {
          if (row.kind === 'text')
            return [{ kind: 'text' as const, name: row.name, value: row.value, enabled: row.enabled }];
          if (!row.file) return [];
          return [
            {
              kind: 'file' as const,
              name: row.name,
              fileName: row.file.fileName,
              dataBase64: row.file.dataBase64,
              ...(row.file.contentType ? { contentType: row.file.contentType } : {}),
              enabled: row.enabled,
            },
          ];
        }),
      };
    case 'binary':
      return body.binary
        ? {
            type: 'binary',
            dataBase64: body.binary.dataBase64,
            ...(body.binary.contentType ? { contentType: body.binary.contentType } : {}),
          }
        : undefined;
  }
}

function wireAuth(auth: RequestDraft['auth']): Auth {
  switch (auth.mode) {
    case 'basic':
      return { type: 'basic', ...auth.basic };
    case 'bearer':
      return { type: 'bearer', ...auth.bearer };
    case 'apikey':
      return { type: 'apikey', ...auth.apikey };
    default:
      return { type: 'none' };
  }
}

/** What the UI sends to the server. Enabled params are already part of the URL. */
export function toWire(draft: RequestDraft): WireRequest {
  const s = draft.settings;
  const settings: RequestSettings = {
    timeoutMs: s.timeoutMs,
    followRedirects: s.followRedirects,
    maxRedirects: s.maxRedirects,
    verifyTls: s.verifyTls,
    proxy: s.proxy === 'url' ? { mode: 'url', url: s.proxyUrl } : { mode: s.proxy },
    ...(s.caCertificates.trim() ? { caCertificates: s.caCertificates } : {}),
  };
  const body = wireBody(draft.body);
  return {
    method: draft.method,
    url: draft.url,
    headers: draft.headers.filter(used).map(pair),
    ...(body ? { body } : {}),
    auth: wireAuth(draft.auth),
    settings,
  };
}

/** Reads a file into base64 for sending (FR-REQ-4). */
export async function readFile(file: File): Promise<FileValue> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { fileName: file.name, contentType: file.type, size: file.size, dataBase64: btoa(binary) };
}

const rowsFrom = (pairs: { name: string; value: string; enabled?: boolean }[] | undefined): Row[] =>
  (pairs ?? []).map((p) => ({ id: newId(), name: p.name, value: p.value, enabled: p.enabled !== false }));

/** A new draft from a request kept in history, ready to re-run (FR-HIS-2). File contents are not kept. */
export function fromWire(wire: WireRequest): RequestDraft {
  const draft = newDraft();
  draft.method = wire.method.toUpperCase();
  draft.url = wire.url;
  draft.headers = rowsFrom(wire.headers);
  const body = wire.body;
  if (body?.type === 'raw')
    draft.body = { ...draft.body, mode: 'raw', raw: { language: body.language, text: body.text } };
  if (body?.type === 'urlencoded')
    draft.body = { ...draft.body, mode: 'urlencoded', urlencoded: rowsFrom(body.fields) };
  if (body?.type === 'multipart') {
    draft.body = {
      ...draft.body,
      mode: 'multipart',
      multipart: body.fields.map((f) => ({
        id: newId(),
        name: f.name,
        value: f.kind === 'text' ? f.value : '',
        enabled: f.enabled !== false,
        kind: f.kind,
      })),
    };
  }
  if (body?.type === 'binary') draft.body = { ...draft.body, mode: 'binary' };
  const auth = wire.auth;
  if (auth?.type === 'basic')
    draft.auth = {
      ...draft.auth,
      mode: 'basic',
      basic: { username: auth.username, password: auth.password },
    };
  if (auth?.type === 'bearer') draft.auth = { ...draft.auth, mode: 'bearer', bearer: { token: auth.token } };
  if (auth?.type === 'apikey')
    draft.auth = {
      ...draft.auth,
      mode: 'apikey',
      apikey: { name: auth.name, value: auth.value, in: auth.in },
    };
  const s = wire.settings;
  if (s) {
    draft.settings = {
      ...draft.settings,
      ...(s.timeoutMs !== undefined ? { timeoutMs: s.timeoutMs } : {}),
      ...(s.followRedirects !== undefined ? { followRedirects: s.followRedirects } : {}),
      ...(s.maxRedirects !== undefined ? { maxRedirects: s.maxRedirects } : {}),
      ...(s.verifyTls !== undefined ? { verifyTls: s.verifyTls } : {}),
      ...(s.proxy ? { proxy: s.proxy.mode, proxyUrl: s.proxy.mode === 'url' ? s.proxy.url : '' } : {}),
      ...(s.caCertificates ? { caCertificates: s.caCertificates } : {}),
    };
  }
  return draft;
}
