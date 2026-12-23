import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LAYOUT,
  SIDEBAR,
  SPLIT,
  clampShare,
  clampSidebar,
  keyToValue,
  parseLayout,
} from './layout.js';

describe('layout limits', () => {
  it('clamps the sidebar width and the split', () => {
    expect(clampSidebar(50)).toBe(SIDEBAR.min);
    expect(clampSidebar(9999)).toBe(SIDEBAR.max);
    expect(clampSidebar(300.4)).toBe(300);
    expect(clampShare(0)).toBe(SPLIT.min);
    expect(clampShare(1)).toBe(SPLIT.max);
  });

  it('fits a 1024 px window with the widest sidebar (NFR-UI)', () => {
    expect(1024 - SIDEBAR.max).toBeGreaterThanOrEqual(500);
  });
});

describe('parseLayout', () => {
  it('returns the default for empty, invalid or non-object input', () => {
    expect(parseLayout(null)).toEqual(DEFAULT_LAYOUT);
    expect(parseLayout('{not json')).toEqual(DEFAULT_LAYOUT);
    expect(parseLayout('42')).toEqual(DEFAULT_LAYOUT);
  });

  it('keeps valid fields, clamps numbers and drops bad ones', () => {
    expect(
      parseLayout(JSON.stringify({ sidebarWidth: 10, requestShare: 0.6, orientation: 'beside' })),
    ).toEqual({
      sidebarWidth: SIDEBAR.min,
      requestShare: 0.6,
      orientation: 'beside',
    });
    expect(parseLayout(JSON.stringify({ sidebarWidth: 'wide', orientation: 'diagonal' }))).toEqual(
      DEFAULT_LAYOUT,
    );
  });
});

describe('keyToValue', () => {
  const limits = { min: 0, max: 100, step: 10 };
  it('steps with arrows and jumps with Home/End', () => {
    expect(keyToValue('ArrowRight', 50, limits)).toBe(60);
    expect(keyToValue('ArrowUp', 50, limits)).toBe(40);
    expect(keyToValue('ArrowLeft', 5, limits)).toBe(0);
    expect(keyToValue('Home', 50, limits)).toBe(0);
    expect(keyToValue('End', 50, limits)).toBe(100);
    expect(keyToValue('a', 50, limits)).toBeNull();
  });
});
