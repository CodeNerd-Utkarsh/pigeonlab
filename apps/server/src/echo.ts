// A built-in echo endpoint, so the sample workspace works offline (spec §10). It answers any method
// at /echo and /echo/*, describing the request it received. It sits outside /api, so the engine can
// call it without the session token; the Host and Origin checks still apply.
import type { FastifyInstance, FastifyRequest } from 'fastify';

const ECHO_BODY_LIMIT = 10 * 1024 * 1024;

function describeBody(request: FastifyRequest): unknown {
  const raw = request.body;
  if (!Buffer.isBuffer(raw) || raw.length === 0) return null;
  const type = String(request.headers['content-type'] ?? '').toLowerCase();
  const text = raw.toString('utf8');
  if (type.includes('json')) {
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return text;
    }
  }
  if (type.includes('application/x-www-form-urlencoded'))
    return Object.fromEntries(new URLSearchParams(text));
  if (type.startsWith('text/') || type.includes('xml')) return text;
  return { bytes: raw.length, contentType: type || null };
}

export async function registerEcho(app: FastifyInstance): Promise<void> {
  await app.register(async (scope) => {
    // Accept any body as bytes, only here.
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser('*', { parseAs: 'buffer', bodyLimit: ECHO_BODY_LIMIT }, (_req, body, done) =>
      done(null, body),
    );
    const handler = async (request: FastifyRequest) => {
      const url = new URL(request.url, 'http://echo.local');
      return {
        echo: true,
        method: request.method,
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        headers: request.headers,
        body: describeBody(request),
        receivedAt: new Date().toISOString(),
      };
    };
    scope.all('/echo', handler);
    scope.all('/echo/*', handler);
  });
}
