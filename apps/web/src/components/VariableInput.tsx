import { VARIABLE_PATTERN } from '@pigeonlab/engine/variables';
import { useLayoutEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { describe, useVariables } from '../variables/context.js';
import { VariableCard } from './VariableHint.js';
import styles from './Variables.module.css';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value'> & { value: string };

/** Splits text into plain parts and `{{name}}` parts. */
function segments(text: string): { text: string; name?: string }[] {
  const out: { text: string; name?: string }[] = [];
  let last = 0;
  for (const match of text.matchAll(VARIABLE_PATTERN)) {
    if (match.index > last) out.push({ text: text.slice(last, match.index) });
    out.push({ text: match[0], name: match[1]! });
    last = match.index + match[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

/**
 * A text input that highlights `{{variables}}`: green when defined, red when not (FR-ENV-3), with a
 * card on hover showing the value and its scope (FR-ENV-4). A mirror behind the transparent input
 * draws the highlights, so typing, selection and autocomplete stay native.
 */
export function VariableInput({ value, className, onScroll, onMouseMove, onMouseLeave, ...rest }: Props) {
  const view = useVariables();
  const input = useRef<HTMLInputElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ name: string; left: number; top: number }>();
  const parts = value.includes('{{') ? segments(value) : undefined;

  // Keep the mirror scrolled with the input (long URLs scroll sideways).
  useLayoutEffect(() => {
    if (mirror.current && input.current) mirror.current.scrollLeft = input.current.scrollLeft;
  });

  let content: ReactNode = null;
  if (parts) {
    content = parts.map((part, i) =>
      part.name === undefined ? (
        <span key={i}>{part.text}</span>
      ) : (
        <mark
          key={i}
          data-variable={part.name}
          className={describe(part.name, view).kind === 'missing' ? styles.missing : styles.known}
        >
          {part.text}
        </mark>
      ),
    );
  }

  return (
    <span className={styles.wrap}>
      {parts ? (
        <div ref={mirror} className={`${className ?? ''} ${styles.mirror}`} aria-hidden="true">
          {content}
        </div>
      ) : null}
      <input
        {...rest}
        ref={input}
        value={value}
        className={`${className ?? ''} ${parts ? styles.over : ''}`}
        onScroll={(e) => {
          if (mirror.current) mirror.current.scrollLeft = e.currentTarget.scrollLeft;
          onScroll?.(e);
        }}
        onMouseMove={(e) => {
          onMouseMove?.(e);
          const marks = mirror.current?.querySelectorAll<HTMLElement>('mark[data-variable]') ?? [];
          for (const mark of marks) {
            const r = mark.getBoundingClientRect();
            if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
              const name = mark.dataset.variable!;
              if (hover?.name !== name || hover.left !== r.left)
                setHover({ name, left: r.left, top: r.bottom + 6 });
              return;
            }
          }
          if (hover) setHover(undefined);
        }}
        onMouseLeave={(e) => {
          onMouseLeave?.(e);
          setHover(undefined);
        }}
      />
      {hover
        ? createPortal(
            <div className={styles.popover} style={{ left: hover.left, top: hover.top }} role="tooltip">
              <VariableCard
                name={hover.name}
                info={describe(hover.name, view)}
                masked={view.masked?.has(hover.name) ?? false}
              />
            </div>,
            document.body,
          )
        : null}
    </span>
  );
}
