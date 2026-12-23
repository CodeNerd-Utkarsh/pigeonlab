/**
 * PigeonLab design tokens: the single source of truth for colour, type, spacing and shape (NFR-UI).
 * CSS custom properties are generated from these at startup (see `cssVariables`), and the contrast
 * test checks the same values, so the two can never drift apart.
 */

export type ThemeName = 'light' | 'dark';

export interface Palette {
  /** App background. */
  bg: string;
  /** Panels and cards. */
  surface: string;
  /** Inset areas: inputs, code, sunken panels. */
  surfaceSunken: string;
  /** Hover and selected rows. */
  surfaceHover: string;
  /** Hairline dividers between panels. */
  border: string;
  /** Borders of controls (inputs, buttons): must meet 3:1 against `surface` (WCAG 1.4.11). */
  borderStrong: string;
  text: string;
  textMuted: string;
  textSubtle: string;
  /** Brand accent: links, primary buttons, focus. Pigeon-neck teal. */
  accent: string;
  /** Text on an `accent` background. */
  accentText: string;
  accentSubtle: string;
  /** Secondary brand colour: the violet sheen on a pigeon's neck. */
  sheen: string;
  focus: string;
  success: string;
  warning: string;
  danger: string;
}

export const palettes: Record<ThemeName, Palette> = {
  light: {
    bg: '#f6f7f9',
    surface: '#ffffff',
    surfaceSunken: '#eef1f4',
    surfaceHover: '#e9edf1',
    border: '#dfe3e8',
    borderStrong: '#7a838e',
    text: '#1a1e23',
    textMuted: '#4e5864',
    textSubtle: '#626c78',
    accent: '#0a7468',
    accentText: '#ffffff',
    accentSubtle: '#e1f3f0',
    sheen: '#6a4bc4',
    focus: '#0a7468',
    success: '#17733a',
    warning: '#8a5d00',
    danger: '#b8281b',
  },
  dark: {
    bg: '#0e1115',
    surface: '#151920',
    surfaceSunken: '#0b0d11',
    surfaceHover: '#1d232b',
    border: '#272d36',
    borderStrong: '#5d6773',
    text: '#e6e9ed',
    textMuted: '#a7b0bb',
    textSubtle: '#8e98a4',
    accent: '#3cc6b6',
    accentText: '#03201c',
    accentSubtle: '#0f2e2a',
    sheen: '#a890ff',
    focus: '#3cc6b6',
    success: '#4cc471',
    warning: '#dcaa2a',
    danger: '#ff7468',
  },
};

/** Type scale in px. 14 is body text; 13 is dense UI (tables, tabs). */
export const fontSize = { xs: 11, sm: 12, md: 13, base: 14, lg: 16, xl: 20, xxl: 24 } as const;

export const fontWeight = { regular: 400, medium: 500, semibold: 600 } as const;

/** System fonts only: no web fonts, so the UI makes no outbound requests (FR-SRV-5). */
export const fontFamily = {
  sans: 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  mono: 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace',
} as const;

/** 4 px spacing grid. */
export const space = { 0: 0, 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32, 10: 40 } as const;

export const radius = { sm: 4, md: 6, lg: 10, pill: 999 } as const;

export const motion = { fast: '120ms', base: '180ms' } as const;

function kebab(name: string): string {
  return name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
}

/** CSS custom properties for one theme, e.g. `--color-text-muted`, `--space-3`, `--font-size-md`. */
export function cssVariables(theme: ThemeName): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const [name, value] of Object.entries(palettes[theme])) vars[`--color-${kebab(name)}`] = value;
  for (const [name, value] of Object.entries(fontSize)) vars[`--font-size-${name}`] = `${value}px`;
  for (const [name, value] of Object.entries(fontWeight)) vars[`--font-weight-${name}`] = String(value);
  for (const [name, value] of Object.entries(fontFamily)) vars[`--font-${name}`] = value;
  for (const [name, value] of Object.entries(space)) vars[`--space-${name}`] = `${value}px`;
  for (const [name, value] of Object.entries(radius)) vars[`--radius-${name}`] = `${value}px`;
  for (const [name, value] of Object.entries(motion)) vars[`--motion-${name}`] = value;
  return vars;
}

/** A stylesheet defining every token for both themes, keyed on `data-theme` on `<html>`. */
export function themeStylesheet(): string {
  return (['light', 'dark'] as const)
    .map((theme) => {
      const body = Object.entries(cssVariables(theme))
        .map(([name, value]) => `  ${name}: ${value};`)
        .join('\n');
      return `:root[data-theme='${theme}'] {\n  color-scheme: ${theme};\n${body}\n}`;
    })
    .join('\n\n');
}
