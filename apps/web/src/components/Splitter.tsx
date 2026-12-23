import type { KeyboardEvent, PointerEvent } from 'react';
import { keyToValue } from '../layout/layout.js';
import styles from './Splitter.module.css';

interface SplitterProps {
  /** `vertical` separates side-by-side panels (drag left/right). */
  orientation: 'vertical' | 'horizontal';
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  /** Text for screen readers, e.g. "280 pixels". */
  valueText: string;
  onChange: (value: number) => void;
  /** Called while dragging with the pointer position; returns the new value. */
  valueFromPointer: (clientX: number, clientY: number) => number;
}

/** A resizable divider: drag with a pointer, or focus it and use the arrow keys, Home and End. */
export function Splitter(props: SplitterProps) {
  const { orientation, label, value, min, max, step, valueText, onChange, valueFromPointer } = props;

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    const move = (e: globalThis.PointerEvent) => onChange(valueFromPointer(e.clientX, e.clientY));
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const next = keyToValue(event.key, value, { min, max, step });
    if (next === null) return;
    event.preventDefault();
    onChange(next);
  }

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={orientation}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(value * 100) / 100}
      aria-valuetext={valueText}
      className={`${styles.splitter} ${orientation === 'vertical' ? styles.vertical : styles.horizontal}`}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
    />
  );
}
