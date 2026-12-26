import { EngineError } from './errors.js';

/**
 * Request auth (FR-REQ-5). "Inherit from the parent folder or collection" is resolved by the caller before
 * sending, so the engine only sees the final choice.
 */
export type Auth =
  | { type: 'none' }
  | { type: 'basic'; username: string; password: string }
  | { type: 'bearer'; token: string }
  | { type: 'apikey'; name: string; value: string; in: 'header' | 'query' };

/** What applying auth adds to a request. */
export interface AuthParts {
  /** A header that replaces any header of the same name the user set. */
  header?: { name: string; value: string };
  /** A query param appended after the others. */
  param?: { name: string; value: string };
}

const TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const BAD_VALUE = /[\r\n\0]/;

function checkValue(value: string, what: string): string {
  if (BAD_VALUE.test(value)) throw new EngineError('INVALID_AUTH', `The ${what} contains a line break.`);
  return value;
}

/** Turns auth settings into the header or param to send. Throws `EngineError` (`INVALID_AUTH`) for bad input. */
export function authParts(auth: Auth | undefined): AuthParts {
  switch (auth?.type) {
    case undefined:
    case 'none':
      return {};
    case 'basic': {
      if (auth.username.includes(':')) {
        // RFC 7617: the user-id cannot contain a colon, since the colon separates it from the password.
        throw new EngineError('INVALID_AUTH', 'A Basic auth username cannot contain a colon (:).');
      }
      const credentials = Buffer.from(`${auth.username}:${auth.password}`, 'utf8').toString('base64');
      return { header: { name: 'Authorization', value: `Basic ${credentials}` } };
    }
    case 'bearer':
      return {
        header: { name: 'Authorization', value: `Bearer ${checkValue(auth.token.trim(), 'bearer token')}` },
      };
    case 'apikey': {
      const name = auth.name.trim();
      if (name === '') throw new EngineError('INVALID_AUTH', 'The API key needs a name.');
      if (auth.in === 'query') return { param: { name, value: auth.value } };
      if (!TOKEN.test(name)) {
        throw new EngineError('INVALID_AUTH', `"${auth.name}" is not a valid header name for the API key.`);
      }
      return { header: { name, value: checkValue(auth.value, 'API key') } };
    }
  }
}
