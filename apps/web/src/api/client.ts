import type { BundleFile } from '@pigeonlab/engine/workspace';
import type { VariableLevel } from '@pigeonlab/engine/variables';
import type { Inherited } from '@pigeonlab/engine/workspace';
import type { WireError, WireRequest, WireResponse } from './types.js';

const TOKEN_HEADER = 'X-PigeonLab-Token';
let tokenPromise: Promise<string> | undefined;

/** The session token from the local server, fetched once (FR-SRV-2). */
function token(): Promise<string> {
  tokenPromise ??= fetch('/api/session', { cache: 'no-store' })
    .then((res) =>
      res.ok ? (res.json() as Promise<{ token: string }>) : Promise.reject(new Error(res.statusText)),
    )
    .then((body) => body.token)
    .catch((err: unknown) => {
      tokenPromise = undefined; // try again next time
      throw err;
    });
  return tokenPromise;
}

export type SendResult = { ok: true; response: WireResponse } | { ok: false; error: WireError };

/** Sends a request through the local server. Aborting `signal` cancels it on the server too. */
export async function sendViaServer(request: WireRequest, signal: AbortSignal): Promise<SendResult> {
  const attempt = async (retry: boolean): Promise<SendResult> => {
    const res = await fetch('/api/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', [TOKEN_HEADER]: await token() },
      body: JSON.stringify(request),
      signal,
    });
    // The server restarted and has a new token: fetch it and try once more.
    if (res.status === 401 && retry) {
      tokenPromise = undefined;
      return attempt(false);
    }
    const body = (await res.json()) as { response?: WireResponse; error?: WireError };
    if (body.response) return { ok: true, response: body.response };
    return {
      ok: false,
      error: body.error ?? { code: 'SERVER_ERROR', message: `The server answered ${res.status}.` },
    };
  };
  try {
    return await attempt(true);
  } catch (err) {
    if (signal.aborted)
      return { ok: false, error: { code: 'CANCELLED', message: 'The request was cancelled.' } };
    const message = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      error: { code: 'SERVER_UNREACHABLE', message: `Could not reach the local server: ${message}` },
    };
  }
}

export interface HistoryEntry {
  id: string;
  sentAt: string;
  method: string;
  url: string;
  status?: number;
  statusText?: string;
  error?: { code: string; message: string };
  durationMs?: number;
  size?: number;
  request: WireRequest;
}

export interface HistoryList {
  limit: number;
  entries: HistoryEntry[];
}

/** Calls a JSON API route with the session token, retrying once if the server restarted. */
async function api<T>(method: string, path: string, body?: unknown, retry = true): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: {
      [TOKEN_HEADER]: await token(),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (res.status === 401 && retry) {
    tokenPromise = undefined;
    return api<T>(method, path, body, false);
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as {
      error?: { code?: string; message?: string; details?: unknown };
    };
    throw new ApiError(
      body.error?.code ?? 'SERVER_ERROR',
      body.error?.message ?? `The server answered ${res.status}.`,
      body.error?.details,
    );
  }
  return (await res.json()) as T;
}

/** A failed API call, with the server's error code (such as CONFLICT) and details. */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface WorkspaceInfo {
  id: string;
  name: string;
  path: string;
}

export interface TreeNode {
  type: 'collection' | 'folder' | 'request';
  path: string;
  name: string;
  method?: string;
  error?: string;
  children?: TreeNode[];
}

export interface EnvironmentInfo {
  path: string;
  name: string;
  error?: string;
}

export interface RecentWorkspace {
  path: string;
  name: string;
  openedAt: string;
}

const ws = (id: string) => `/api/workspaces/${encodeURIComponent(id)}`;

/** The workspace API (apps/server/src/workspace/routes.ts). */
export const workspaces = {
  list: () =>
    api<{ open: WorkspaceInfo[]; recent: RecentWorkspace[]; suggestedPath: string }>(
      'GET',
      '/api/workspaces',
    ),
  /** Create the sample workspace (spec §10) at `path` and open it. */
  sample: (path: string) => api<{ workspace: WorkspaceInfo }>('POST', '/api/workspaces/sample', { path }),
  open: (path: string, create = false) =>
    api<{ workspace: WorkspaceInfo }>('POST', '/api/workspaces/open', { path, create }),
  close: (id: string) => api<unknown>('POST', `${ws(id)}/close`, {}),
  forget: (path: string) => api<unknown>('DELETE', '/api/workspaces/recent', { path }),
  tree: (id: string) =>
    api<{
      workspace: WorkspaceInfo;
      fingerprint: string;
      collections: TreeNode[];
      environments: EnvironmentInfo[];
    }>('GET', `${ws(id)}/tree`),
  variables: (id: string, path: string, environment?: string) =>
    api<{ levels: VariableLevel[] }>(
      'GET',
      `${ws(id)}/variables?path=${encodeURIComponent(path)}${environment ? `&environment=${encodeURIComponent(environment)}` : ''}`,
    ),
  fingerprint: (id: string) => api<{ fingerprint: string }>('GET', `${ws(id)}/fingerprint`),
  read: <T>(id: string, path: string) =>
    api<{ path: string; revision: string; data: T }>(
      'GET',
      `${ws(id)}/file?path=${encodeURIComponent(path)}`,
    ),
  write: (id: string, path: string, data: unknown, baseRevision?: string | null) =>
    api<{ revision: string; fingerprint: string }>('PUT', `${ws(id)}/file`, {
      path,
      data,
      ...(baseRevision === undefined ? {} : { baseRevision }),
    }),
  create: (
    id: string,
    type: TreeNode['type'] | 'environment',
    parent: string,
    name: string,
    data?: unknown,
  ) =>
    api<{ path: string; revision: string; fingerprint: string }>('POST', `${ws(id)}/entries`, {
      type,
      parent,
      name,
      data,
    }),
  remove: (id: string, path: string) => api<{ fingerprint: string }>('DELETE', `${ws(id)}/entries`, { path }),
  rename: (id: string, path: string, name: string) =>
    api<{ path: string; revision?: string; fingerprint: string }>('POST', `${ws(id)}/rename`, { path, name }),
  duplicate: (id: string, path: string) =>
    api<{ path: string; fingerprint: string }>('POST', `${ws(id)}/duplicate`, { path }),
  move: (id: string, path: string, parent: string) =>
    api<{ path: string; fingerprint: string }>('POST', `${ws(id)}/move`, { path, parent }),
  exportBundle: (id: string, path: string) =>
    api<BundleFile>('GET', `${ws(id)}/bundle?path=${encodeURIComponent(path)}`),
  importBundle: (id: string, bundle: unknown) =>
    api<{ path: string; requests: number; fingerprint: string }>('POST', `${ws(id)}/bundle`, { bundle }),
  inherited: (id: string, path: string) =>
    api<Inherited>('GET', `${ws(id)}/inherited?path=${encodeURIComponent(path)}`),
};

export const history = {
  list: () => api<HistoryList>('GET', '/api/history'),
  remove: (id: string) => api<unknown>('DELETE', `/api/history/${encodeURIComponent(id)}`),
  clear: () => api<unknown>('DELETE', '/api/history'),
  setLimit: (limit: number) => api<unknown>('PUT', '/api/history/settings', { limit }),
};
