import http from 'node:http';
import https from 'node:https';
import { performance } from 'node:perf_hooks';
import { EngineError } from './errors.js';
import { prepareRequest, type RequestSpec } from './request.js';

export interface SendOptions {
  /** Default `User-Agent`, used when the request sets none. */
  userAgent: string;
}

export interface EngineResponse {
  /** The URL that was requested, with params applied. */
  url: string;
  method: string;
  status: number;
  statusText: string;
  httpVersion: string;
  /** Response headers in the order received; a name may repeat (for example `set-cookie`). */
  headers: Array<[name: string, value: string]>;
  /** The body bytes exactly as received. */
  body: Uint8Array;
  size: {
    /** Bytes of the status line and headers. */
    headers: number;
    /** Bytes of the body as received. */
    body: number;
  };
  timings: {
    /** Milliseconds from starting the request to the last body byte. Phases come in #10. */
    total: number;
  };
}

function pairs(raw: string[]): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (let i = 0; i + 1 < raw.length; i += 2) out.push([raw[i] as string, raw[i + 1] as string]);
  return out;
}

function headerBytes(res: http.IncomingMessage): number {
  const statusLine = `HTTP/${res.httpVersion} ${res.statusCode ?? 0} ${res.statusMessage ?? ''}\r\n`;
  let size = Buffer.byteLength(statusLine) + 2; // + the blank line that ends the headers
  for (const [name, value] of pairs(res.rawHeaders)) size += Buffer.byteLength(`${name}: ${value}\r\n`);
  return size;
}

/**
 * Sends one HTTP(S) request and reads the whole response.
 * Rejects with `EngineError`: input errors before anything is sent, `REQUEST_FAILED` for network failures.
 * Non-2xx statuses are responses, not errors.
 */
export async function sendRequest(spec: RequestSpec, options: SendOptions): Promise<EngineResponse> {
  const prepared = prepareRequest(spec, options.userAgent);
  const { url, method } = prepared;
  const transport = url.protocol === 'https:' ? https : http;
  const auth =
    url.username || url.password
      ? `${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`
      : undefined;

  return await new Promise((resolve, reject) => {
    const started = performance.now();
    const fail = (err: NodeJS.ErrnoException) =>
      reject(
        new EngineError('REQUEST_FAILED', err.message, {
          cause: err,
          ...(err.code ? { systemCode: err.code } : {}),
        }),
      );

    const req = transport.request(
      {
        method,
        protocol: url.protocol,
        // URL keeps IPv6 hosts in brackets; Node wants them bare.
        hostname: url.hostname.replace(/^\[(.*)\]$/, '$1'),
        port: url.port || undefined,
        path: `${url.pathname}${url.search}`,
        headers: prepared.headers,
        ...(auth ? { auth } : {}),
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('error', fail);
        res.on('end', () => {
          const body = Buffer.concat(chunks);
          resolve({
            url: url.href,
            method,
            status: res.statusCode ?? 0,
            statusText: res.statusMessage ?? '',
            httpVersion: res.httpVersion,
            headers: pairs(res.rawHeaders),
            body,
            size: { headers: headerBytes(res), body: body.byteLength },
            timings: { total: performance.now() - started },
          });
        });
      },
    );
    req.on('error', fail);
    req.end(prepared.body);
  });
}
