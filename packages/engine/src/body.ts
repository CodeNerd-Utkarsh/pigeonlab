import { randomBytes } from 'node:crypto';
import type { KeyValue } from './request.js';

/** Languages for a raw body (FR-REQ-4). Each one sets a default `Content-Type`. */
export const RAW_CONTENT_TYPES = {
  json: 'application/json',
  text: 'text/plain',
  xml: 'application/xml',
  html: 'text/html',
} as const;

export type RawLanguage = keyof typeof RAW_CONTENT_TYPES;

/** One part of a multipart form: a text field or a file. Disabled parts and parts with no name are skipped. */
export type MultipartField =
  | { kind: 'text'; name: string; value: string; enabled?: boolean }
  | {
      kind: 'file';
      name: string;
      fileName: string;
      data: Uint8Array;
      /** Defaults to application/octet-stream. */
      contentType?: string;
      enabled?: boolean;
    };

export type RequestBody =
  | { type: 'none' }
  | { type: 'raw'; language: RawLanguage; text: string }
  | { type: 'urlencoded'; fields: KeyValue[] }
  | { type: 'multipart'; fields: MultipartField[] }
  | { type: 'binary'; data: Uint8Array; contentType?: string };

export interface EncodedBody {
  bytes: Uint8Array;
  /** The `Content-Type` this body needs. */
  contentType: string;
  /**
   * True when `contentType` must be sent even if the user set their own `Content-Type`: a multipart body is
   * unreadable without its boundary.
   */
  required: boolean;
}

// The WHATWG HTML spec's multipart escaping for names and file names.
function escapeQuoted(value: string): string {
  return value.replace(/"/g, '%22').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}

function encodeMultipart(fields: MultipartField[], boundary: string): Uint8Array {
  const chunks: Buffer[] = [];
  for (const field of fields) {
    if (field.enabled === false || field.name.trim() === '') continue;
    let head = `--${boundary}\r\nContent-Disposition: form-data; name="${escapeQuoted(field.name)}"`;
    if (field.kind === 'file') {
      head += `; filename="${escapeQuoted(field.fileName)}"\r\n`;
      head += `Content-Type: ${field.contentType?.trim() || 'application/octet-stream'}`;
    }
    chunks.push(Buffer.from(`${head}\r\n\r\n`, 'utf8'));
    chunks.push(field.kind === 'file' ? Buffer.from(field.data) : Buffer.from(field.value, 'utf8'));
    chunks.push(Buffer.from('\r\n', 'utf8'));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return Buffer.concat(chunks);
}

/** A boundary that won't appear in the data by chance. */
export function newBoundary(): string {
  return `----PigeonLabBoundary${randomBytes(12).toString('hex')}`;
}

/** Encodes a body to bytes. Returns `undefined` for no body. */
export function encodeBody(
  body: RequestBody | undefined,
  boundary: string = newBoundary(),
): EncodedBody | undefined {
  switch (body?.type) {
    case undefined:
    case 'none':
      return undefined;
    case 'raw':
      return {
        bytes: Buffer.from(body.text, 'utf8'),
        contentType: RAW_CONTENT_TYPES[body.language],
        required: false,
      };
    case 'urlencoded': {
      const form = new URLSearchParams();
      for (const row of body.fields) {
        if (row.enabled !== false && row.name.trim() !== '') form.append(row.name, row.value);
      }
      return {
        bytes: Buffer.from(form.toString(), 'utf8'),
        contentType: 'application/x-www-form-urlencoded',
        required: false,
      };
    }
    case 'multipart':
      return {
        bytes: encodeMultipart(body.fields, boundary),
        contentType: `multipart/form-data; boundary=${boundary}`,
        required: true,
      };
    case 'binary':
      return {
        bytes: Buffer.from(body.data),
        contentType: body.contentType?.trim() || 'application/octet-stream',
        required: false,
      };
  }
}
