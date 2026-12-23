import { describe, expect, it } from 'vitest';
import { loadPreference, nextPreference, parsePreference, resolveTheme, savePreference } from './theme.js';

describe('theme preference', () => {
  it('follows the OS when set to system', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
  });

  it('parses unknown values as system', () => {
    expect(parsePreference('dark')).toBe('dark');
    expect(parsePreference('purple')).toBe('system');
    expect(parsePreference(null)).toBe('system');
  });

  it('cycles system → light → dark → system', () => {
    expect(nextPreference('system')).toBe('light');
    expect(nextPreference('light')).toBe('dark');
    expect(nextPreference('dark')).toBe('system');
  });

  it('round-trips through storage and survives storage errors', () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => map.set(k, v),
    };
    savePreference(storage, 'dark');
    expect(loadPreference(storage)).toBe('dark');

    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    expect(loadPreference(broken)).toBe('system');
    expect(() => savePreference(broken, 'light')).not.toThrow();
  });
});
