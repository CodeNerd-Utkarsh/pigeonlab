import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, posix, win32 } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { WireRequest } from './send.js';

export const DEFAULT_LIMIT = 1000;
const MAX_LIMIT = 100_000;

/** The user data folder: `PIGEONLAB_DATA_DIR`, else `%APPDATA%\PigeonLab` or `~/.pigeonlab` (as setup.mjs). */
export function dataDir(
  env: NodeJS.ProcessEnv = process.env,
  platform = process.platform,
  home = homedir(),
): string {
  if (env['PIGEONLAB_DATA_DIR']) return env['PIGEONLAB_DATA_DIR'];
  if (platform === 'win32')
    return win32.join(env['APPDATA'] ?? win32.join(home, 'AppData', 'Roaming'), 'PigeonLab');
  return posix.join(home, '.pigeonlab');
}

export interface HistoryEntry {
  id: string;
  /** ISO date and time the request was sent. */
  sentAt: string;
  method: string;
  /** The URL as sent: params applied, no credentials. */
  url: string;
  status?: number;
  statusText?: string;
  /** Set instead of a status when the request failed. */
  error?: { code: string; message: string };
  durationMs?: number;
  size?: number;
  /** The request as built, for re-running. File contents are not kept. */
  request: WireRequest;
}

interface HistoryFile {
  limit: number;
  entries: HistoryEntry[];
}

/** Drops file bytes, which can be large, from a request kept in history. */
function withoutFiles(request: WireRequest): WireRequest {
  const body = request.body;
  if (body?.type === 'binary') return { ...request, body: { ...body, dataBase64: '' } };
  if (body?.type === 'multipart') {
    return {
      ...request,
      body: {
        ...body,
        fields: body.fields.map((field) => (field.kind === 'file' ? { ...field, dataBase64: '' } : field)),
      },
    };
  }
  return request;
}

/**
 * Request history in the user data folder (FR-HIS-1..4), newest first. Writes are serialised and atomic
 * (write a temp file, then rename), and the file is readable by the user only.
 */
export class HistoryStore {
  private readonly file: string;
  private state: HistoryFile | undefined;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly dir: string) {
    this.file = join(dir, 'history.json');
  }

  private async load(): Promise<HistoryFile> {
    if (this.state) return this.state;
    try {
      const parsed = JSON.parse(await readFile(this.file, 'utf8')) as Partial<HistoryFile>;
      this.state = {
        limit: typeof parsed.limit === 'number' ? parsed.limit : DEFAULT_LIMIT,
        entries: Array.isArray(parsed.entries) ? parsed.entries : [],
      };
    } catch {
      this.state = { limit: DEFAULT_LIMIT, entries: [] }; // missing or unreadable: start empty
    }
    return this.state;
  }

  private change<T>(update: (state: HistoryFile) => T): Promise<T> {
    const run = this.queue.then(async () => {
      const state = await this.load();
      const result = update(state);
      state.entries = state.entries.slice(0, state.limit);
      await mkdir(this.dir, { recursive: true, mode: 0o700 });
      const temp = `${this.file}.${process.pid}.tmp`;
      await writeFile(temp, JSON.stringify(state), { mode: 0o600 });
      await rename(temp, this.file);
      return result;
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  async list(): Promise<HistoryFile> {
    await this.queue;
    return this.load();
  }

  add(entry: Omit<HistoryEntry, 'id' | 'sentAt' | 'request'> & { request: WireRequest; sentAt?: string }) {
    return this.change((state) => {
      const full: HistoryEntry = {
        ...entry,
        id: randomUUID(),
        sentAt: entry.sentAt ?? new Date().toISOString(),
        request: withoutFiles(entry.request),
      };
      state.entries.unshift(full);
      return full;
    });
  }

  remove(id: string) {
    return this.change((state) => {
      state.entries = state.entries.filter((entry) => entry.id !== id);
    });
  }

  clear() {
    return this.change((state) => {
      state.entries = [];
    });
  }

  setLimit(limit: number) {
    return this.change((state) => {
      state.limit = limit;
    });
  }
}

export function registerHistory(app: FastifyInstance, store: HistoryStore): void {
  app.get('/api/history', async () => store.list());
  app.delete('/api/history', async () => {
    await store.clear();
    return { ok: true };
  });
  app.delete<{ Params: { id: string } }>('/api/history/:id', async (request) => {
    await store.remove(request.params.id);
    return { ok: true };
  });
  app.put<{ Body: { limit?: unknown } }>('/api/history/settings', async (request, reply) => {
    const limit = request.body?.limit;
    if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
      return reply
        .code(400)
        .send({ error: { code: 'BAD_REQUEST', message: `Keep 1 to ${MAX_LIMIT} entries.` } });
    }
    await store.setLimit(limit);
    return { ok: true, limit };
  });
}
