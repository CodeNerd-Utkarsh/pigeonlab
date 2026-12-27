// Server logs (FR-SRV-4): readable lines about what happened, never header values, bodies,
// query strings, tokens or secrets.
import type { FastifyInstance, FastifyServerOptions } from 'fastify';

const LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
type Level = (typeof LEVELS)[number];

const LABEL: Record<number, string> = {
  10: 'TRACE',
  20: 'DEBUG',
  30: 'INFO ',
  40: 'WARN ',
  50: 'ERROR',
  60: 'FATAL',
};
const COLOR: Record<number, string> = {
  20: '\x1b[90m',
  30: '\x1b[36m',
  40: '\x1b[33m',
  50: '\x1b[31m',
  60: '\x1b[31m',
};

/** A URL without credentials, query string or fragment: safe to log. */
export function safeUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.host}${parsed.pathname}${parsed.search ? '?…' : ''}`;
  } catch {
    const [head = ''] = url.split(/[?#]/);
    return head.replace(/\/\/[^/@]*@/, '//') + (url.includes('?') ? '?…' : '');
  }
}

/** One readable line from a pino JSON record: `14:02:11 INFO  message`. */
export function formatLine(line: string, color: boolean): string {
  let record: { level?: number; time?: number; msg?: string; err?: { message?: string; stack?: string } };
  try {
    record = JSON.parse(line) as typeof record;
  } catch {
    return line;
  }
  const level = record.level ?? 30;
  const time = new Date(record.time ?? Date.now()).toTimeString().slice(0, 8);
  const label = LABEL[level] ?? 'INFO ';
  const text = record.msg ?? '';
  const error = record.err?.stack && level >= 50 ? `\n${record.err.stack}` : '';
  const painted = color ? `${COLOR[level] ?? ''}${label}\x1b[0m` : label;
  return `${time} ${painted} ${text}${error}\n`;
}

/** Fastify logger options: level from PIGEONLAB_LOG_LEVEL, readable lines unless PIGEONLAB_LOG_FORMAT=json. */
export function loggerOptions(
  env: NodeJS.ProcessEnv = process.env,
): NonNullable<FastifyServerOptions['logger']> {
  const wanted = env['PIGEONLAB_LOG_LEVEL']?.toLowerCase();
  // Test runs stay quiet unless a level is asked for.
  const fallback: Level = env['VITEST'] ? 'silent' : 'info';
  const level: Level = LEVELS.includes(wanted as Level) ? (wanted as Level) : fallback;
  if (env['PIGEONLAB_LOG_FORMAT'] === 'json') return { level };
  const color = Boolean(process.stdout.isTTY) && !env['NO_COLOR'];
  return { level, stream: { write: (line: string) => process.stdout.write(formatLine(line, color)) } };
}

/** Polled every few seconds by the UI: logged only at debug level. */
const QUIET = /^\/api\/(session|health|workspaces\/[^/]+\/fingerprint)$/;

/** One line per API call: method, path (no query string), status and time. */
export function registerRequestLog(app: FastifyInstance): void {
  app.addHook('onResponse', async (request, reply) => {
    const path = request.url.split('?')[0] ?? '';
    if (!path.startsWith('/api/')) return; // the UI's static files
    const ms = Math.round(reply.elapsedTime);
    const line = `${request.method} ${path}${request.url.includes('?') ? '?…' : ''} → ${reply.statusCode} (${ms} ms)`;
    if (QUIET.test(path) && reply.statusCode < 400) app.log.debug(line);
    else if (reply.statusCode >= 500) app.log.error(line);
    else if (reply.statusCode >= 400) app.log.warn(line);
    else app.log.info(line);
  });
}
