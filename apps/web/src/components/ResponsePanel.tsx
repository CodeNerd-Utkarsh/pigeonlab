import { useEffect, useState } from 'react';
import { Logo } from './Logo.js';
import type { WireError, WireResponse } from '../api/types.js';
import { explainError } from '../response/errors.js';
import { ResponseViewer } from './ResponseViewer.js';
import styles from './Editor.module.css';

export type ResponseState =
  | { kind: 'idle' }
  | { kind: 'sending'; startedAt: number }
  | { kind: 'done'; response: WireResponse; id: number }
  | { kind: 'failed'; error: WireError };

/** Seconds since `since`, ticking while shown. */
function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(since);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, now - since) / 1000;
  return seconds < 1 ? null : <span className={styles.elapsed}>{seconds.toFixed(1)} s</span>;
}

/** The response area: empty, sending, failed, or the full viewer. */
export function ResponsePanel({ state }: { state: ResponseState }) {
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
        <div className={styles.flight} aria-hidden="true">
          <Logo size={44} title={null} />
        </div>
        <p className={styles.placeholderTitle}>
          Sending… <Elapsed since={state.startedAt} />
        </p>
        <p className={styles.muted}>
          Press <kbd className={styles.kbd}>Esc</kbd> to cancel.
        </p>
      </div>
    );
  }
  if (state.kind === 'failed') {
    const friendly = explainError(state.error);
    const cancelled = state.error.code === 'CANCELLED';
    return (
      <div className={styles.placeholder} role="alert">
        <p className={`${styles.placeholderTitle} ${cancelled ? '' : styles.dangerText}`}>{friendly.title}</p>
        <p className={styles.muted}>{friendly.explanation}</p>
        {friendly.hints.length > 0 ? (
          <ul className={styles.hints}>
            {friendly.hints.map((hint) => (
              <li key={hint}>{hint}</li>
            ))}
          </ul>
        ) : null}
        {cancelled ? null : (
          <details className={styles.errorDetails}>
            <summary>Details</summary>
            <p>{state.error.message}</p>
            <p className={styles.errorCode}>
              {state.error.code}
              {state.error.systemCode ? ` · ${state.error.systemCode}` : ''}
            </p>
          </details>
        )}
      </div>
    );
  }

  return <ResponseViewer key={state.id} res={state.response} />;
}
