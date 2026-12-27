/**
 * PigeonLab request engine.
 *
 * This package must not depend on any UI or server code, so a future desktop app can reuse it
 * (spec §4, ADR 0001).
 */
import { sendRequest as send, type EngineResponse, type SendOptions } from './send.js';
import type { RequestSpec } from './request.js';

export const ENGINE_VERSION = '1.0.0';

/** Default `User-Agent` sent with every request unless the user overrides it (FR-UI-5). */
export function defaultUserAgent(version: string = ENGINE_VERSION): string {
  return `PigeonLab/${version}`;
}

/** Sends a request (FR-REQ-1..7). The `User-Agent` defaults to `PigeonLab/<version>`. */
export async function sendRequest(
  spec: RequestSpec,
  options: Partial<SendOptions> = {},
): Promise<EngineResponse> {
  return await send(spec, { ...options, userAgent: options.userAgent ?? defaultUserAgent() });
}

export { authParts, type Auth, type AuthParts } from './auth.js';
export {
  RAW_CONTENT_TYPES,
  encodeBody,
  newBoundary,
  type EncodedBody,
  type MultipartField,
  type RawLanguage,
  type RequestBody,
} from './body.js';
export { EngineError, type EngineErrorCode } from './errors.js';
export {
  STANDARD_METHODS,
  buildHeaders,
  buildUrl,
  normalizeMethod,
  prepareRequest,
  type KeyValue,
  type PreparedRequest,
  type RequestSpec,
} from './request.js';
export type { TlsInfo } from './connect.js';
export { isRedirect, redirectRequest, redirectTarget } from './redirect.js';
export type { EngineResponse, RedirectHop, ResponseHeaders, SendOptions, Timings } from './send.js';
export {
  DEFAULT_MAX_REDIRECTS,
  bypassesProxy,
  parseCaBundle,
  proxyFor,
  resolveSettings,
  type ProxySetting,
  type RequestSettings,
  type ResolvedSettings,
} from './settings.js';
export * from './workspace.js';
export * from './variables.js';
export * from './curl.js';
export * from './codegen.js';
