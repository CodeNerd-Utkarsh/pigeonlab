import type { ThemeName } from './tokens.js';

/** What the user picked. `system` follows the OS setting (FR-UI-2). */
export type ThemePreference = 'system' | ThemeName;

export const THEME_PREFERENCES: readonly ThemePreference[] = ['system', 'light', 'dark'];
const STORAGE_KEY = 'pigeonlab.theme';

export function resolveTheme(preference: ThemePreference, systemPrefersDark: boolean): ThemeName {
  if (preference === 'system') return systemPrefersDark ? 'dark' : 'light';
  return preference;
}

export function parsePreference(value: string | null | undefined): ThemePreference {
  return value === 'light' || value === 'dark' ? value : 'system';
}

export function nextPreference(current: ThemePreference): ThemePreference {
  const i = THEME_PREFERENCES.indexOf(current);
  return THEME_PREFERENCES[(i + 1) % THEME_PREFERENCES.length] ?? 'system';
}

export function loadPreference(storage: Pick<Storage, 'getItem'> | undefined): ThemePreference {
  try {
    return parsePreference(storage?.getItem(STORAGE_KEY));
  } catch {
    return 'system';
  }
}

export function savePreference(storage: Pick<Storage, 'setItem'> | undefined, value: ThemePreference): void {
  try {
    storage?.setItem(STORAGE_KEY, value);
  } catch {
    // Storage can be unavailable (private mode, quota). The choice just isn't remembered.
  }
}
