import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import styles from './Palette.module.css';

export interface Command {
  id: string;
  title: string;
  /** Shown on the right, such as "Request" or "Environment". */
  group: string;
  /** Extra text to match, such as a file path. */
  detail?: string;
  shortcut?: string;
  run: () => void;
}

/** Scores a command for a query: every word must match; earlier, word-start matches rank higher. */
function score(command: Command, words: string[]): number {
  const title = command.title.toLowerCase();
  const all = `${title} ${command.group.toLowerCase()} ${command.detail?.toLowerCase() ?? ''}`;
  let total = 0;
  for (const word of words) {
    const at = all.indexOf(word);
    if (at < 0) return -1;
    total += (title.startsWith(word) ? 0 : 10) + (title.includes(` ${word}`) ? 2 : 5) + Math.min(at, 50);
  }
  return total;
}

/** Ctrl/⌘+K: find and run any command, open a saved request or switch environment (FR-UI-3). */
export function CommandPalette({ commands, onClose }: { commands: Command[]; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const listId = useId();
  const list = useRef<HTMLUListElement>(null);
  const dialog = useRef<HTMLDivElement>(null);

  const matches = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return commands;
    return commands
      .map((c) => ({ c, s: score(c, words) }))
      .filter((m) => m.s >= 0)
      .sort((a, b) => a.s - b.s)
      .map((m) => m.c);
  }, [commands, query]);
  const current = Math.min(index, Math.max(matches.length - 1, 0));

  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [current]);

  const run = (command: Command | undefined) => {
    if (!command) return;
    onClose();
    command.run();
  };

  // A portal keeps the palette above everything, whatever stacking context opened it.
  return createPortal(
    <div className={styles.backdrop} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={dialog}
        className={styles.palette}
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
      >
        <input
          className={styles.input}
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={matches[current] ? `${listId}-${current}` : undefined}
          aria-label="Type a command or a request name"
          placeholder="Type a command, a request or an environment…"
          value={query}
          spellCheck={false}
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setIndex((current + 1) % Math.max(matches.length, 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setIndex((current - 1 + matches.length) % Math.max(matches.length, 1));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              run(matches[current]);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              onClose();
            } else if (e.key === 'Tab') {
              e.preventDefault(); // keep focus in the palette
            }
          }}
        />
        <ul ref={list} id={listId} role="listbox" className={styles.list} aria-label="Commands">
          {matches.length === 0 ? (
            <li className={styles.none} role="presentation">
              Nothing matches “{query}”.
            </li>
          ) : (
            matches.slice(0, 200).map((command, i) => (
              <li
                key={command.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === current}
                className={styles.item}
                onMouseMove={() => i !== current && setIndex(i)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  run(command);
                }}
              >
                <span className={styles.title}>
                  {command.title}
                  {command.detail ? <span className={styles.detail}>{command.detail}</span> : null}
                </span>
                {command.shortcut ? <kbd className={styles.kbd}>{command.shortcut}</kbd> : null}
                <span className={styles.group}>{command.group}</span>
              </li>
            ))
          )}
        </ul>
        <div className={styles.footer}>
          <span>
            <kbd className={styles.kbd}>↑</kbd> <kbd className={styles.kbd}>↓</kbd> to move
          </span>
          <span>
            <kbd className={styles.kbd}>Enter</kbd> to run
          </span>
          <span>
            <kbd className={styles.kbd}>Esc</kbd> to close
          </span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
