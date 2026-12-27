import { Ellipsis, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { HistoryEntry, HistoryList } from '../api/client.js';
import { formatMs } from './ResponseViewer.js';
import styles from './History.module.css';

interface HistoryPanelProps {
  list: HistoryList | undefined;
  /** Why the list could not be loaded, if it could not (FR-UI-4). */
  error?: string;
  onRetry?: () => void;
  /** False while the local server is unreachable. */
  connected?: boolean;
  onOpen: (entry: HistoryEntry) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
  onLimit: (limit: number) => void;
}

function dayLabel(date: Date, now = new Date()): string {
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((start(now) - start(date)) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

const shortUrl = (url: string) => url.replace(/^https?:\/\//, '');

/** History grouped by day, searchable; click to open and re-run (FR-HIS-1..3). */
export function HistoryPanel({
  list,
  error,
  onRetry,
  connected = true,
  onOpen,
  onRemove,
  onClear,
  onLimit,
}: HistoryPanelProps) {
  const [query, setQuery] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [limitText, setLimitText] = useState('');

  useEffect(() => {
    if (!confirmClear) return;
    const timer = setTimeout(() => setConfirmClear(false), 4000);
    return () => clearTimeout(timer);
  }, [confirmClear]);

  const groups = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const matches = (list?.entries ?? []).filter((e) => {
      const text = `${e.method} ${e.url} ${e.status ?? ''} ${e.error?.code ?? ''}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
    const byDay = new Map<string, HistoryEntry[]>();
    for (const entry of matches) {
      const label = dayLabel(new Date(entry.sentAt));
      byDay.set(label, [...(byDay.get(label) ?? []), entry]);
    }
    return [...byDay.entries()];
  }, [list, query]);

  if (!list && (error || !connected)) {
    return (
      <div className={styles.emptyState} role="alert">
        <p className={styles.emptyTitle}>History is unavailable</p>
        <p className={styles.emptyHint}>
          {connected
            ? `It could not be loaded: ${error}`
            : 'The local server is not reachable. Is it running?'}
        </p>
        {connected && onRetry ? (
          <button type="button" className={styles.retry} onClick={onRetry}>
            Try again
          </button>
        ) : null}
      </div>
    );
  }
  if (!list)
    return (
      <p className={styles.empty} aria-live="polite">
        Loading history…
      </p>
    );

  return (
    <div className={styles.history}>
      <div className={styles.searchRow}>
        <input
          className={styles.search}
          type="search"
          placeholder="Search history"
          aria-label="Search history"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button
          type="button"
          className={styles.iconButton}
          aria-label="History settings"
          aria-expanded={showSettings}
          title="History settings"
          onClick={() => {
            setShowSettings((v) => !v);
            setLimitText(String(list.limit));
          }}
        >
          <Ellipsis size={16} aria-hidden="true" />
        </button>
      </div>

      {showSettings ? (
        <div className={styles.settings}>
          <label className={styles.limit}>
            Keep the last
            <input
              type="number"
              min={1}
              value={limitText}
              aria-label="Entries to keep"
              onChange={(e) => setLimitText(e.target.value)}
              onBlur={() => {
                const limit = Math.floor(Number(limitText));
                if (limit >= 1 && limit !== list.limit) onLimit(limit);
              }}
            />
            entries
          </label>
          <button
            type="button"
            className={confirmClear ? styles.dangerButton : styles.smallButton}
            disabled={list.entries.length === 0}
            onClick={() => {
              if (confirmClear) {
                onClear();
                setConfirmClear(false);
              } else {
                setConfirmClear(true);
              }
            }}
          >
            {confirmClear ? 'Click again to clear all' : 'Clear all'}
          </button>
        </div>
      ) : null}

      {list.entries.length === 0 ? (
        <div className={styles.emptyState}>
          <p className={styles.emptyTitle}>No history yet</p>
          <p className={styles.emptyHint}>Requests you send will appear here.</p>
        </div>
      ) : groups.length === 0 ? (
        <p className={styles.empty}>Nothing matches “{query}”.</p>
      ) : (
        <div className={styles.list}>
          {groups.map(([day, entries]) => (
            <section key={day} aria-label={day}>
              <h3 className={styles.day}>{day}</h3>
              <ul className={styles.entries}>
                {entries.map((entry) => {
                  const tone = entry.error
                    ? 'bad'
                    : (entry.status ?? 0) >= 500
                      ? 'bad'
                      : (entry.status ?? 0) >= 400
                        ? 'warn'
                        : 'good';
                  return (
                    <li key={entry.id} className={styles.entry}>
                      <button
                        type="button"
                        className={styles.open}
                        onClick={() => onOpen(entry)}
                        title={`${entry.method} ${entry.url}\nOpen in a new tab`}
                      >
                        <span className={styles.method} data-method={entry.method}>
                          {entry.method}
                        </span>
                        <span className={styles.url}>{shortUrl(entry.url)}</span>
                        <span className={styles.details}>
                          <span className={styles[tone]}>
                            {entry.error ? entry.error.code : entry.status}
                          </span>
                          {entry.durationMs !== undefined ? <span>{formatMs(entry.durationMs)}</span> : null}
                          <span>
                            {new Date(entry.sentAt).toLocaleTimeString(undefined, {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </span>
                      </button>
                      <button
                        type="button"
                        className={styles.remove}
                        aria-label={`Remove ${entry.method} ${entry.url} from history`}
                        title="Remove"
                        onClick={() => onRemove(entry.id)}
                      >
                        <X size={14} aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
