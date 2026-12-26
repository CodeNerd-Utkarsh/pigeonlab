// `{{variables}}` (FR-ENV-2, FR-ENV-3). Pure and browser-safe: no Node imports.
import type { Auth } from './auth.js';
import type { KeyValue } from './request.js';

export type VariableScopeName = 'global' | 'environment' | 'collection' | 'folder' | 'request';

/** One level of variables, such as an environment or a folder. */
export interface VariableLevel {
  scope: VariableScopeName;
  /** Where it comes from, for display: "Staging", "Payments API", "Globals". */
  name: string;
  variables?: KeyValue[];
}

export interface ResolvedVariable {
  value: string;
  scope: VariableScopeName;
  from: string;
}

export type VariableScope = ReadonlyMap<string, ResolvedVariable>;

/** `{{ name }}`: anything but braces, spaces around the name ignored. */
export const VARIABLE_PATTERN = /\{\{\s*([^{}]+?)\s*\}\}/g;

/** Nested references (a value holding `{{other}}`) are followed this deep; deeper means a cycle. */
const MAX_DEPTH = 10;

/**
 * The variables in effect, from levels ordered outermost first (global, environment, collection,
 * folders, request): inner levels win (FR-ENV-2). Disabled and nameless variables are skipped.
 */
export function variableScope(levels: VariableLevel[]): VariableScope {
  const scope = new Map<string, ResolvedVariable>();
  for (const level of levels) {
    for (const variable of level.variables ?? []) {
      const name = variable.name.trim();
      if (!name || variable.enabled === false) continue;
      scope.set(name, { value: variable.value, scope: level.scope, from: level.name });
    }
  }
  return scope;
}

/** The variable names used in a text, in order of first use. */
export function variablesIn(text: string): string[] {
  const names = new Set<string>();
  for (const match of text.matchAll(VARIABLE_PATTERN)) if (match[1]) names.add(match[1]);
  return [...names];
}

/**
 * Replaces `{{name}}` with its value, following references inside values. Names with no value
 * (or in a cycle) are left as typed and added to `unresolved`.
 */
export function resolveText(text: string, scope: VariableScope, unresolved: Set<string>, depth = 0): string {
  if (!text.includes('{{')) return text;
  return text.replace(VARIABLE_PATTERN, (whole, name: string) => {
    const found = scope.get(name);
    if (!found || depth >= MAX_DEPTH) {
      unresolved.add(name);
      return whole;
    }
    return resolveText(found.value, scope, unresolved, depth + 1);
  });
}

interface BodyField {
  kind?: string;
  name: string;
  value?: string;
  enabled?: boolean;
}

/** The parts of a request that hold text: the engine's and the UI's wire shapes both fit. */
export interface Resolvable {
  url: string;
  params?: KeyValue[];
  headers?: KeyValue[];
  /** Any body: raw `text`, urlencoded `fields`, or multipart `fields` with `kind`. */
  body?: { type: string; text?: string; fields?: BodyField[] };
  auth?: Auth | { type: 'inherit' };
}

/**
 * Resolves variables in the URL, params, headers (names and values), body text and fields, and
 * auth (FR-ENV-3). Returns a copy and the names that could not be resolved.
 */
export function resolveRequest<T extends Resolvable>(
  request: T,
  scope: VariableScope,
): { request: T; unresolved: string[] } {
  const unresolved = new Set<string>();
  const text = (value: string) => resolveText(value, scope, unresolved);
  const pairs = (list: KeyValue[] | undefined) =>
    list?.map((kv) => (kv.enabled === false ? kv : { ...kv, name: text(kv.name), value: text(kv.value) }));

  const out = { ...request, url: text(request.url) };
  if (request.params) out.params = pairs(request.params) ?? [];
  if (request.headers) out.headers = pairs(request.headers) ?? [];

  const body = request.body;
  if (body?.type === 'raw' && typeof body.text === 'string') {
    out.body = { ...body, text: text(body.text) };
  } else if ((body?.type === 'urlencoded' || body?.type === 'multipart') && body.fields) {
    out.body = {
      ...body,
      fields: body.fields.map((f) =>
        f.enabled === false
          ? f
          : {
              ...f,
              name: text(f.name),
              // A multipart file field's value is not text; everything else is.
              ...(f.value !== undefined && f.kind !== 'file' ? { value: text(f.value) } : {}),
            },
      ),
    };
  }

  const auth = request.auth;
  if (auth?.type === 'basic')
    out.auth = { ...auth, username: text(auth.username), password: text(auth.password) };
  else if (auth?.type === 'bearer') out.auth = { ...auth, token: text(auth.token) };
  else if (auth?.type === 'apikey') out.auth = { ...auth, name: text(auth.name), value: text(auth.value) };

  return { request: out, unresolved: [...unresolved] };
}
