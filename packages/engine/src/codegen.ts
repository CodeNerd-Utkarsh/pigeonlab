// Export a request as code (FR-IMP-2). Pure and browser-safe: no Node imports.
import type { Auth } from './auth.js';
import type { RawLanguage } from './body.js';
import type { KeyValue } from './request.js';
import type { RequestSettings } from './settings.js';

/** The request to export: the editor's wire shape fits. File contents are never included. */
export interface CodeRequest {
  method: string;
  url: string;
  params?: KeyValue[];
  headers?: KeyValue[];
  body?:
    | { type: 'none' }
    | { type: 'raw'; language: RawLanguage; text: string }
    | { type: 'urlencoded'; fields: KeyValue[] }
    | {
        type: 'multipart';
        fields: (
          | { kind: 'text'; name: string; value: string; enabled?: boolean }
          | { kind: 'file'; name: string; fileName: string; enabled?: boolean }
        )[];
      }
    | { type: 'binary'; fileName?: string; contentType?: string };
  auth?: Auth;
  settings?: RequestSettings;
}

export type CodeTarget = 'curl-bash' | 'curl-cmd' | 'fetch' | 'python';

export const CODE_TARGETS: Readonly<Record<CodeTarget, string>> = {
  'curl-bash': 'cURL (bash, zsh)',
  'curl-cmd': 'cURL (Windows cmd)',
  fetch: 'JavaScript fetch',
  python: 'Python requests',
};

const CONTENT_TYPES: Record<RawLanguage, string> = {
  json: 'application/json',
  text: 'text/plain',
  xml: 'application/xml',
  html: 'text/html',
};

const active = <T extends { name: string; enabled?: boolean }>(rows: T[] | undefined): T[] =>
  (rows ?? []).filter((r) => r.enabled !== false && r.name.trim() !== '');

function base64(text: string): string {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** The request with params and auth folded into the URL and headers, as it would be sent. */
interface Plain {
  method: string;
  url: string;
  headers: KeyValue[];
  basic?: { username: string; password: string };
  body: NonNullable<CodeRequest['body']>;
  followRedirects: boolean;
  verifyTls: boolean;
  timeoutMs: number;
}

function plain(request: CodeRequest): Plain {
  let url = request.url.trim();
  const query = active(request.params).map(
    (p) => `${encodeURIComponent(p.name)}=${encodeURIComponent(p.value)}`,
  );
  const auth = request.auth;
  if (auth?.type === 'apikey' && auth.in === 'query' && auth.name.trim()) {
    query.push(`${encodeURIComponent(auth.name.trim())}=${encodeURIComponent(auth.value)}`);
  }
  if (query.length) url += (url.includes('?') ? '&' : '?') + query.join('&');
  if (url && !/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = `http://${url}`;

  const headers = active(request.headers).map(({ name, value }) => ({ name, value }));
  const has = (name: string) => headers.some((h) => h.name.toLowerCase() === name.toLowerCase());
  const setHeader = (name: string, value: string) => {
    const i = headers.findIndex((h) => h.name.toLowerCase() === name.toLowerCase());
    if (i >= 0) headers.splice(i, 1);
    headers.push({ name, value });
  };
  let basic: Plain['basic'];
  if (auth?.type === 'basic') basic = { username: auth.username, password: auth.password };
  if (auth?.type === 'bearer') setHeader('Authorization', `Bearer ${auth.token.trim()}`);
  if (auth?.type === 'apikey' && auth.in === 'header' && auth.name.trim())
    setHeader(auth.name.trim(), auth.value);

  const body = request.body ?? { type: 'none' };
  if (body.type === 'raw' && body.text !== '' && !has('content-type')) {
    headers.push({ name: 'Content-Type', value: CONTENT_TYPES[body.language] });
  }
  if (body.type === 'binary' && body.contentType && !has('content-type')) {
    headers.push({ name: 'Content-Type', value: body.contentType });
  }
  return {
    method: request.method.trim().toUpperCase() || 'GET',
    url,
    headers,
    ...(basic ? { basic } : {}),
    body,
    followRedirects: request.settings?.followRedirects ?? true,
    verifyTls: request.settings?.verifyTls ?? true,
    timeoutMs: request.settings?.timeoutMs ?? 0,
  };
}

const bashQuote = (s: string) => (/^[A-Za-z0-9_\-./:=@%+,]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);

/** Quotes for cmd.exe the way browsers' "Copy as cURL (cmd)" does. */
const cmdQuote = (s: string) =>
  `^"${s
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/[^a-zA-Z0-9\s_\-:=+~'/.,?;()*`\\]/g, '^$&')
    .replace(/%(?=[a-zA-Z0-9_])/g, '%^')
    .replace(/\r?\n/g, '^\n\n')}^"`;

function curl(request: CodeRequest, shell: 'bash' | 'cmd'): string {
  const p = plain(request);
  const q = shell === 'bash' ? bashQuote : cmdQuote;
  const args: string[][] = [];
  const hasBody = p.body.type !== 'none' && !(p.body.type === 'raw' && p.body.text === '');
  if (p.method === 'HEAD') args.push(['-I']);
  else if (p.method !== 'GET' || hasBody) args.push(['-X', p.method]);
  args.push([q(p.url)]);
  for (const h of p.headers) args.push(['-H', q(`${h.name}: ${h.value}`)]);
  if (p.basic) args.push(['-u', q(`${p.basic.username}:${p.basic.password}`)]);
  const body = p.body;
  if (body.type === 'raw' && body.text !== '') args.push(['--data-raw', q(body.text)]);
  if (body.type === 'urlencoded') {
    for (const f of active(body.fields)) args.push(['--data-urlencode', q(`${f.name}=${f.value}`)]);
  }
  if (body.type === 'multipart') {
    for (const f of active(body.fields)) {
      args.push(['-F', q(f.kind === 'file' ? `${f.name}=@${f.fileName}` : `${f.name}=${f.value}`)]);
    }
  }
  if (body.type === 'binary') args.push(['--data-binary', q(`@${body.fileName || 'body.bin'}`)]);
  if (p.followRedirects) args.push(['-L']);
  if (!p.verifyTls) args.push(['-k']);
  if (p.timeoutMs > 0) args.push(['--max-time', String(p.timeoutMs / 1000)]);
  const lines = args.map((a) => a.join(' '));
  const join = shell === 'bash' ? ' \\\n  ' : ' ^\n  ';
  return `curl ${lines.join(join)}`;
}

const js = (s: string) => JSON.stringify(s);

function fetchCode(request: CodeRequest): string {
  const p = plain(request);
  const headers = [...p.headers];
  if (p.basic)
    headers.push({
      name: 'Authorization',
      value: `Basic ${base64(`${p.basic.username}:${p.basic.password}`)}`,
    });
  const before: string[] = [];
  const options: string[] = [`  method: ${js(p.method)},`];
  if (headers.length) {
    options.push(
      `  headers: {\n${headers.map((h) => `    ${js(h.name)}: ${js(h.value)},`).join('\n')}\n  },`,
    );
  }
  const body = p.body;
  if (body.type === 'raw' && body.text !== '') {
    let parsed: unknown;
    let isJson = false;
    if (body.language === 'json') {
      try {
        parsed = JSON.parse(body.text);
        isJson = true;
      } catch {
        // Not valid JSON: send it as typed.
      }
    }
    options.push(
      isJson
        ? `  body: JSON.stringify(${JSON.stringify(parsed, null, 2).replace(/\n/g, '\n  ')}),`
        : `  body: ${js(body.text)},`,
    );
  }
  if (body.type === 'urlencoded') {
    const fields = active(body.fields);
    options.push(
      `  body: new URLSearchParams([\n${fields.map((f) => `    [${js(f.name)}, ${js(f.value)}],`).join('\n')}\n  ]),`,
    );
  }
  if (body.type === 'multipart') {
    before.push('const form = new FormData();');
    for (const f of active(body.fields)) {
      before.push(
        f.kind === 'file'
          ? `form.append(${js(f.name)}, fileInput.files[0]); // ${f.fileName}`
          : `form.append(${js(f.name)}, ${js(f.value)});`,
      );
    }
    options.push('  body: form,');
  }
  if (body.type === 'binary') options.push(`  body: file, // ${body.fileName || 'the file to send'}`);
  if (!p.followRedirects) options.push('  redirect: "manual",');
  if (p.timeoutMs > 0) options.push(`  signal: AbortSignal.timeout(${p.timeoutMs}),`);
  if (!p.verifyTls)
    before.push('// TLS checks cannot be turned off from fetch; in Node, use a trusted certificate instead.');
  return [
    ...before,
    ...(before.length ? [''] : []),
    `const response = await fetch(${js(p.url)}, {\n${options.join('\n')}\n});`,
    '',
    'console.log(response.status);',
    'console.log(await response.text());',
  ].join('\n');
}

/** A JSON value as a Python literal. */
function py(value: unknown, indent = ''): string {
  if (value === null) return 'None';
  if (value === true) return 'True';
  if (value === false) return 'False';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return JSON.stringify(value);
  const inner = `${indent}    `;
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    return `[\n${value.map((v) => `${inner}${py(v, inner)},`).join('\n')}\n${indent}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) return '{}';
  return `{\n${entries.map(([k, v]) => `${inner}${JSON.stringify(k)}: ${py(v, inner)},`).join('\n')}\n${indent}}`;
}

const PY_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);

function python(request: CodeRequest): string {
  const p = plain(request);
  const args: string[] = [];
  const call = PY_METHODS.has(p.method)
    ? `requests.${p.method.toLowerCase()}(`
    : `requests.request(\n    ${js(p.method)},`;
  args.push(`    ${js(p.url)},`);
  if (p.headers.length) {
    args.push(
      `    headers={\n${p.headers.map((h) => `        ${js(h.name)}: ${js(h.value)},`).join('\n')}\n    },`,
    );
  }
  const body = p.body;
  const opens: string[] = [];
  if (body.type === 'raw' && body.text !== '') {
    let done = false;
    if (body.language === 'json') {
      try {
        args.push(`    json=${py(JSON.parse(body.text), '    ')},`);
        done = true;
      } catch {
        // Not valid JSON: send it as typed.
      }
    }
    if (!done) args.push(`    data=${js(body.text)},`);
  }
  if (body.type === 'urlencoded') {
    args.push(
      `    data=[\n${active(body.fields)
        .map((f) => `        (${js(f.name)}, ${js(f.value)}),`)
        .join('\n')}\n    ],`,
    );
  }
  if (body.type === 'multipart') {
    const fields = active(body.fields);
    const files = fields.filter((f) => f.kind === 'file');
    const texts = fields.filter((f) => f.kind === 'text');
    if (texts.length)
      args.push(
        `    data={\n${texts.map((f) => `        ${js(f.name)}: ${js(f.kind === 'text' ? f.value : '')},`).join('\n')}\n    },`,
      );
    if (files.length) {
      for (const f of files)
        if (f.kind === 'file') opens.push(`${js(f.name)}: open(${js(f.fileName)}, "rb")`);
      args.push(`    files={\n${opens.map((o) => `        ${o},`).join('\n')}\n    },`);
    }
  }
  if (body.type === 'binary') args.push(`    data=open(${js(body.fileName || 'body.bin')}, "rb"),`);
  if (p.basic) args.push(`    auth=(${js(p.basic.username)}, ${js(p.basic.password)}),`);
  if (p.method === 'HEAD' ? p.followRedirects : !p.followRedirects)
    args.push(`    allow_redirects=${p.followRedirects ? 'True' : 'False'},`);
  if (!p.verifyTls) args.push('    verify=False,');
  if (p.timeoutMs > 0) args.push(`    timeout=${p.timeoutMs / 1000},`);
  return [
    'import requests',
    '',
    `response = ${call}`,
    ...args,
    ')',
    '',
    'print(response.status_code)',
    'print(response.text)',
  ].join('\n');
}

/** The request as code in the chosen language (FR-IMP-2). */
export function generateCode(request: CodeRequest, target: CodeTarget): string {
  switch (target) {
    case 'curl-bash':
      return curl(request, 'bash');
    case 'curl-cmd':
      return curl(request, 'cmd');
    case 'fetch':
      return fetchCode(request);
    case 'python':
      return python(request);
  }
}
