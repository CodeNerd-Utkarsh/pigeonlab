import { describe, expect, it } from 'vitest';
import { contrastRatio } from './contrast.js';
import { cssVariables, palettes, themeStylesheet, type Palette, type ThemeName } from './tokens.js';

const backgrounds: (keyof Palette)[] = ['bg', 'surface', 'surfaceSunken', 'surfaceHover'];
/** Text-like colours that must reach 4.5:1 (WCAG 1.4.3, AA normal text) on every background. */
const texts: (keyof Palette)[] = [
  'text',
  'textMuted',
  'textSubtle',
  'accent',
  'success',
  'warning',
  'danger',
];

describe.each(['light', 'dark'] as ThemeName[])('%s theme contrast (WCAG 2.1 AA)', (theme) => {
  const p = palettes[theme];

  for (const fg of texts) {
    for (const bg of backgrounds) {
      it(`${fg} on ${bg} ≥ 4.5`, () => {
        expect(contrastRatio(p[fg], p[bg])).toBeGreaterThanOrEqual(4.5);
      });
    }
  }

  it('accentText on accent ≥ 4.5', () => {
    expect(contrastRatio(p.accentText, p.accent)).toBeGreaterThanOrEqual(4.5);
  });

  it('accent on accentSubtle ≥ 4.5', () => {
    expect(contrastRatio(p.accent, p.accentSubtle)).toBeGreaterThanOrEqual(4.5);
  });

  for (const bg of ['bg', 'surface', 'surfaceSunken'] as const) {
    it(`control borders and focus ring on ${bg} ≥ 3 (WCAG 1.4.11)`, () => {
      expect(contrastRatio(p.borderStrong, p[bg])).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(p.focus, p[bg])).toBeGreaterThanOrEqual(3);
    });
  }
});

describe('contrastRatio', () => {
  it('matches known values', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
  });
});

describe('cssVariables', () => {
  it('defines the same variables for both themes', () => {
    expect(Object.keys(cssVariables('light'))).toEqual(Object.keys(cssVariables('dark')));
  });

  it('names colours in kebab case and units in px', () => {
    const vars = cssVariables('light');
    expect(vars['--color-text-muted']).toBe(palettes.light.textMuted);
    expect(vars['--space-3']).toBe('12px');
    expect(vars['--font-size-base']).toBe('14px');
  });

  it('builds a stylesheet for both themes', () => {
    const css = themeStylesheet();
    expect(css).toContain(":root[data-theme='light']");
    expect(css).toContain(":root[data-theme='dark']");
    expect(css).toContain('color-scheme: dark;');
  });
});
