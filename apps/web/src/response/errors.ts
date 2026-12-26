import type { WireError } from '../api/types.js';

export interface FriendlyError {
  title: string;
  /** What happened, in plain language. */
  explanation: string;
  /** What to try next. */
  hints: string[];
}

const TLS_SETTINGS =
  'If you trust this server, add its CA certificate, or turn off certificate checks, in the Settings tab.';

const BY_SYSTEM_CODE: Record<string, FriendlyError> = {
  ENOTFOUND: {
    title: 'Server not found',
    explanation: 'The host name could not be resolved: DNS has no address for it.',
    hints: [
      'Check the spelling of the host in the URL.',
      'Check that you are online, or on the VPN the host needs.',
    ],
  },
  EAI_AGAIN: {
    title: 'DNS lookup failed',
    explanation: 'The DNS server did not answer in time, so the host name could not be resolved.',
    hints: ['Check your internet connection and try again.'],
  },
  ECONNREFUSED: {
    title: 'Connection refused',
    explanation: 'The host was reached, but nothing is listening on that port.',
    hints: ['Check that the server is running.', 'Check the port in the URL, and http versus https.'],
  },
  ECONNRESET: {
    title: 'Connection reset',
    explanation: 'The server, or something between you and it, closed the connection unexpectedly.',
    hints: [
      'Try again; the server may have restarted.',
      'Check http versus https: sending plain HTTP to an HTTPS port often ends like this.',
    ],
  },
  EPIPE: {
    title: 'Connection closed while sending',
    explanation: 'The server closed the connection before the whole request was sent.',
    hints: ['The server may refuse bodies this large, or this method.'],
  },
  ETIMEDOUT: {
    title: 'Connection timed out',
    explanation: 'The host did not answer the connection attempt.',
    hints: ['A firewall may be dropping the traffic, or the host may be down.'],
  },
  EHOSTUNREACH: {
    title: 'Host unreachable',
    explanation: 'There is no network route to this host.',
    hints: ['Check your network connection or VPN.'],
  },
  ENETUNREACH: {
    title: 'Network unreachable',
    explanation: 'Your computer has no route to that network.',
    hints: ['Check that you are online. An IPv6 address may need IPv6 connectivity.'],
  },
  CERT_HAS_EXPIRED: {
    title: 'Certificate expired',
    explanation: "The server's TLS certificate has expired, so the connection was stopped.",
    hints: ['Check your computer’s clock.', TLS_SETTINGS],
  },
  CERT_NOT_YET_VALID: {
    title: 'Certificate not yet valid',
    explanation: "The server's TLS certificate starts in the future.",
    hints: ['Check your computer’s clock.'],
  },
  ERR_TLS_CERT_ALTNAME_INVALID: {
    title: 'Certificate is for a different host',
    explanation: "The server's TLS certificate does not cover this host name.",
    hints: ['Use the host name the certificate was issued for.', TLS_SETTINGS],
  },
  DEPTH_ZERO_SELF_SIGNED_CERT: {
    title: 'Self-signed certificate',
    explanation: 'The server uses a certificate it signed itself, which nothing vouches for.',
    hints: [TLS_SETTINGS],
  },
  SELF_SIGNED_CERT_IN_CHAIN: {
    title: 'Untrusted certificate authority',
    explanation: "The server's certificate chain ends in a CA that this computer does not trust.",
    hints: [
      'Networks that inspect HTTPS (corporate proxies, antivirus) re-sign certificates with their own CA.',
      TLS_SETTINGS,
    ],
  },
  UNABLE_TO_GET_ISSUER_CERT_LOCALLY: {
    title: 'Untrusted certificate authority',
    explanation: "The CA that signed the server's certificate is not in the trusted list.",
    hints: [
      'Networks that inspect HTTPS (corporate proxies, antivirus) re-sign certificates with their own CA.',
      TLS_SETTINGS,
    ],
  },
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: {
    title: 'Untrusted certificate',
    explanation: "The server's certificate could not be traced to a trusted CA.",
    hints: [
      'It may be signed by a private or corporate CA, or the server may not send its intermediate certificates.',
      TLS_SETTINGS,
    ],
  },
  EPROTO: {
    title: 'TLS handshake failed',
    explanation: 'The client and server could not agree on a secure connection.',
    hints: ['Check http versus https and the port: this is often HTTPS sent to a plain-HTTP port.'],
  },
  PROXY_AUTH_REQUIRED: {
    title: 'Proxy needs a login',
    explanation: 'The proxy answered 407: it wants credentials.',
    hints: ['Put them in the proxy URL in Settings: http://user:password@proxy:port.'],
  },
  PROXY_TUNNEL_FAILED: {
    title: 'Proxy refused the connection',
    explanation: 'The proxy would not open a tunnel to the host.',
    hints: ['The proxy may block this host. Try Settings → Proxy → No proxy if you can reach it directly.'],
  },
};

const BY_CODE: Record<string, FriendlyError> = {
  INVALID_URL: {
    title: 'Invalid URL',
    explanation: 'The URL could not be understood.',
    hints: ['Check for spaces or stray characters, for example https://api.example.com/items.'],
  },
  UNSUPPORTED_PROTOCOL: {
    title: 'Unsupported protocol',
    explanation: 'Only http:// and https:// URLs can be sent.',
    hints: [],
  },
  INVALID_METHOD: {
    title: 'Invalid method',
    explanation: 'The method name is not a valid HTTP token.',
    hints: [],
  },
  INVALID_HEADER: {
    title: 'Invalid header',
    explanation: 'A header name or value has characters HTTP does not allow.',
    hints: ['Header names cannot contain spaces or colons, and values cannot contain line breaks.'],
  },
  INVALID_AUTH: {
    title: 'Invalid auth settings',
    explanation: 'The Auth tab has a value that cannot be sent.',
    hints: [],
  },
  INVALID_SETTINGS: {
    title: 'Invalid settings',
    explanation: 'A value in the Settings tab is out of range.',
    hints: [],
  },
  INVALID_CA: {
    title: 'Invalid CA certificate',
    explanation: 'The CA certificates in Settings are not valid PEM.',
    hints: ['Paste one or more blocks from -----BEGIN CERTIFICATE----- to -----END CERTIFICATE-----.'],
  },
  INVALID_PROXY: {
    title: 'Invalid proxy URL',
    explanation: 'The proxy URL in Settings could not be used.',
    hints: ['Use the form http://host:port. Only HTTP proxies are supported.'],
  },
  TOO_MANY_REDIRECTS: {
    title: 'Too many redirects',
    explanation: 'The server kept redirecting past the limit.',
    hints: [
      'The server may be in a redirect loop. Raise the limit, or turn off following redirects, in Settings.',
    ],
  },
  TIMEOUT: {
    title: 'Request timed out',
    explanation: 'No complete response arrived within the timeout set for this request.',
    hints: ['Raise or remove the timeout in Settings.'],
  },
  SERVER_ERROR: {
    title: 'Local server error',
    explanation: 'The PigeonLab server could not handle the request.',
    hints: ['Check the terminal running PigeonLab for details.'],
  },
  CANCELLED: { title: 'Request cancelled', explanation: 'You cancelled the request.', hints: [] },
  REQUEST_FAILED: {
    title: 'Request failed',
    explanation: 'The request could not be completed.',
    hints: [],
  },
  SERVER_UNREACHABLE: {
    title: 'Local server unreachable',
    explanation: 'The PigeonLab server did not answer, so nothing was sent.',
    hints: ['Check that PigeonLab is still running in your terminal, then try again.'],
  },
};

/** A plain-language explanation of a failed request (FR-UI-4). */
export function explainError(error: WireError): FriendlyError {
  const known = error.systemCode ? BY_SYSTEM_CODE[error.systemCode] : undefined;
  if (known) return known;
  if (error.systemCode?.startsWith('HPE_')) {
    return {
      title: 'Invalid HTTP response',
      explanation: 'The server answered with something that is not valid HTTP.',
      hints: ['Check http versus https and the port: this may not be an HTTP server.'],
    };
  }
  if (error.systemCode && /CERT|SSL|TLS/i.test(error.systemCode)) {
    return {
      title: 'Certificate problem',
      explanation: 'The server’s TLS certificate was not accepted.',
      hints: [TLS_SETTINGS],
    };
  }
  return BY_CODE[error.code] ?? { title: 'Request failed', explanation: error.message, hints: [] };
}
