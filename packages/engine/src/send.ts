import http from 'node:http';
import { performance } from 'node:perf_hooks';
import { openConnection, proxyAuthorization, type Marks, type TlsInfo } from './connect.js';
import { EngineError } from './errors.js';
import { isRedirect, redirectRequest, redirectTarget } from './redirect.js';
import { prepareRequest, type PreparedRequest, type RequestSpec } from './request.js';
import { proxyFor, resolveSettings, type ResolvedSettings } from './settings.js';

export interface SendOptions {
  /** Default `User-Agent`, used when the request sets none. */
  userAgent: string;
  /** Aborting it cancels the request (FR-REQ-7). */
  signal?: AbortSignal;
  /** Where to read `HTTP(S)_PROXY` and `NO_PROXY`. Defaults to `process.env`. */
  env?: Record<string, string | undefined>;
}

export type ResponseHeaders = Array<[name: string, value: string]>;

/** Timing phases in milliseconds (FR-RES-2). A phase that did not happen is 0. */
export interface Timings {
  /** Time spent on earlier redirect hops. */
  redirect: number;
  dns: number;
  /** TCP connect. */
  connect: number;
  /** TLS handshake. */
  tls: number;
  /** From the connection being ready (request sent) to the first response byte. */
  ttfb: number;
  /** From the first to the last response byte. */
  download: number;
  /** The whole request, redirects included. */
  total: number;
}

/** One redirect that was followed (FR-RES-6). */
export interface RedirectHop {
  method: string;
  url: string;
  status: number;
  statusText: string;
  headers: ResponseHeaders;
  /** Milliseconds this hop took. */
  time: number;
}

export interface EngineResponse {
  /** The final URL, after any redirects. Never contains credentials. */
  url: string;
  method: string;
  status: number;
  statusText: string;
  httpVersion: string;
  /** Response headers in the order received; a name may repeat (for example `set-cookie`). */
  headers: ResponseHeaders;
  /** The body bytes exactly as received. */
  body: Uint8Array;
  size: {
    /** Bytes of the status line and headers. */
    headers: number;
    /** Bytes of the body as received. */
    body: number;
  };
  timings: Timings;
  /** Redirects followed before this response, in order. Empty if none. */
  redirects: RedirectHop[];
  /** Set for https responses. */
  tls?: TlsInfo;
  /** The proxy used, without credentials, if any. */
  proxy?: string;
}

interface Exchange {
  res: http.IncomingMessage;
  body: Buffer;
  marks: Marks;
  tls: TlsInfo | undefined;
}

function pairs(raw: string[]): ResponseHeaders {
  const out: ResponseHeaders = [];
  for (let i = 0; i + 1 < raw.length; i += 2) out.push([raw[i] as string, raw[i + 1] as string]);
  return out;
}

function headerBytes(res: http.IncomingMessage): number {
  const statusLine = `HTTP/${res.httpVersion} ${res.statusCode ?? 0} ${res.statusMessage ?? ''}\r\n`;
  let size = Buffer.byteLength(statusLine) + 2; // + the blank line that ends the headers
  for (const [name, value] of pairs(res.rawHeaders)) size += Buffer.byteLength(`${name}: ${value}\r\n`);
  return size;
}

function networkError(err: NodeJS.ErrnoException): EngineError {
  if (err instanceof EngineError) return err;
  return new EngineError('REQUEST_FAILED', err.message, {
    cause: err,
    ...(err.code ? { systemCode: err.code } : {}),
  });
}

/** Sends one request over a fresh connection and reads the whole response. */
function exchange(
  request: PreparedRequest,
  settings: ResolvedSettings,
  proxy: URL | undefined,
  signal: AbortSignal,
): Promise<Exchange> {
  return new Promise((resolve, reject) => {
    const marks: Marks = { start: performance.now() };
    let tls: TlsInfo | undefined;
    const { url } = request;
    const headers = { ...request.headers };
    const viaHttpProxy = proxy !== undefined && url.protocol === 'http:';
    if (viaHttpProxy) {
      const auth = proxyAuthorization(proxy);
      if (auth) headers['Proxy-Authorization'] = [auth];
    }

    const req = http.request(
      {
        method: request.method,
        hostname: url.hostname.replace(/^\[(.*)\]$/, '$1'),
        port: url.port || undefined,
        defaultPort: url.protocol === 'https:' ? 443 : 80,
        // Through an HTTP proxy the request line carries the absolute URL (RFC 9112 §3.2.2).
        path: viaHttpProxy ? `${url.origin}${url.pathname}${url.search}` : `${url.pathname}${url.search}`,
        headers,
        createConnection: (_options, done) =>
          openConnection(
            {
              url,
              proxy,
              verifyTls: settings.verifyTls,
              ca: settings.ca,
              marks,
              onTls: (info) => (tls = info),
            },
            done,
          ),
      },
      (res) => {
        marks.response = performance.now();
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('error', (err) => reject(signal.aborted ? (signal.reason as EngineError) : networkError(err)));
        res.on('end', () => {
          marks.end = performance.now();
          resolve({ res, body: Buffer.concat(chunks), marks, tls });
        });
      },
    );
    const onAbort = () => req.destroy(signal.reason as Error);
    signal.addEventListener('abort', onAbort, { once: true });
    req.on('close', () => signal.removeEventListener('abort', onAbort));
    req.on('error', (err) => reject(signal.aborted ? (signal.reason as EngineError) : networkError(err)));
    req.end(request.body);
  });
}

function phases(marks: Marks, redirect: number, total: number): Timings {
  const { start, lookup, connect, secure, response = start, end = response } = marks;
  const since = (later: number | undefined, earlier: number) => (later === undefined ? 0 : later - earlier);
  const ready = secure ?? connect ?? lookup ?? start;
  return {
    redirect,
    dns: since(lookup, start),
    connect: since(connect, lookup ?? start),
    tls: secure !== undefined && connect !== undefined ? secure - connect : 0,
    ttfb: response - ready,
    download: end - response,
    total,
  };
}

/**
 * Sends a request, following redirects as the settings say, and reads the whole response.
 * Rejects with `EngineError`: input errors before anything is sent, `TIMEOUT`, `CANCELLED`,
 * `TOO_MANY_REDIRECTS`, and `REQUEST_FAILED` for network and TLS failures. Non-2xx statuses are responses.
 */
export async function sendRequest(spec: RequestSpec, options: SendOptions): Promise<EngineResponse> {
  const settings = resolveSettings(spec.settings);
  let request = prepareRequest(spec, options.userAgent);
  const env = options.env ?? process.env;

  const controller = new AbortController();
  const cancel = () => controller.abort(new EngineError('CANCELLED', 'The request was cancelled.'));
  if (options.signal?.aborted) cancel();
  options.signal?.addEventListener('abort', cancel, { once: true });
  const timer =
    settings.timeoutMs > 0
      ? setTimeout(
          () =>
            controller.abort(
              new EngineError('TIMEOUT', `No complete response within ${settings.timeoutMs} ms.`),
            ),
          settings.timeoutMs,
        )
      : undefined;

  const started = performance.now();
  const redirects: RedirectHop[] = [];
  try {
    for (;;) {
      if (controller.signal.aborted) throw controller.signal.reason as EngineError;
      const proxy = proxyFor(request.url, settings.proxy, env);
      const hop = await exchange(request, settings, proxy, controller.signal);
      const status = hop.res.statusCode ?? 0;
      const headers = pairs(hop.res.rawHeaders);
      const next =
        settings.followRedirects && isRedirect(status)
          ? redirectTarget(request.url, hop.res.headers.location)
          : undefined;

      if (!next) {
        const response: EngineResponse = {
          url: request.url.href,
          method: request.method,
          status,
          statusText: hop.res.statusMessage ?? '',
          httpVersion: hop.res.httpVersion,
          headers,
          body: hop.body,
          size: { headers: headerBytes(hop.res), body: hop.body.byteLength },
          timings: phases(
            hop.marks,
            redirects.length > 0 ? hop.marks.start - started : 0,
            performance.now() - started,
          ),
          redirects,
        };
        if (hop.tls) response.tls = hop.tls;
        if (proxy) response.proxy = `${proxy.protocol}//${proxy.host}`;
        return response;
      }
      if (redirects.length >= settings.maxRedirects) {
        throw new EngineError(
          'TOO_MANY_REDIRECTS',
          `Stopped after ${settings.maxRedirects} redirects. The last one pointed to ${next.href}.`,
        );
      }
      redirects.push({
        method: request.method,
        url: request.url.href,
        status,
        statusText: hop.res.statusMessage ?? '',
        headers,
        time: (hop.marks.end ?? performance.now()) - hop.marks.start,
      });
      request = redirectRequest(request, status, next);
    }
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', cancel);
  }
}
