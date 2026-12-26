// The JSON the server's /api/send speaks (apps/server/src/send.ts). Bytes travel as base64.
import type {
  Auth,
  EngineResponse,
  KeyValue,
  RawLanguage,
  RequestFile,
  RequestSettings,
  StoredBody,
} from '@pigeonlab/engine';

export type { Auth, KeyValue, RawLanguage, RequestFile, RequestSettings, StoredBody };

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

export type WireBody =
  | { type: 'none' }
  | { type: 'raw'; language: RawLanguage; text: string }
  | { type: 'urlencoded'; fields: KeyValue[] }
  | { type: 'multipart'; fields: WireMultipartField[] }
  | { type: 'binary'; dataBase64: string; contentType?: string };

export interface WireRequest {
  method: string;
  url: string;
  params?: KeyValue[];
  headers?: KeyValue[];
  body?: WireBody;
  auth?: Auth;
  settings?: RequestSettings;
}

export type WireResponse = Omit<EngineResponse, 'body'> & { bodyBase64: string };

export interface WireError {
  code: string;
  message: string;
  systemCode?: string;
}
