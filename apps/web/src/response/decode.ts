import type { WireResponse } from '../api/types.js';

/** Bodies over this size are truncated in the views; Save still writes the whole body (FR-RES-8). */
export const VIEW_LIMIT = 10 * 1024 * 1024;
/** Pretty-printing above this size would freeze the page, so larger bodies show raw. */
export const PRETTY_LIMIT = 2 * 1024 * 1024;
/** The hex view shows at most this many bytes. */
export const HEX_LIMIT = 64 * 1024;

export type BodyKind = 'json' | 'xml' | 'html' | 'image' | 'text' | 'binary';

export function headerValue(res: WireResponse, name: string): string | undefined {
  const lower = name.toLowerCase();
  return res.headers.find(([n]) => n.toLowerCase() === lower)?.[1];
}

export function bodyBytes(res: WireResponse): Uint8Array {
  const raw = atob(res.bodyBase64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** True when the bytes look like text: no NUL bytes and valid UTF-8 in the first 8 KB. */
function looksLikeText(bytes: Uint8Array): boolean {
  const sample = bytes.subarray(0, 8192);
  if (sample.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(
      sample.length < bytes.length ? sample.subarray(0, -4) : sample,
    );
    return true;
  } catch {
    return false;
  }
}

export function bodyKind(contentType: string | undefined, bytes: Uint8Array): BodyKind {
  const type = (contentType ?? '').toLowerCase().split(';')[0]?.trim() ?? '';
  if (type.startsWith('image/')) return 'image';
  if (type === 'application/json' || type.endsWith('+json')) return 'json';
  if (type.includes('html')) return 'html';
  if (type.endsWith('/xml') || type.endsWith('+xml')) return 'xml';
  if (
    type.startsWith('text/') ||
    type.includes('javascript') ||
    type === 'application/x-www-form-urlencoded'
  ) {
    return 'text';
  }
  if (bytes.length === 0) return 'text';
  if (!looksLikeText(bytes)) return 'binary';
  const start = new TextDecoder().decode(bytes.subarray(0, 64)).trimStart();
  if (start.startsWith('{') || start.startsWith('[')) return 'json';
  if (start.startsWith('<')) return /^<(!doctype html|html)/i.test(start) ? 'html' : 'xml';
  return 'text';
}

/** Decodes text with the charset from Content-Type, falling back to UTF-8. */
export function decodeText(bytes: Uint8Array, contentType: string | undefined): string {
  const charset = /charset=([^;]+)/i
    .exec(contentType ?? '')?.[1]
    ?.trim()
    .replace(/"/g, '');
  try {
    return new TextDecoder(charset || 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

export function prettyJson(text: string): string | undefined {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return undefined;
  }
}

/** Indents XML or HTML one tag per line. Good enough for reading; Raw shows the original. */
export function prettyMarkup(text: string): string {
  const tokens = text.replace(/>\s+</g, '><').split(/(?=<)|(?<=>)/);
  let depth = 0;
  const lines: string[] = [];
  for (const token of tokens) {
    if (!token.trim()) continue;
    const closing = /^<\//.test(token);
    const selfClosing =
      /\/>$/.test(token) || /^<(!|\?)/.test(token) || /^<(meta|link|br|hr|img|input)\b/i.test(token);
    const opening = /^<[^/!?]/.test(token) && !selfClosing;
    if (closing) depth = Math.max(0, depth - 1);
    lines.push(`${'  '.repeat(depth)}${token.trim()}`);
    if (opening) depth++;
  }
  // Put short text content back on the line of its tag: <a>text</a>.
  return lines.join('\n').replace(/(<[^/!?][^>]*[^/]>)\n\s*([^<\n]+)\n\s*(<\/)/g, '$1$2$3');
}

/** Offset, hex and ASCII columns, 16 bytes per line (FR-RES-3). */
export function hexDump(bytes: Uint8Array, limit = HEX_LIMIT): string {
  const lines: string[] = [];
  const end = Math.min(bytes.length, limit);
  for (let offset = 0; offset < end; offset += 16) {
    const row = bytes.subarray(offset, Math.min(offset + 16, end));
    const hex = Array.from(row, (b) => b.toString(16).padStart(2, '0'));
    const ascii = Array.from(row, (b) => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '.')).join('');
    lines.push(
      `${offset.toString(16).padStart(8, '0')}  ${hex.slice(0, 8).join(' ').padEnd(23)}  ${hex.slice(8).join(' ').padEnd(23)}  ${ascii}`,
    );
  }
  return lines.join('\n');
}

export interface Cookie {
  name: string;
  value: string;
  domain?: string;
  path?: string;
  expires?: string;
  maxAge?: string;
  secure: boolean;
  httpOnly: boolean;
  sameSite?: string;
}

/** Parses the response's `Set-Cookie` headers (FR-RES-5). */
export function parseCookies(res: WireResponse): Cookie[] {
  return res.headers
    .filter(([name]) => name.toLowerCase() === 'set-cookie')
    .map(([, header]) => {
      const [pair = '', ...attributes] = header.split(';');
      const eq = pair.indexOf('=');
      const cookie: Cookie = {
        name: (eq === -1 ? pair : pair.slice(0, eq)).trim(),
        value: eq === -1 ? '' : pair.slice(eq + 1).trim(),
        secure: false,
        httpOnly: false,
      };
      for (const attribute of attributes) {
        const [rawKey = '', ...rest] = attribute.split('=');
        const key = rawKey.trim().toLowerCase();
        const value = rest.join('=').trim();
        if (key === 'domain') cookie.domain = value;
        else if (key === 'path') cookie.path = value;
        else if (key === 'expires') cookie.expires = value;
        else if (key === 'max-age') cookie.maxAge = value;
        else if (key === 'secure') cookie.secure = true;
        else if (key === 'httponly') cookie.httpOnly = true;
        else if (key === 'samesite') cookie.sameSite = value;
      }
      return cookie;
    });
}

/** A file name for saving the body: from Content-Disposition, else the URL's last segment and the type. */
export function suggestedFileName(res: WireResponse, kind: BodyKind): string {
  const disposition = headerValue(res, 'content-disposition') ?? '';
  const fromHeader = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition)?.[1];
  if (fromHeader) return decodeURIComponent(fromHeader);
  const last = new URL(res.url).pathname.split('/').filter(Boolean).pop() ?? 'response';
  if (/\.[a-z0-9]{1,5}$/i.test(last)) return last;
  const type = headerValue(res, 'content-type')?.split(';')[0]?.split('/')[1]?.replace(/\+.*/, '');
  const ext = { json: 'json', xml: 'xml', html: 'html', text: 'txt', image: type ?? 'img', binary: 'bin' }[
    kind
  ];
  return `${last}.${ext}`;
}
