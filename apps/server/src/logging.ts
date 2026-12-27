// Server logging (FR-SRV-4): structured pino logs, with redaction enforced by the logger itself.
//
// Call sites log ids, methods, paths, status codes and timings: never header values, bodies, query
// strings or secrets. The logger still redacts the usual places secrets hide, so a mistake at a
// call site (say, logging a whole request) cannot leak them. Safety you have to remember is not safety.
import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { LogController, type FastifyReply, type FastifyRequest, type FastifyServerOptions } from 'fastify';

const LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
type Level = (typeof LEVELS)[number];

export const CENSOR = '[redacted]';

/** Keys whose values are secret or carry user content wherever they appear. */
const SECRET_KEYS = [
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'x-pigeonlab-token',
  'password',
  'token',
  'secret',
  'secrets',
  'apiKey',
  'apikey',
  'privateKey',
  'caCertificates',
  'headers',
  'body',
  'bodyBase64',
  'dataBase64',
  'variables',
];

/** pino `redact` paths: each secret key at the top level and up to three levels down. */
export const REDACT_PATHS = SECRET_KEYS.flatMap((key) => {
  const part = /^[A-Za-z_$][\w$]*$/.test(key) ? `.${key}` : `["${key}"]`;
  const top = part.startsWith('.') ? part.slice(1) : part;
  return [top, `*${part}`, `*.*${part}`, `*.*.*${part}`];
});

/** A URL without credentials, query string or fragment: safe to log. */
export function safeUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.host}${parsed.pathname}${parsed.search ? '?…' : ''}`;
  } catch {
    const [head = ''] = url.split(/[?#]/);
    return head.replace(/\/\/[^/@]*@/, '//') + (/[?#]/.test(url) ? '?…' : '');
  }
}

/** A request path without its query string, which may carry keys or search terms. */
const pathOf = (url: string) => {
  const [path = ''] = url.split('?');
  return url.includes('?') ? `${path}?…` : path;
};

/**
 * Only what identifies a call: its method and path. Anything else logged under `req` or `res`
 * (headers, bodies, a whole raw request) is dropped, whoever passed it in.
 */
const serializers = {
  req: (request: unknown) => {
    const r = (request ?? {}) as { method?: unknown; url?: unknown };
    return {
      ...(typeof r.method === 'string' ? { method: r.method } : {}),
      ...(typeof r.url === 'string' ? { path: pathOf(r.url) } : {}),
    };
  },
  res: (reply: unknown) => {
    const code = (reply as { statusCode?: unknown } | undefined)?.statusCode;
    return typeof code === 'number' ? { statusCode: code } : {};
  },
};

/** Polled every few seconds by the UI: logged at `debug` so the log stays readable. */
const POLLING = /^\/api\/(session|health|workspaces\/[^/]+\/fingerprint)$/;

/**
 * One `request completed` line per API call, with the method, path, status and response time.
 * The UI's static files and polling are logged at `debug`; 4xx at `warn`, 5xx and errors at `error`.
 */
export class RequestLog extends LogController {
  override incomingRequest(request: FastifyRequest): void {
    request.log.debug({ req: request }, 'incoming request');
  }

  override requestCompleted(
    error: Error | null | undefined,
    request: FastifyRequest,
    reply: FastifyReply,
  ): void {
    const fields = { req: request, res: reply, responseTime: Math.round(reply.elapsedTime) };
    const path = request.url.split('?')[0] ?? '';
    if (error) reply.log.error({ ...fields, err: error }, 'request errored');
    else if (reply.statusCode >= 500) reply.log.error(fields, 'request completed');
    else if (reply.statusCode >= 400) reply.log.warn(fields, 'request completed');
    else if (!path.startsWith('/api/') || POLLING.test(path)) reply.log.debug(fields, 'request completed');
    else reply.log.info(fields, 'request completed');
  }
}

const REQUEST_ID = /^[A-Za-z0-9._:-]{1,64}$/;

/** A request id: the caller's `X-Request-Id` when it is a sane token, else a new UUID. */
export function requestId(raw: IncomingMessage): string {
  const given = raw.headers['x-request-id'];
  return typeof given === 'string' && REQUEST_ID.test(given) ? given : randomUUID();
}

type LoggerOptions = Exclude<NonNullable<FastifyServerOptions['logger']>, boolean>;

/**
 * Logger options. Level from `PIGEONLAB_LOG_LEVEL` (default `info`; tests are silent). Format from
 * `PIGEONLAB_LOG_FORMAT`: `json` (one JSON object per line, for tools) or `pretty` (for people). By
 * default, pretty on a terminal and JSON otherwise or when `NODE_ENV=production`.
 */
export function loggerOptions(
  env: NodeJS.ProcessEnv = process.env,
  stream?: { write: (line: string) => void },
): LoggerOptions {
  const wanted = env['PIGEONLAB_LOG_LEVEL']?.toLowerCase();
  const fallback: Level = env['VITEST'] ? 'silent' : 'info';
  const level: Level = LEVELS.includes(wanted as Level) ? (wanted as Level) : fallback;
  const base: LoggerOptions = {
    level,
    redact: { paths: REDACT_PATHS, censor: CENSOR },
    serializers,
    base: { service: 'pigeonlab-server' },
  };
  if (stream) return { ...base, stream };
  const format = env['PIGEONLAB_LOG_FORMAT'];
  const pretty =
    format === 'pretty' ||
    (format !== 'json' && Boolean(process.stdout.isTTY) && env['NODE_ENV'] !== 'production');
  if (!pretty) return base;
  return {
    ...base,
    transport: {
      target: 'pino-pretty',
      options: {
        translateTime: 'SYS:HH:MM:ss',
        ignore: 'pid,hostname,service',
        singleLine: true,
        colorize: !env['NO_COLOR'],
      },
    },
  };
}
