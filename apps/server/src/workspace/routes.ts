import { mkdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { createSampleWorkspace } from './sample.js';
import { WorkspaceError } from './paths.js';
import { Workspace, writeAtomic } from './store.js';

const MAX_RECENT = 10;
const FILE_LIMIT = 20 * 1024 * 1024;

interface Recent {
  path: string;
  name: string;
  openedAt: string;
}

/** `recent-workspaces.json` in the user data folder (spec §6). */
class RecentList {
  private readonly file: string;
  constructor(private readonly dir: string) {
    this.file = join(dir, 'recent-workspaces.json');
  }

  async list(): Promise<Recent[]> {
    try {
      const parsed = JSON.parse(await readFile(this.file, 'utf8')) as unknown;
      return Array.isArray(parsed) ? (parsed as Recent[]).filter((r) => typeof r?.path === 'string') : [];
    } catch {
      return [];
    }
  }

  private async save(list: Recent[]) {
    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    await writeAtomic(this.file, `${JSON.stringify(list, null, 2)}\n`, 0o600);
  }

  async touch(workspace: Workspace) {
    const list = (await this.list()).filter((r) => r.path !== workspace.root);
    list.unshift({ path: workspace.root, name: workspace.name, openedAt: new Date().toISOString() });
    await this.save(list.slice(0, MAX_RECENT));
  }

  async forget(path: string) {
    await this.save((await this.list()).filter((r) => r.path !== path));
  }
}

function sendError(reply: FastifyReply, err: unknown) {
  if (err instanceof WorkspaceError) {
    return reply.code(err.status).send({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details === undefined ? {} : { details: err.details }),
      },
    });
  }
  throw err;
}

/** Workspace routes (FR-COL-1, FR-COL-4, FR-COL-5, FR-SRV-3). All of them need the session token. */
export function registerWorkspaces(app: FastifyInstance, options: { dataDir: string }): void {
  const open = new Map<string, Workspace>();
  const recent = new RecentList(options.dataDir);

  const get = (id: string) => {
    const workspace = open.get(id);
    if (!workspace) throw new WorkspaceError('NOT_OPEN', 'That workspace is not open. Open it again.');
    return workspace;
  };

  app.get('/api/workspaces', async () => ({
    open: [...open.values()].map((w) => w.info()),
    recent: await recent.list(),
    suggestedPath: join(homedir(), 'PigeonLab'),
  }));

  app.post<{ Body: { path?: unknown; create?: unknown; name?: unknown } }>(
    '/api/workspaces/open',
    async (request, reply) => {
      try {
        const body = request.body ?? {};
        const workspace = await Workspace.open(String(body.path ?? ''), {
          create: body.create === true,
          ...(typeof body.name === 'string' ? { name: body.name } : {}),
        });
        open.set(workspace.id, workspace);
        await recent.touch(workspace).catch(() => app.log.warn('Could not save the recent workspaces list.'));
        return { workspace: workspace.info() };
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );

  // The sample workspace (spec §10). Its requests call this server's echo endpoint, on this port.
  app.post<{ Body: { path?: unknown } }>('/api/workspaces/sample', async (request, reply) => {
    try {
      const path =
        typeof request.body?.path === 'string' && request.body.path
          ? request.body.path
          : join(homedir(), 'PigeonLab');
      const workspace = await createSampleWorkspace(path, request.socket.localPort ?? 5199);
      open.set(workspace.id, workspace);
      await recent.touch(workspace).catch(() => app.log.warn('Could not save the recent workspaces list.'));
      request.log.info({ workspace: workspace.info().name }, 'sample workspace created');
      return { workspace: workspace.info() };
    } catch (err) {
      return sendError(reply, err);
    }
  });

  app.post<{ Params: { id: string } }>('/api/workspaces/:id/close', async (request) => {
    open.delete(request.params.id);
    return { ok: true };
  });

  app.delete<{ Body: { path?: unknown } }>('/api/workspaces/recent', async (request) => {
    if (typeof request.body?.path === 'string') await recent.forget(request.body.path);
    return { ok: true };
  });

  app.get<{ Params: { id: string } }>('/api/workspaces/:id/tree', async (request, reply) => {
    try {
      const workspace = get(request.params.id);
      const fingerprint = await workspace.fingerprint();
      const [collections, environments] = [await workspace.tree(), await workspace.environments()];
      return { workspace: workspace.info(), fingerprint, collections, environments };
    } catch (err) {
      return sendError(reply, err);
    }
  });

  app.get<{ Params: { id: string } }>('/api/workspaces/:id/fingerprint', async (request, reply) => {
    try {
      return { fingerprint: await get(request.params.id).fingerprint() };
    } catch (err) {
      return sendError(reply, err);
    }
  });

  app.get<{ Params: { id: string }; Querystring: { path?: string } }>(
    '/api/workspaces/:id/file',
    async (request, reply) => {
      try {
        return await get(request.params.id).read(request.query.path ?? '');
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );

  app.put<{ Params: { id: string }; Body: { path?: unknown; data?: unknown; baseRevision?: unknown } }>(
    '/api/workspaces/:id/file',
    { bodyLimit: FILE_LIMIT },
    async (request, reply) => {
      try {
        const workspace = get(request.params.id);
        const { path, data, baseRevision } = request.body ?? {};
        const base = baseRevision === null || typeof baseRevision === 'string' ? baseRevision : undefined;
        const result = await workspace.write(String(path ?? ''), data, base);
        return { ...result, fingerprint: await workspace.fingerprint() };
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );

  app.post<{
    Params: { id: string };
    Body: { type?: unknown; parent?: unknown; name?: unknown; data?: unknown };
  }>('/api/workspaces/:id/entries', { bodyLimit: FILE_LIMIT }, async (request, reply) => {
    try {
      const workspace = get(request.params.id);
      const { type, parent, name, data } = request.body ?? {};
      if (type !== 'collection' && type !== 'folder' && type !== 'request' && type !== 'environment') {
        throw new WorkspaceError('BAD_FORMAT', 'type must be collection, folder, request or environment.');
      }
      const created = await workspace.create(
        type,
        typeof parent === 'string' ? parent : '',
        String(name ?? ''),
        typeof data === 'object' && data !== null ? data : undefined,
      );
      return { ...created, fingerprint: await workspace.fingerprint() };
    } catch (err) {
      return sendError(reply, err);
    }
  });

  // Rename, duplicate and move return the new path, so open tabs can follow the file (FR-COL-2).
  const entryAction =
    (
      action: (
        workspace: Workspace,
        body: Record<string, unknown>,
      ) => Promise<{ path: string; revision?: string }>,
    ) =>
    async (request: { params: { id: string }; body: unknown }, reply: FastifyReply) => {
      try {
        const workspace = get(request.params.id);
        const body = (
          typeof request.body === 'object' && request.body !== null ? request.body : {}
        ) as Record<string, unknown>;
        const result = await action(workspace, body);
        return { ...result, fingerprint: await workspace.fingerprint() };
      } catch (err) {
        return sendError(reply, err);
      }
    };
  app.post<{ Params: { id: string } }>(
    '/api/workspaces/:id/rename',
    entryAction((w, b) => w.rename(String(b['path'] ?? ''), String(b['name'] ?? ''))),
  );
  app.post<{ Params: { id: string } }>(
    '/api/workspaces/:id/duplicate',
    entryAction((w, b) => w.duplicate(String(b['path'] ?? ''))),
  );
  app.post<{ Params: { id: string } }>(
    '/api/workspaces/:id/move',
    entryAction((w, b) => w.move(String(b['path'] ?? ''), String(b['parent'] ?? ''))),
  );

  // Collection bundles (FR-IMP-3). Bundles can be large: allow up to 50 MB.
  app.get<{ Params: { id: string }; Querystring: { path?: string } }>(
    '/api/workspaces/:id/bundle',
    async (request, reply) => {
      try {
        return await get(request.params.id).exportBundle(request.query.path ?? '');
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );
  app.post<{ Params: { id: string }; Body: { bundle?: unknown } }>(
    '/api/workspaces/:id/bundle',
    { bodyLimit: 50 * 1024 * 1024 },
    async (request, reply) => {
      try {
        const workspace = get(request.params.id);
        const result = await workspace.importBundle(request.body?.bundle);
        return { ...result, fingerprint: await workspace.fingerprint() };
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );

  app.get<{ Params: { id: string }; Querystring: { path?: string; environment?: string } }>(
    '/api/workspaces/:id/variables',
    async (request, reply) => {
      try {
        const { path, environment } = request.query;
        return { levels: await get(request.params.id).variables(path ?? '', environment || undefined) };
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );

  app.get<{ Params: { id: string }; Querystring: { path?: string } }>(
    '/api/workspaces/:id/inherited',
    async (request, reply) => {
      try {
        return await get(request.params.id).inherited(request.query.path ?? '');
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );

  app.delete<{ Params: { id: string }; Body: { path?: unknown } }>(
    '/api/workspaces/:id/entries',
    async (request, reply) => {
      try {
        const workspace = get(request.params.id);
        await workspace.remove(String(request.body?.path ?? ''));
        return { ok: true, fingerprint: await workspace.fingerprint() };
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );
}
