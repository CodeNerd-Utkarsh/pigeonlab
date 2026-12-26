import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import fastifyStatic from '@fastify/static';
import { ENGINE_VERSION } from '@pigeonlab/engine';
import Fastify, { type FastifyInstance } from 'fastify';
import { originsFromEnv, registerSecurity } from './security.js';
import { registerSend } from './send.js';

/** Built UI, relative to `apps/server/dist` (or `src` under tsx). */
const DEFAULT_WEB_ROOT = fileURLToPath(new URL('../../web/dist', import.meta.url));

export interface AppOptions {
  /** Folder holding the built UI. Pass `null` to serve the API only. */
  webRoot?: string | null;
  /** Session token; defaults to a random one. */
  token?: string;
  /** Extra allowed origins; defaults to `PIGEONLAB_ALLOWED_ORIGINS`. */
  extraOrigins?: string[];
}

export async function buildApp(options: AppOptions = {}): Promise<FastifyInstance> {
  // Logging stays at `warn`: the server must never log request/response bodies or secrets (FR-SRV-4).
  const app = Fastify({ logger: { level: 'warn' } });

  registerSecurity(app, {
    ...(options.token ? { token: options.token } : {}),
    extraOrigins: options.extraOrigins ?? originsFromEnv(),
  });
  registerSend(app);

  app.get('/api/health', async () => ({ ok: true, name: 'PigeonLab', engine: ENGINE_VERSION }));

  const webRoot = options.webRoot === undefined ? DEFAULT_WEB_ROOT : options.webRoot;
  if (webRoot && existsSync(webRoot)) {
    await app.register(fastifyStatic, { root: webRoot });
  } else {
    app.get('/', async (_req, reply) =>
      reply
        .type('text/plain')
        .send('PigeonLab server is running, but the UI is not built yet. Run `npm run build`.\n'),
    );
  }

  return app;
}
