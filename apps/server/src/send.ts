import {
  EngineError,
  sendRequest,
  type EngineResponse,
  type MultipartField,
  type RequestBody,
  type RequestSpec,
} from '@pigeonlab/engine';
import type { FastifyInstance, FastifyBaseLogger } from 'fastify';

// JSON cannot carry bytes, so file and binary data travel as base64 between the UI and the server.

/** A multipart field as JSON: file data is base64. */
export type WireMultipartField =
  | { kind: 'text'; name: string; value: string; enabled?: boolean }
  | {
      kind: 'file';
      name: string;
      fileName: string;
      dataBase64: string;
      contentType?: string;
      enabled?: boolean;
    };

/** A request body as JSON: binary data is base64. */
export type WireBody =
  | Exclude<RequestBody, { type: 'multipart' } | { type: 'binary' }>
  | { type: 'multipart'; fields: WireMultipartField[] }
  | { type: 'binary'; dataBase64: string; contentType?: string };

export type WireRequest = Omit<RequestSpec, 'body'> & { body?: WireBody };

/** A response as JSON: the body is base64. */
export type WireResponse = Omit<EngineResponse, 'body'> & { bodyBase64: string };

export interface WireError {
  code: string;
  message: string;
  systemCode?: string;
}

const bytes = (base64: string) => Buffer.from(base64, 'base64');

function fromWireBody(body: WireBody | undefined): RequestBody | undefined {
  if (body?.type === 'binary') {
    return {
      type: 'binary',
      data: bytes(body.dataBase64),
      ...(body.contentType ? { contentType: body.contentType } : {}),
    };
  }
  if (body?.type === 'multipart') {
    return {
      type: 'multipart',
      fields: body.fields.map((field): MultipartField => {
        if (field.kind === 'text') return field;
        const { dataBase64, ...rest } = field;
        return { ...rest, data: bytes(dataBase64) };
      }),
    };
  }
  return body;
}

/** Up to 100 MB of JSON per send, enough for file uploads in base64. */
const BODY_LIMIT = 100 * 1024 * 1024;

/** `POST /api/send`: sends a request through the engine. Closing the HTTP request cancels it (FR-REQ-7). */
/** What the send route reports after each request, for history (#14). */
/** A finished send, with the API call's logger so related log lines share its request id. */
export type SentRecord = { request: WireRequest; log: FastifyBaseLogger } & (
  { response: EngineResponse } | { error: WireError }
);

/** The URL without `user:pass@`, for records of failed requests. */
export function withoutCredentials(url: string): string {
  return url.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@]*@/i, '$1');
}

export function registerSend(
  app: FastifyInstance,
  options: { userAgent?: string; onSent?: (record: SentRecord) => void } = {},
): void {
  const { userAgent, onSent } = options;
  app.post<{ Body: WireRequest }>('/api/send', { bodyLimit: BODY_LIMIT }, async (request, reply) => {
    const wire = request.body;
    if (
      !wire ||
      typeof wire !== 'object' ||
      typeof wire.method !== 'string' ||
      typeof wire.url !== 'string'
    ) {
      return reply.code(400).send({ error: { code: 'BAD_REQUEST', message: 'Expected { method, url }.' } });
    }

    const controller = new AbortController();
    // The UI cancelling its fetch closes this connection before we answer.
    reply.raw.on('close', () => {
      if (!reply.raw.writableFinished) controller.abort();
    });

    try {
      const { body, ...rest } = wire;
      const spec: RequestSpec = { ...rest };
      const engineBody = fromWireBody(body);
      if (engineBody) spec.body = engineBody;
      const response = await sendRequest(spec, {
        signal: controller.signal,
        ...(userAgent ? { userAgent } : {}),
      });
      onSent?.({ request: wire, response, log: request.log });
      const { body: responseBody, ...meta } = response;
      const result: WireResponse = { ...meta, bodyBase64: Buffer.from(responseBody).toString('base64') };
      return { response: result };
    } catch (err) {
      if (err instanceof EngineError) {
        const error: WireError = {
          code: err.code,
          message: err.message,
          ...(err.systemCode ? { systemCode: err.systemCode } : {}),
        };
        if (err.code !== 'CANCELLED') onSent?.({ request: wire, error, log: request.log });
        return { error };
      }
      throw err;
    }
  });
}
