import { useMemo } from 'react';
import type { WireError, WireResponse } from '../api/types.js';
import { formatSize } from './BodyEditor.js';
import { CodeEditor, type CodeLanguage } from './CodeEditor.js';
import styles from './Editor.module.css';

export type ResponseState =
  | { kind: 'idle' }
  | { kind: 'sending'; startedAt: number }
  | { kind: 'done'; response: WireResponse }
  | { kind: 'failed'; error: WireError };

const header = (res: WireResponse, name: string) =>
  res.headers.find(([n]) => n.toLowerCase() === name)?.[1] ?? '';

function decodeBody(res: WireResponse): { text: string; language: CodeLanguage } {
  const bytes = Uint8Array.from(atob(res.bodyBase64), (c) => c.charCodeAt(0));
  const text = new TextDecoder().decode(bytes);
  const type = header(res, 'content-type').toLowerCase();
  if (type.includes('json')) {
    try {
      return { text: JSON.stringify(JSON.parse(text), null, 2), language: 'json' };
    } catch {
      return { text, language: 'json' };
    }
  }
  if (type.includes('html')) return { text, language: 'html' };
  if (type.includes('xml')) return { text, language: 'xml' };
  return { text, language: 'text' };
}

export const formatMs = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} s`);

/** Status, time, size and body. The full viewer (views, headers, cookies, timings) is #13. */
export function ResponsePanel({ state }: { state: ResponseState }) {
  const body = useMemo(() => (state.kind === 'done' ? decodeBody(state.response) : undefined), [state]);

  if (state.kind === 'idle') {
    return (
      <div className={styles.placeholder}>
        <p className={styles.placeholderTitle}>No response yet</p>
        <p className={styles.muted}>
          Send a request with <kbd className={styles.kbd}>Ctrl</kbd>/<kbd className={styles.kbd}>⌘</kbd> +{' '}
          <kbd className={styles.kbd}>Enter</kbd> to see the response here.
        </p>
      </div>
    );
  }
  if (state.kind === 'sending') {
    return (
      <div className={styles.placeholder} aria-live="polite">
        <p className={styles.placeholderTitle}>Sending…</p>
        <p className={styles.muted}>
          Press <kbd className={styles.kbd}>Esc</kbd> to cancel.
        </p>
      </div>
    );
  }
  if (state.kind === 'failed') {
    return (
      <div className={styles.placeholder} role="alert">
        <p className={`${styles.placeholderTitle} ${styles.dangerText}`}>Request failed</p>
        <p className={styles.muted}>{state.error.message}</p>
        <p className={styles.errorCode}>
          {state.error.code}
          {state.error.systemCode ? ` · ${state.error.systemCode}` : ''}
        </p>
      </div>
    );
  }

  const res = state.response;
  const tone = res.status >= 500 ? 'bad' : res.status >= 400 ? 'warn' : res.status >= 300 ? 'info' : 'good';
  return (
    <div className={styles.response}>
      <div className={styles.responseMeta} aria-live="polite">
        <span className={`${styles.status} ${styles[`status_${tone}`]}`}>
          {res.status} {res.statusText}
        </span>
        <span className={styles.metaItem} title="Total time">
          {formatMs(res.timings.total)}
        </span>
        <span className={styles.metaItem} title={`Headers ${formatSize(res.size.headers)}`}>
          {formatSize(res.size.body)}
        </span>
        {res.redirects.length > 0 ? (
          <span className={styles.metaItem}>
            {res.redirects.length} redirect{res.redirects.length === 1 ? '' : 's'}
          </span>
        ) : null}
      </div>
      <div className={styles.codeWrap}>
        <CodeEditor
          label="Response body"
          language={body?.language ?? 'text'}
          value={body?.text ?? ''}
          readOnly
        />
      </div>
    </div>
  );
}
