// `{{variables}}` (FR-ENV-2, FR-ENV-3). Pure and browser-safe: no Node imports.
import type { Auth } from './auth.js';
import type { KeyValue } from './request.js';

export type VariableScopeName = 'global' | 'environment' | 'collection' | 'folder' | 'request';

/** One level of variables, such as an environment or a folder. */
export interface VariableLevel {
  scope: VariableScopeName;
  /** Where it comes from, for display: "Staging", "Payments API", "Globals". */
  name: string;
  variables?: (KeyValue & { secret?: boolean })[];
}

export interface ResolvedVariable {
  value: string;
  scope: VariableScopeName;
  from: string;
  /** A secret: shown masked (FR-ENV-5). */
  secret?: boolean;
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
      scope.set(name, {
        value: variable.value,
        scope: level.scope,
        from: level.name,
        ...(variable.secret ? { secret: true } : {}),
      });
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
    if (!found) {
      // A defined variable wins over a built-in of the same name.
      const dynamic = dynamicValue(name);
      if (dynamic !== undefined) return dynamic;
    }
    if (!found || depth >= MAX_DEPTH) {
      unresolved.add(name);
      return whole;
    }
    return resolveText(found.value, scope, unresolved, depth + 1);
  });
}

/** Built-in variables, new on every use (FR-ENV-6). */
export const DYNAMIC_VARIABLES: Readonly<Record<string, { description: string; make: () => string }>> = {
  $uuid: { description: 'A random UUID v4', make: () => crypto.randomUUID() },
  $timestamp: {
    description: 'The current Unix time in seconds',
    make: () => String(Math.floor(Date.now() / 1000)),
  },
  $isoDate: {
    description: 'The current date and time, ISO 8601 in UTC',
    make: () => new Date().toISOString(),
  },
  $randomInt: {
    description: 'A random whole number from 0 to 1000',
    make: () => String(Math.floor(Math.random() * 1001)),
  },
};

/** A fresh value for a built-in variable such as `$uuid`, or undefined if `name` is not one. */
export function dynamicValue(name: string): string | undefined {
  return Object.hasOwn(DYNAMIC_VARIABLES, name) ? DYNAMIC_VARIABLES[name]!.make() : undefined;
}

/** What a hover shows for `{{name}}` (FR-ENV-4). */
export type VariableInfo =
  | {
      kind: 'defined';
      value: string;
      resolved: string;
      scope: VariableScopeName;
      from: string;
      unresolved: string[];
      secret: boolean;
    }
  | { kind: 'dynamic'; description: string }
  | { kind: 'missing' };

export function describeVariable(name: string, scope: VariableScope): VariableInfo {
  const found = scope.get(name);
  if (found) {
    const unresolved = new Set<string>();
    // Preview without generating built-ins: they are new on each send.
    const resolved = resolveText(found.value, scope, unresolved, 1);
    return {
      kind: 'defined',
      value: found.value,
      resolved,
      scope: found.scope,
      from: found.from,
      unresolved: [...unresolved],
      secret: found.secret === true,
    };
  }
  if (Object.hasOwn(DYNAMIC_VARIABLES, name))
    return { kind: 'dynamic', description: DYNAMIC_VARIABLES[name]!.description };
  return { kind: 'missing' };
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
