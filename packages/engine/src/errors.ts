export type EngineErrorCode =
  /** The URL could not be parsed. */
  | 'INVALID_URL'
  /** The URL's scheme is not http or https. */
  | 'UNSUPPORTED_PROTOCOL'
  /** The method is not a valid HTTP token. */
  | 'INVALID_METHOD'
  /** A header name is not a valid HTTP token, or a value contains a line break. */
  | 'INVALID_HEADER'
  /** The auth settings cannot be sent (for example a line break in a token). */
  | 'INVALID_AUTH'
  /** A request setting is out of range (for example a negative timeout). */
  | 'INVALID_SETTINGS'
  /** The custom CA certificate cannot be read. */
  | 'INVALID_CA'
  /** The proxy URL cannot be used. */
  | 'INVALID_PROXY'
  /** More redirects than the limit allows. */
  | 'TOO_MANY_REDIRECTS'
  /** The timeout passed before the response finished. */
  | 'TIMEOUT'
  /** The caller cancelled the request. */
  | 'CANCELLED'
  /** The request was sent but failed on the network (see `systemCode`, for example ECONNREFUSED). */
  | 'REQUEST_FAILED';

/** An error the engine raises on purpose. `code` is stable; the UI maps it to a friendly message (#15). */
export class EngineError extends Error {
  override readonly name = 'EngineError';
  readonly code: EngineErrorCode;
  /** The Node.js error code for network failures, such as ECONNREFUSED or ENOTFOUND. */
  readonly systemCode: string | undefined;

  constructor(
    code: EngineErrorCode,
    message: string,
    options: { cause?: unknown; systemCode?: string } = {},
  ) {
    super(message, { cause: options.cause });
    this.code = code;
    this.systemCode = options.systemCode;
  }
}
