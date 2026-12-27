// cURL import (FR-IMP-1). Pure and browser-safe: no Node imports.
import type { Auth } from './auth.js';
import type { RawLanguage } from './body.js';
import type { KeyValue } from './request.js';
import type { RequestSettings } from './settings.js';
import type { RequestFile, StoredBody, StoredMultipartField } from './workspace.js';

export class CurlError extends Error {
  override name = 'CurlError';
}

export interface CurlImport {
  request: RequestFile;
  /** Options that could not be carried over, in plain words. */
  warnings: string[];
}

/** True when text looks like a cURL command, for example pasted into the URL field. */
export function looksLikeCurl(text: string): boolean {
  return /^\s*curl(\.exe)?\s/i.test(text);
}

/**
 * Splits a command line into words the way a shell would. Handles bash quoting ('…', "…", $'…',
 * backslash escapes and line continuations) and Windows cmd quoting (^ escapes and ^ continuations,
 * as in a browser's "Copy as cURL (cmd)").
 */
export function shellWords(command: string): string[] {
  let text = command.replace(/\r\n?/g, '\n');
  const isCmd = /\^\n|\^"/.test(text);
  if (isCmd) {
    text = text.replace(/\^\n/g, ' ').replace(/\^(.)/g, '$1');
  }
  // PowerShell continuations.
  text = text.replace(/`\n/g, ' ');

  const words: string[] = [];
  let word = '';
  let inWord = false;
  let i = 0;
  const push = () => {
    if (inWord) words.push(word);
    word = '';
    inWord = false;
  };
  while (i < text.length) {
    const c = text[i]!;
    if (c === '\\' && text[i + 1] === '\n') {
      i += 2; // line continuation
    } else if (/\s/.test(c)) {
      push();
      i++;
    } else if (c === "'" && !isCmd) {
      const end = text.indexOf("'", i + 1);
      if (end < 0) throw new CurlError('A single quote is not closed.');
      word += text.slice(i + 1, end);
      inWord = true;
      i = end + 1;
    } else if (c === '$' && text[i + 1] === "'") {
      i += 2;
      inWord = true;
      while (i < text.length && text[i] !== "'") {
        if (text[i] === '\\' && i + 1 < text.length) {
          const e = text[i + 1]!;
          word +=
            (
              { n: '\n', t: '\t', r: '\r', '\\': '\\', "'": "'", '"': '"', '0': '\0' } as Record<
                string,
                string
              >
            )[e] ?? `\\${e}`;
          i += 2;
        } else word += text[i++];
      }
      if (text[i] !== "'") throw new CurlError("A $'…' string is not closed.");
      i++;
    } else if (c === '"') {
      i++;
      inWord = true;
      while (i < text.length && text[i] !== '"') {
        if (
          text[i] === '\\' &&
          i + 1 < text.length &&
          (isCmd ? text[i + 1] === '"' : '"\\$`\n'.includes(text[i + 1]!))
        ) {
          if (text[i + 1] !== '\n') word += text[i + 1];
          i += 2;
        } else word += text[i++];
      }
      if (text[i] !== '"') throw new CurlError('A double quote is not closed.');
      i++;
    } else if (c === '\\' && !isCmd && i + 1 < text.length) {
      word += text[i + 1];
      inWord = true;
      i += 2;
    } else {
      word += c;
      inWord = true;
      i++;
    }
  }
  push();
  return words;
}

/** Options that take a value, by every spelling. */
const WITH_VALUE: Record<string, string> = {
  '-X': 'request',
  '--request': 'request',
  '-H': 'header',
  '--header': 'header',
  '-d': 'data',
  '--data': 'data',
  '--data-ascii': 'data',
  '--data-binary': 'data-binary',
  '--data-raw': 'data-raw',
  '--data-urlencode': 'data-urlencode',
  '--json': 'json',
  '-F': 'form',
  '--form': 'form',
  '--form-string': 'form-string',
  '-u': 'user',
  '--user': 'user',
  '-A': 'user-agent',
  '--user-agent': 'user-agent',
  '-b': 'cookie',
  '--cookie': 'cookie',
  '-e': 'referer',
  '--referer': 'referer',
  '--url': 'url',
  '-m': 'max-time',
  '--max-time': 'max-time',
  '-x': 'proxy',
  '--proxy': 'proxy',
  '--max-redirs': 'max-redirs',
  '-o': 'ignore',
  '--output': 'ignore',
  '-w': 'ignore',
  '--write-out': 'ignore',
  '--connect-timeout': 'ignore',
  '--retry': 'ignore',
  '-c': 'ignore',
  '--cookie-jar': 'ignore',
  '-r': 'ignore',
  '--range': 'unsupported',
  '--cacert': 'unsupported',
  '--cert': 'unsupported',
  '-E': 'unsupported',
  '--key': 'unsupported',
  '-T': 'unsupported',
  '--upload-file': 'unsupported',
  '--oauth2-bearer': 'bearer',
};

/** Options without a value. */
const FLAGS: Record<string, string> = {
  '-k': 'insecure',
  '--insecure': 'insecure',
  '-L': 'location',
  '--location': 'location',
  '-G': 'get',
  '--get': 'get',
  '-I': 'head',
  '--head': 'head',
  '--compressed': 'ignore',
  '-s': 'ignore',
  '--silent': 'ignore',
  '-S': 'ignore',
  '--show-error': 'ignore',
  '-v': 'ignore',
  '--verbose': 'ignore',
  '-i': 'ignore',
  '--include': 'ignore',
  '-f': 'ignore',
  '--fail': 'ignore',
  '-g': 'ignore',
  '--globoff': 'ignore',
  '-N': 'ignore',
  '--no-buffer': 'ignore',
  '-#': 'ignore',
  '--progress-bar': 'ignore',
  '--http1.1': 'ignore',
  '--http2': 'ignore',
  '-O': 'ignore',
  '--remote-name': 'ignore',
};

const SHORT_WITH_VALUE = new Set(
  Object.keys(WITH_VALUE)
    .filter((k) => /^-[^-]$/.test(k))
    .map((k) => k[1]!),
);
const SHORT_FLAGS = new Set(
  Object.keys(FLAGS)
    .filter((k) => /^-[^-]$/.test(k))
    .map((k) => k[1]!),
);

type Option = { kind: string; value?: string; spelling: string };

function options(words: string[], warnings: string[]): { opts: Option[]; positional: string[] } {
  const opts: Option[] = [];
  const positional: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const word = words[i]!;
    if (word === '--') {
      positional.push(...words.slice(i + 1));
      break;
    }
    if (word.startsWith('--')) {
      const eq = word.indexOf('=');
      const name = eq > 0 ? word.slice(0, eq) : word;
      if (WITH_VALUE[name]) {
        const value = eq > 0 ? word.slice(eq + 1) : words[++i];
        if (value === undefined) throw new CurlError(`${name} needs a value.`);
        opts.push({ kind: WITH_VALUE[name], value, spelling: name });
      } else if (FLAGS[name]) opts.push({ kind: FLAGS[name], spelling: name });
      else warnings.push(`Ignored ${name}: not supported.`);
    } else if (word.startsWith('-') && word.length > 1) {
      // Short options can be grouped (-sSL) and take their value attached (-XPOST) or next.
      for (let j = 1; j < word.length; j++) {
        const letter = word[j]!;
        if (SHORT_WITH_VALUE.has(letter)) {
          const rest = word.slice(j + 1);
          const value = rest !== '' ? rest : words[++i];
          if (value === undefined) throw new CurlError(`-${letter} needs a value.`);
          opts.push({ kind: WITH_VALUE[`-${letter}`]!, value, spelling: `-${letter}` });
          break;
        }
        if (SHORT_FLAGS.has(letter)) opts.push({ kind: FLAGS[`-${letter}`]!, spelling: `-${letter}` });
        else warnings.push(`Ignored -${letter}: not supported.`);
      }
    } else positional.push(word);
  }
  return { opts, positional };
}

function header(text: string): KeyValue | undefined {
  const colon = text.indexOf(':');
  if (colon <= 0) {
    // "Name;" sends an empty header; "Name:" with nothing removes one in curl. Keep the first form only.
    return text.endsWith(';') ? { name: text.slice(0, -1).trim(), value: '' } : undefined;
  }
  return { name: text.slice(0, colon).trim(), value: text.slice(colon + 1).trim() };
}

function languageFor(contentType: string | undefined, text: string): RawLanguage {
  const type = contentType?.toLowerCase() ?? '';
  if (type.includes('json')) return 'json';
  if (type.includes('xml')) return 'xml';
  if (type.includes('html')) return 'html';
  if (!type) {
    const trimmed = text.trim();
    if ((trimmed.startsWith('{') || trimmed.startsWith('[')) && isJson(trimmed)) return 'json';
  }
  return 'text';
}

function isJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

const decode = (s: string) => {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' '));
  } catch {
    return s;
  }
};

/** Parses `a=1&b=2` into fields, or undefined if it is not form data. */
function formFields(text: string): KeyValue[] | undefined {
  if (!text || /[\n{}[\]]/.test(text)) return undefined;
  const fields: KeyValue[] = [];
  for (const part of text.split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    if (eq <= 0) return undefined;
    fields.push({ name: decode(part.slice(0, eq)), value: decode(part.slice(eq + 1)) });
  }
  return fields.length ? fields : undefined;
}

/** A short name for an imported request: "GET /users/42", or the host for "/". */
function nameFor(method: string, url: string): string {
  try {
    const parsed = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `http://${url}`);
    const path = parsed.pathname === '/' ? parsed.host : decode(parsed.pathname);
    return `${method} ${path}`.slice(0, 80);
  } catch {
    return `${method} request`;
  }
}

/** Turns a cURL command into a request (FR-IMP-1). Throws CurlError when it cannot be read. */
export function parseCurl(command: string): CurlImport {
  const warnings: string[] = [];
  const words = shellWords(command.trim());
  if (!/^curl(\.exe)?$/i.test(words[0] ?? ''))
    throw new CurlError('This is not a cURL command: it should start with "curl".');
  const { opts, positional } = options(words.slice(1), warnings);

  let method: string | undefined;
  let url = positional[0];
  if (positional.length > 1)
    warnings.push(`Only the first URL was imported (${positional.length} were given).`);
  const headers: KeyValue[] = [];
  const data: string[] = [];
  let rawData = false;
  const form: StoredMultipartField[] = [];
  let json = false;
  let get = false;
  let auth: Auth | undefined;
  const settings: RequestSettings = { followRedirects: false };

  for (const opt of opts) {
    const value = opt.value ?? '';
    switch (opt.kind) {
      case 'request':
        method = value.toUpperCase();
        break;
      case 'header': {
        const h = header(value);
        if (h) headers.push(h);
        else if (value.startsWith('@')) warnings.push(`Headers from a file (${value}) were not imported.`);
        break;
      }
      case 'data':
      case 'data-binary':
      case 'data-raw':
        if (opt.kind !== 'data-raw' && value.startsWith('@')) {
          warnings.push(
            `The body file ${value.slice(1)} cannot be read here: paste its contents into the body.`,
          );
          break;
        }
        // -d strips newlines like curl does; --data-binary and --data-raw keep them.
        data.push(opt.kind === 'data' ? value.replace(/[\r\n]/g, '') : value);
        if (opt.kind !== 'data') rawData = true;
        break;
      case 'data-urlencode': {
        const eq = value.indexOf('=');
        if (value.includes('@') && (eq < 0 || value.indexOf('@') < eq)) {
          warnings.push(`--data-urlencode from a file (${value}) was not imported.`);
        } else if (eq < 0) data.push(encodeURIComponent(value));
        else data.push(`${eq > 0 ? value.slice(0, eq) + '=' : ''}${encodeURIComponent(value.slice(eq + 1))}`);
        break;
      }
      case 'json':
        json = true;
        data.push(value);
        rawData = true;
        break;
      case 'form':
      case 'form-string': {
        const eq = value.indexOf('=');
        if (eq <= 0) {
          warnings.push(`Ignored the form field "${value}": expected name=value.`);
          break;
        }
        const name = value.slice(0, eq);
        let field = value.slice(eq + 1);
        if (opt.kind === 'form' && (field.startsWith('@') || field.startsWith('<'))) {
          const typeMatch = /;type=([^;]+)/.exec(field);
          field = field.slice(1).split(';')[0]!;
          const fileName = field.split(/[\\/]/).pop() || field;
          form.push({ kind: 'file', name, fileName, ...(typeMatch ? { contentType: typeMatch[1]! } : {}) });
          warnings.push(
            `Pick the file for the form field "${name}" (${fileName}) again: files are not imported.`,
          );
        } else {
          form.push({ kind: 'text', name, value: opt.kind === 'form' ? field.split(';type=')[0]! : field });
        }
        break;
      }
      case 'user': {
        const colon = value.indexOf(':');
        auth = {
          type: 'basic',
          username: colon < 0 ? value : value.slice(0, colon),
          password: colon < 0 ? '' : value.slice(colon + 1),
        };
        break;
      }
      case 'bearer':
        auth = { type: 'bearer', token: value };
        break;
      case 'user-agent':
        headers.push({ name: 'User-Agent', value });
        break;
      case 'cookie':
        if (value.includes('=')) headers.push({ name: 'Cookie', value });
        else warnings.push(`Cookies from a file (${value}) were not imported.`);
        break;
      case 'referer':
        headers.push({ name: 'Referer', value });
        break;
      case 'url':
        url ??= value;
        break;
      case 'max-time': {
        const seconds = Number(value);
        if (Number.isFinite(seconds) && seconds >= 0) settings.timeoutMs = Math.round(seconds * 1000);
        break;
      }
      case 'max-redirs': {
        const n = Number(value);
        if (Number.isInteger(n) && n >= 0) settings.maxRedirects = n;
        break;
      }
      case 'proxy':
        settings.proxy = {
          mode: 'url',
          url: /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `http://${value}`,
        };
        break;
      case 'insecure':
        settings.verifyTls = false;
        break;
      case 'location':
        settings.followRedirects = true;
        break;
      case 'get':
        get = true;
        break;
      case 'head':
        method = 'HEAD';
        break;
      case 'unsupported':
        warnings.push(`Ignored ${opt.spelling}: not supported yet.`);
        break;
      default:
        break;
    }
  }

  if (!url) throw new CurlError('No URL found in the command.');

  let body: StoredBody | undefined;
  const joined = data.join('&');
  if (get && data.length) {
    url += (url.includes('?') ? '&' : '?') + joined;
  } else if (form.length) {
    body = { type: 'multipart', fields: form };
  } else if (data.length) {
    const contentType = headers.find((h) => h.name.toLowerCase() === 'content-type')?.value;
    if (json) {
      if (!contentType) headers.push({ name: 'Content-Type', value: 'application/json' });
      if (!headers.some((h) => h.name.toLowerCase() === 'accept'))
        headers.push({ name: 'Accept', value: 'application/json' });
    }
    const fields =
      !json && !rawData && (!contentType || contentType.toLowerCase().includes('x-www-form-urlencoded'))
        ? formFields(joined)
        : undefined;
    body = fields
      ? { type: 'urlencoded', fields }
      : { type: 'raw', language: json ? 'json' : languageFor(contentType, joined), text: joined };
    // A form body sets its own Content-Type; drop curl's default so it is not sent twice.
    if (fields) {
      const i = headers.findIndex((h) => h.name.toLowerCase() === 'content-type');
      if (i >= 0) headers.splice(i, 1);
    }
  }
  const finalMethod = method ?? (body ? 'POST' : get ? 'GET' : 'GET');

  const request: RequestFile = {
    pigeonlab: 1,
    type: 'request',
    name: nameFor(finalMethod, url),
    method: finalMethod,
    url,
    ...(headers.length ? { headers } : {}),
    ...(body ? { body } : {}),
    // No -u means no auth, not "inherit": the command said exactly what to send.
    auth: auth ?? { type: 'none' },
    settings,
  };
  return { request, warnings };
}
