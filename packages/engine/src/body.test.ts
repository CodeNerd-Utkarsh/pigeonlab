import { describe, expect, it } from 'vitest';
import { encodeBody, newBoundary, type RequestBody } from './body.js';
import { prepareRequest } from './request.js';

const text = (bytes: Uint8Array) => Buffer.from(bytes).toString('utf8');

/** Parses a multipart body with Node's built-in (WHATWG) parser, the same rules browsers and servers follow. */
async function parseMultipart(bytes: Uint8Array, contentType: string) {
  return new Response(Buffer.from(bytes), { headers: { 'content-type': contentType } }).formData();
}

describe('encodeBody', () => {
  it('returns nothing for no body', () => {
    expect(encodeBody(undefined)).toBeUndefined();
    expect(encodeBody({ type: 'none' })).toBeUndefined();
  });

  it.each([
    ['json', 'application/json'],
    ['text', 'text/plain'],
    ['xml', 'application/xml'],
    ['html', 'text/html'],
  ] as const)('encodes raw %s as UTF-8 with Content-Type %s', (language, contentType) => {
    const encoded = encodeBody({ type: 'raw', language, text: 'héllo {"a":1} 🐦' });
    expect(text(encoded!.bytes)).toBe('héllo {"a":1} 🐦');
    expect(encoded!.contentType).toBe(contentType);
    expect(encoded!.required).toBe(false);
  });

  it('sends raw text unchanged, even when it is not valid JSON', () => {
    expect(text(encodeBody({ type: 'raw', language: 'json', text: '{oops' })!.bytes)).toBe('{oops');
  });

  it('encodes URL-encoded forms like a browser, skipping disabled and blank rows', () => {
    const encoded = encodeBody({
      type: 'urlencoded',
      fields: [
        { name: 'name', value: 'Ada Lovelace' },
        { name: 'tags', value: 'a&b=c' },
        { name: 'tags', value: 'ü' },
        { name: 'off', value: 'x', enabled: false },
        { name: '', value: 'blank' },
      ],
    });
    expect(text(encoded!.bytes)).toBe('name=Ada+Lovelace&tags=a%26b%3Dc&tags=%C3%BC');
    expect(encoded!.contentType).toBe('application/x-www-form-urlencoded');
  });

  it('encodes multipart text fields and files that a standard parser reads back', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 255]);
    const encoded = encodeBody({
      type: 'multipart',
      fields: [
        { kind: 'text', name: 'title', value: 'Line one\r\nLine two' },
        { kind: 'file', name: 'avatar', fileName: 'bird.png', data: png, contentType: 'image/png' },
        { kind: 'file', name: 'blob', fileName: 'data.bin', data: new Uint8Array([1, 2, 3]) },
        { kind: 'text', name: 'off', value: 'x', enabled: false },
        { kind: 'text', name: 'with "quotes"', value: 'q' },
      ],
    })!;
    expect(encoded.required).toBe(true);
    expect(encoded.contentType).toMatch(/^multipart\/form-data; boundary=----PigeonLabBoundary[0-9a-f]{24}$/);

    const form = await parseMultipart(encoded.bytes, encoded.contentType);
    expect(form.get('title')).toBe('Line one\r\nLine two');
    expect(form.has('off')).toBe(false);
    // Quotes in names are escaped as %22 on the wire (WHATWG); a standard parser restores them.
    expect(form.get('with "quotes"')).toBe('q');

    const avatar = form.get('avatar') as File;
    expect(avatar.name).toBe('bird.png');
    expect(avatar.type).toBe('image/png');
    expect([...new Uint8Array(await avatar.arrayBuffer())]).toEqual([...png]);
    expect((form.get('blob') as File).type).toBe('application/octet-stream');
  });

  it('escapes quotes and line breaks so a name cannot inject part headers', () => {
    const encoded = encodeBody(
      {
        type: 'multipart',
        fields: [
          {
            kind: 'file',
            name: 'f',
            fileName: 'evil"\r\nContent-Type: text/html\r\n\r\n.txt',
            data: new Uint8Array(),
          },
        ],
      },
      'B',
    )!;
    expect(text(encoded.bytes)).toBe(
      '--B\r\nContent-Disposition: form-data; name="f"; filename="evil%22%0D%0AContent-Type: text/html%0D%0A%0D%0A.txt"\r\n' +
        'Content-Type: application/octet-stream\r\n\r\n\r\n--B--\r\n',
    );
  });

  it('encodes an empty multipart form as just the closing boundary', () => {
    expect(text(encodeBody({ type: 'multipart', fields: [] }, 'B')!.bytes)).toBe('--B--\r\n');
  });

  it('sends binary bytes as they are, with a default or given Content-Type', () => {
    const data = new Uint8Array([0, 1, 2, 254, 255]);
    expect([...encodeBody({ type: 'binary', data })!.bytes]).toEqual([0, 1, 2, 254, 255]);
    expect(encodeBody({ type: 'binary', data })!.contentType).toBe('application/octet-stream');
    expect(encodeBody({ type: 'binary', data, contentType: 'application/pdf' })!.contentType).toBe(
      'application/pdf',
    );
  });

  it('makes a fresh boundary each time', () => {
    expect(newBoundary()).not.toBe(newBoundary());
  });
});

describe('prepareRequest with a body', () => {
  const raw: RequestBody = { type: 'raw', language: 'json', text: '{"a":1}' };

  it('sets Content-Type and the byte length (not the character length)', () => {
    const prepared = prepareRequest(
      { method: 'POST', url: 'http://h/', body: { type: 'raw', language: 'text', text: 'ü🐦' } },
      'ua',
    );
    expect(prepared.headers['Content-Type']).toEqual(['text/plain']);
    expect(prepared.headers['Content-Length']).toEqual(['6']);
  });

  it('keeps the user’s Content-Type for raw bodies', () => {
    const prepared = prepareRequest(
      {
        method: 'POST',
        url: 'http://h/',
        headers: [{ name: 'content-type', value: 'application/vnd.api+json' }],
        body: raw,
      },
      'ua',
    );
    expect(prepared.headers['content-type']).toEqual(['application/vnd.api+json']);
    expect(prepared.headers['Content-Type']).toBeUndefined();
  });

  it('replaces the user’s Content-Type for multipart, which needs the boundary', () => {
    const prepared = prepareRequest(
      {
        method: 'POST',
        url: 'http://h/',
        headers: [{ name: 'Content-Type', value: 'multipart/form-data' }],
        body: { type: 'multipart', fields: [] },
      },
      'ua',
      'B',
    );
    expect(prepared.headers['Content-Type']).toEqual(['multipart/form-data; boundary=B']);
  });

  it('replaces user Content-Length and Transfer-Encoding, with or without a body', () => {
    const headers = [
      { name: 'content-length', value: '999' },
      { name: 'Transfer-Encoding', value: 'chunked' },
    ];
    const withBody = prepareRequest({ method: 'POST', url: 'http://h/', headers, body: raw }, 'ua');
    expect(withBody.headers).toEqual({
      'User-Agent': ['ua'],
      'Content-Type': ['application/json'],
      'Content-Length': ['7'],
    });
    const without = prepareRequest({ method: 'GET', url: 'http://h/', headers }, 'ua');
    expect(without.headers).toEqual({ 'User-Agent': ['ua'] });
    expect(without.body).toBeUndefined();
  });
});
