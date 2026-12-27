import { describe, expect, it } from 'vitest';
import type { WireResponse } from '../api/types.js';
import { bodyKind, hexDump, parseCookies, prettyJson, suggestedFileName } from './decode.js';

const bytes = (text: string) => new TextEncoder().encode(text);
const res = (headers: [string, string][], url = 'https://api.test/v1/users'): WireResponse =>
  ({ headers, url, status: 200, statusText: 'OK', bodyBase64: '' }) as unknown as WireResponse;

describe('response decoding (FR-RES)', () => {
  it('detects the body kind from the type, or sniffs it', () => {
    expect(bodyKind('application/problem+json; charset=utf-8', bytes('{}'))).toBe('json');
    expect(bodyKind('image/png', bytes('x'))).toBe('image');
    expect(bodyKind('text/html', bytes('<p>'))).toBe('html');
    expect(bodyKind(undefined, bytes('  [1,2]'))).toBe('json');
    expect(bodyKind(undefined, bytes('<!doctype html><p>'))).toBe('html');
    expect(bodyKind(undefined, bytes('<a/>'))).toBe('xml');
    expect(bodyKind('application/octet-stream', new Uint8Array([0, 1, 2]))).toBe('binary');
  });

  it('pretty-prints JSON and leaves invalid JSON alone', () => {
    expect(prettyJson('{"a":[1]}')).toBe('{\n  "a": [\n    1\n  ]\n}');
    expect(prettyJson('{oops')).toBeUndefined();
  });

  it('parses Set-Cookie headers with their attributes', () => {
    const [cookie] = parseCookies(
      res([['Set-Cookie', 'sid=abc=1; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=60']]),
    );
    expect(cookie).toEqual({
      name: 'sid',
      value: 'abc=1',
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
      maxAge: '60',
    });
  });

  it('suggests a file name from Content-Disposition or the URL', () => {
    expect(
      suggestedFileName(res([['Content-Disposition', 'attachment; filename="report.csv"']]), 'text'),
    ).toBe('report.csv');
    expect(suggestedFileName(res([['Content-Type', 'application/json']]), 'json')).toBe('users.json');
  });

  it('dumps bytes as hex with offsets and printable text', () => {
    expect(hexDump(bytes('Hi!'))).toMatch(/^00000000 {2}48 69 21 +Hi!$/);
  });
});
