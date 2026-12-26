import net from 'node:net';
import type { Duplex } from 'node:stream';
import tls from 'node:tls';
import { performance } from 'node:perf_hooks';
import { EngineError } from './errors.js';

/** Moments in one request/response exchange, from `performance.now()`. Unset marks did not happen. */
export interface Marks {
  start: number;
  /** DNS lookup finished. Not set when the host is an IP address. */
  lookup?: number;
  /** TCP connected. */
  connect?: number;
  /** TLS handshake finished. */
  secure?: number;
  /** Status line and headers received. */
  response?: number;
  /** Last body byte received. */
  end?: number;
}

export interface TlsInfo {
  protocol: string;
  cipher: string;
  /** True when the certificate was verified. False when verification is off and it failed. */
  authorized: boolean;
  /** Why verification failed, when it is off and failed (for example SELF_SIGNED_CERT_IN_CHAIN). */
  authorizationError?: string;
  certificate?: { subject: string; issuer: string; validFrom: string; validTo: string };
}

export interface ConnectOptions {
  url: URL;
  proxy: URL | undefined;
  verifyTls: boolean;
  /** Extra trusted CAs; added to Node's built-in list. */
  ca: string[];
  marks: Marks;
  /** Filled in once a TLS handshake finishes. */
  onTls: (info: TlsInfo) => void;
}

/** Node's `createConnection` callback. On error the socket is ignored. */
type Done = (err: Error | null, socket: Duplex) => void;

const bare = (hostname: string) => hostname.replace(/^\[(.*)\]$/, '$1');
const portOf = (url: URL) => Number(url.port || (url.protocol === 'https:' ? 443 : 80));

function watchTcp(socket: net.Socket, marks: Marks): void {
  socket.once('lookup', () => (marks.lookup ??= performance.now()));
  socket.once('connect', () => (marks.connect ??= performance.now()));
}

/** `Proxy-Authorization` for a proxy URL with credentials. */
export function proxyAuthorization(proxy: URL): string | undefined {
  if (!proxy.username && !proxy.password) return undefined;
  const credentials = `${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`;
  return `Basic ${Buffer.from(credentials, 'utf8').toString('base64')}`;
}

function startTls(options: ConnectOptions, socket?: net.Socket): tls.TLSSocket {
  const host = bare(options.url.hostname);
  const secure = tls.connect({
    ...(socket ? { socket } : { host, port: portOf(options.url) }),
    // SNI must be a name, never an IP address (RFC 6066).
    ...(net.isIP(host) ? {} : { servername: host }),
    rejectUnauthorized: options.verifyTls,
    ...(options.ca.length > 0 ? { ca: [...tls.rootCertificates, ...options.ca] } : {}),
    ALPNProtocols: ['http/1.1'],
  });
  if (!socket) watchTcp(secure, options.marks);
  secure.once('secureConnect', () => {
    options.marks.secure = performance.now();
    const cert = secure.getPeerCertificate();
    const name = (part: Record<string, string | string[] | undefined> | undefined) =>
      [part?.['CN'], part?.['O']].flat().filter(Boolean).join(', ');
    options.onTls({
      protocol: secure.getProtocol() ?? '',
      cipher: secure.getCipher().name,
      authorized: secure.authorized,
      ...(secure.authorizationError ? { authorizationError: String(secure.authorizationError) } : {}),
      ...(cert && Object.keys(cert).length > 0
        ? {
            certificate: {
              subject: name(cert.subject as unknown as Record<string, string>),
              issuer: name(cert.issuer as unknown as Record<string, string>),
              validFrom: cert.valid_from,
              validTo: cert.valid_to,
            },
          }
        : {}),
    });
  });
  return secure;
}

/** Opens an HTTP CONNECT tunnel through the proxy to the target host. */
function tunnel(options: ConnectOptions, proxy: URL, done: Done): void {
  const target = `${options.url.hostname}:${portOf(options.url)}`;
  const socket = net.connect({ host: bare(proxy.hostname), port: portOf(proxy) });
  watchTcp(socket, options.marks);
  const auth = proxyAuthorization(proxy);
  socket.once('connect', () => {
    socket.write(
      `CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n${auth ? `Proxy-Authorization: ${auth}\r\n` : ''}\r\n`,
    );
  });
  let head = Buffer.alloc(0);
  const onData = (chunk: Buffer) => {
    head = Buffer.concat([head, chunk]);
    const endOfHead = head.indexOf('\r\n\r\n');
    if (endOfHead === -1) {
      if (head.length > 16_384) fail(new Error('The proxy sent an oversized reply to CONNECT.'));
      return;
    }
    socket.off('data', onData);
    socket.off('error', fail);
    const statusLine = head.subarray(0, head.indexOf('\r\n')).toString('latin1');
    const status = Number(/^HTTP\/1\.[01] (\d{3})/.exec(statusLine)?.[1]);
    if (status !== 200) {
      socket.destroy();
      done(
        new EngineError('REQUEST_FAILED', `The proxy refused the tunnel: ${statusLine || 'no reply'}.`, {
          systemCode: status === 407 ? 'PROXY_AUTH_REQUIRED' : 'PROXY_TUNNEL_FAILED',
        }),
        socket,
      );
      return;
    }
    const rest = head.subarray(endOfHead + 4);
    if (rest.length > 0) socket.unshift(rest);
    done(null, startTls(options, socket));
  };
  const fail = (err: Error) => {
    socket.destroy();
    done(err, socket);
  };
  socket.on('data', onData);
  socket.on('error', fail);
}

/**
 * Opens a fresh connection for one request, recording timing marks. Used as `createConnection` for
 * `http.request`, so no socket is shared or reused and every request measures its own phases.
 */
export function openConnection(options: ConnectOptions, done: Done): Duplex | undefined {
  const { url, proxy } = options;
  if (url.protocol === 'https:') {
    if (proxy) {
      tunnel(options, proxy, done);
      return undefined;
    }
    return startTls(options);
  }
  const target = proxy ?? url;
  const socket = net.connect({ host: bare(target.hostname), port: portOf(target) });
  watchTcp(socket, options.marks);
  return socket;
}
