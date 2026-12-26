import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DEFAULT_LAYOUT } from '../layout/layout.js';
import { AppShell } from './AppShell.js';
import { Logo } from './Logo.js';

/** Server-rendered HTML, without the `<!-- -->` markers React puts between adjacent text nodes. */
function render(overrides: Partial<Parameters<typeof AppShell>[0]> = {}) {
  return renderHtml(
    <AppShell
      layout={DEFAULT_LAYOUT}
      onLayoutChange={() => {}}
      themePreference="system"
      onCycleTheme={() => {}}
      connection="connecting"
      {...overrides}
    />,
  );
}

function renderHtml(element: Parameters<typeof renderToString>[0]) {
  return renderToString(element).replaceAll('<!-- -->', '');
}

describe('AppShell', () => {
  it('has the main landmarks (header, navigation, main, footer)', () => {
    const html = render();
    expect(html).toMatch(/<header/);
    expect(html).toMatch(/<nav[^>]*aria-label="Sidebar"/);
    expect(html).toMatch(/<main/);
    expect(html).toMatch(/<footer/);
  });

  it('has two keyboard-reachable splitters with values', () => {
    const html = render();
    const separators = html.match(/role="separator"[^>]*/g) ?? [];
    expect(separators).toHaveLength(2);
    for (const s of separators) {
      expect(s).toContain('tabindex="0"');
      expect(s).toMatch(/aria-valuenow="[\d.]+"/);
    }
  });

  it('shows the sidebar sections as tabs, with only the first one active', () => {
    const html = render();
    expect(html.match(/role="tab"[^>]*aria-selected="true"/g)?.length).toBe(1); // the sidebar; request tabs are passed in
    expect(html).toContain('Collections');
    expect(html).toContain('History');
    expect(html).toContain('Environments');
  });

  it('reports the server connection and engine version', () => {
    expect(render({ connection: 'connected', engineVersion: '0.0.0' })).toContain('engine 0.0.0');
    expect(render({ connection: 'unreachable' })).toContain('Local server unreachable');
  });

  it('switches the response panel beside the editor', () => {
    expect(render({ layout: { ...DEFAULT_LAYOUT, orientation: 'beside' } })).toContain('Response beside');
  });
});

describe('Logo', () => {
  it('has an accessible name by default and hides itself when decorative', () => {
    expect(renderToString(<Logo />)).toContain('aria-label="PigeonLab"');
    expect(renderToString(<Logo title={null} />)).toContain('aria-hidden="true"');
  });
});
