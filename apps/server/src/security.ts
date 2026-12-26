import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

/** The header the UI sends the session token in. A custom header also forces a CORS preflight, which we refuse. */
export const TOKEN_HEADER = 'x-pigeonlab-token';

/** API routes that work without the token. `/api/session` is how the UI gets it; Origin and Host still apply. */
const OPEN_ROUTES = new Set(['/api/health', '/api/session']);

const LOOPBACK_NAMES = new Set(['127.0.0.1', 'localhost', '[::1]']);

export interface SecurityOptions {
  /** Defaults to a fresh random token. */
  token?: string;
  /** Extra origins allowed to call the API, for example the Vite dev server (`http://localhost:5173`). */
  extraOrigins?: string[];
}

export function newToken(): string {
  return randomBytes(32).toString('hex');
}

function sameToken(given: string | undefined, token: string): boolean {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Origins from `PIGEONLAB_ALLOWED_ORIGINS` (comma-separated). Only the dev script sets it. */
export function originsFromEnv(env: NodeJS.ProcessEnv = process.env): string[] {
  return (env['PIGEONLAB_ALLOWED_ORIGINS'] ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

/**
 * Protects the local server from websites open in the user's browser (FR-SRV-2):
 * - `Host` must be this server's own loopback address and port, which blocks DNS rebinding.
 * - `Origin`, when sent, must be this server (or an allowed dev origin). Browsers always send it on
 *   cross-site POSTs, and `Sec-Fetch-Site: cross-site` is refused too.
 * - Every API route except health and session needs the session token.
 */
export function registerSecurity(app: FastifyInstance, options: SecurityOptions = {}): { token: string } {
  const token = options.token ?? newToken();
  const extraOrigins = new Set(options.extraOrigins ?? []);

  const ownPort = (): number | undefined => {
    const address = app.server.address();
    return typeof address === 'object' && address ? address.port : undefined;
  };

  const deny = (reply: FastifyReply, status: number, message: string) =>
    reply
      .code(status)
      .type('application/json')
      .send({ error: { code: 'FORBIDDEN', message } });

  app.addHook('onRequest', async (request: FastifyRequest, reply: FastifyReply) => {
    const port = ownPort();
    const host = request.headers.host ?? '';
    const match = /^(\[[^\]]+\]|[^:]+)(?::(\d+))?$/.exec(host);
    const hostOk =
      match !== null &&
      LOOPBACK_NAMES.has((match[1] ?? '').toLowerCase()) &&
      // Under app.inject() there is no listening port; any port is then fine.
      (port === undefined || Number(match[2] ?? 80) === port);
    if (!hostOk) return deny(reply, 403, 'This server only answers requests addressed to itself.');

    const origin = request.headers.origin;
    if (origin !== undefined) {
      const own = origin === `http://${host}`;
      if (!own && !extraOrigins.has(origin))
        return deny(reply, 403, 'Requests from other websites are refused.');
    } else if (request.headers['sec-fetch-site'] === 'cross-site') {
      return deny(reply, 403, 'Requests from other websites are refused.');
    }

    const path = request.url.split('?')[0] ?? '';
    if (path.startsWith('/api/') && !OPEN_ROUTES.has(path)) {
      const given = request.headers[TOKEN_HEADER];
      if (!sameToken(Array.isArray(given) ? given[0] : given, token)) {
        return deny(reply, 401, 'Missing or wrong session token. Reload the page.');
      }
    }
  });

  app.get('/api/session', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    return { token };
  });

  return { token };
}
