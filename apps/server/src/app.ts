import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import fastifyStatic from '@fastify/static';
import { ENGINE_VERSION } from '@pigeonlab/engine';
import Fastify, { LogController, type FastifyInstance, type FastifyServerOptions } from 'fastify';
import { originsFromEnv, registerSecurity } from './security.js';
import { HistoryStore, dataDir, registerHistory } from './history.js';
import { registerSend, withoutCredentials } from './send.js';
import { registerWorkspaces } from './workspace/routes.js';
import { loggerOptions, registerRequestLog, safeUrl } from './logging.js';

/** Built UI, relative to `apps/server/dist` (or `src` under tsx). */
const DEFAULT_WEB_ROOT = fileURLToPath(new URL('../../web/dist', import.meta.url));

export interface AppOptions {
  /** Folder holding the built UI. Pass `null` to serve the API only. */
  webRoot?: string | null;
  /** Session token; defaults to a random one. */
  token?: string;
  /** Extra allowed origins; defaults to `PIGEONLAB_ALLOWED_ORIGINS`. */
  extraOrigins?: string[];
  /** The user data folder (history lives here). Defaults to `PIGEONLAB_DATA_DIR` or the OS default. */
  dataDir?: string;
  /** Logger settings; defaults to readable lines at `PIGEONLAB_LOG_LEVEL` (info). Tests pass `false`. */
  logger?: FastifyServerOptions['logger'];
}

export async function buildApp(options: AppOptions = {}): Promise<FastifyInstance> {
  // Our own request lines replace Fastify's, which would include query strings (FR-SRV-4).
  const app = Fastify({
    logger: options.logger ?? loggerOptions(),
    logController: new LogController({ disableRequestLogging: true }),
  });
  registerRequestLog(app);

  registerSecurity(app, {
    ...(options.token ? { token: options.token } : {}),
    extraOrigins: options.extraOrigins ?? originsFromEnv(),
  });
  const userData = options.dataDir ?? dataDir();
  const history = new HistoryStore(userData);
  registerWorkspaces(app, { dataDir: userData });
  registerHistory(app, history);
  registerSend(app, {
    // Recording never delays or breaks a send.
    onSent: (record) => {
      const entry =
        'response' in record
          ? {
              method: record.response.method,
              url: record.response.url,
              status: record.response.status,
              statusText: record.response.statusText,
              durationMs: record.response.timings.total,
              size: record.response.size.body,
              request: record.request,
            }
          : {
              method: record.request.method.toUpperCase(),
              url: withoutCredentials(record.request.url),
              error: { code: record.error.code, message: record.error.message },
              request: record.request,
            };
      // One line per outgoing request: where it went and how it ended, nothing it carried (FR-SRV-4).
      if ('response' in record) {
        const r = record.response;
        app.log.info(
          `send ${r.method} ${safeUrl(r.url)} → ${r.status} ${r.statusText} (${Math.round(r.timings.total)} ms)`,
        );
      } else {
        app.log.warn(
          `send ${record.request.method.toUpperCase()} ${safeUrl(record.request.url)} failed: ${record.error.code}`,
        );
      }
      history.add(entry).catch(() => app.log.warn('Could not write the history file.'));
    },
  });

  app.log.info(`Data folder: ${userData}`);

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
