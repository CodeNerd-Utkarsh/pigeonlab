import type { WireError, WireRequest, WireResponse } from './types.js';

const TOKEN_HEADER = 'X-PigeonLab-Token';
let tokenPromise: Promise<string> | undefined;

/** The session token from the local server, fetched once (FR-SRV-2). */
function token(): Promise<string> {
  tokenPromise ??= fetch('/api/session', { cache: 'no-store' })
    .then((res) =>
      res.ok ? (res.json() as Promise<{ token: string }>) : Promise.reject(new Error(res.statusText)),
    )
    .then((body) => body.token)
    .catch((err: unknown) => {
      tokenPromise = undefined; // try again next time
      throw err;
    });
  return tokenPromise;
}

export type SendResult = { ok: true; response: WireResponse } | { ok: false; error: WireError };

/** Sends a request through the local server. Aborting `signal` cancels it on the server too. */
export async function sendViaServer(request: WireRequest, signal: AbortSignal): Promise<SendResult> {
  const attempt = async (retry: boolean): Promise<SendResult> => {
    const res = await fetch('/api/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', [TOKEN_HEADER]: await token() },
      body: JSON.stringify(request),
      signal,
    });
    // The server restarted and has a new token: fetch it and try once more.
    if (res.status === 401 && retry) {
      tokenPromise = undefined;
      return attempt(false);
    }
    const body = (await res.json()) as { response?: WireResponse; error?: WireError };
    if (body.response) return { ok: true, response: body.response };
    return {
      ok: false,
      error: body.error ?? { code: 'SERVER_ERROR', message: `The server answered ${res.status}.` },
    };
  };
  try {
    return await attempt(true);
  } catch (err) {
    if (signal.aborted)
      return { ok: false, error: { code: 'CANCELLED', message: 'The request was cancelled.' } };
    const message = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      error: { code: 'SERVER_UNREACHABLE', message: `Could not reach the local server: ${message}` },
    };
  }
}
