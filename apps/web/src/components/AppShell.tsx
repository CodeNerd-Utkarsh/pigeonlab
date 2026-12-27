import { CircleHelp, Moon, Sun, SunMoon } from 'lucide-react';
import { useRef, type ReactNode } from 'react';
import { SIDEBAR, SPLIT, clampShare, clampSidebar, type Layout } from '../layout/layout.js';
import type { ThemePreference } from '../theme/theme.js';
import { Logo } from './Logo.js';
import { Sidebar, type SidebarSection } from './Sidebar.js';
import { Splitter } from './Splitter.js';
import styles from './AppShell.module.css';

export type ConnectionState = 'connecting' | 'connected' | 'unreachable';

interface AppShellProps {
  layout: Layout;
  onLayoutChange: (layout: Layout) => void;
  themePreference: ThemePreference;
  onCycleTheme: () => void;
  connection: ConnectionState;
  engineVersion?: string | undefined;
  /** Open request tabs. */
  tabs?: ReactNode;
  /** The request editor. */
  request?: ReactNode;
  /** The response viewer. */
  response?: ReactNode;
  /** Extra controls in the top bar, such as the environment switcher. */
  headerExtra?: ReactNode;
  /** Sidebar sections with real content, such as history. */
  sidebarPanels?: Parameters<typeof Sidebar>[0]['panels'];
  sidebarSection?: SidebarSection;
  onSidebarSection?: (section: SidebarSection) => void;
}

const THEME_LABEL: Record<ThemePreference, string> = { system: 'System', light: 'Light', dark: 'Dark' };
const CONNECTION_LABEL: Record<ConnectionState, string> = {
  connecting: 'Connecting to the local server…',
  connected: 'Connected to the local server',
  unreachable: 'Local server unreachable',
};

/** Top bar, resizable sidebar, request and response panels, and status bar (FR-UI-1). */
const THEME_ICON = { system: SunMoon, light: Sun, dark: Moon } as const;

export function AppShell(props: AppShellProps) {
  const ThemeIcon = THEME_ICON[props.themePreference];
  const { layout, onLayoutChange, themePreference, onCycleTheme, connection, engineVersion } = props;
  const bodyRef = useRef<HTMLDivElement>(null);
  const workRef = useRef<HTMLDivElement>(null);
  const beside = layout.orientation === 'beside';

  const sharePercent = `${Math.round(layout.requestShare * 1000) / 10}%`;

  return (
    <div className={styles.shell} style={{ ['--sidebar-width' as string]: `${layout.sidebarWidth}px` }}>
      <header className={styles.topbar}>
        <div className={styles.brand}>
          <Logo size={22} title={null} />
          <h1 className={styles.wordmark}>PigeonLab</h1>
        </div>
        <div className={styles.topbarActions}>
          {props.headerExtra}
          <a
            className={styles.button}
            href="https://github.com/CodeNerd-Utkarsh/pigeonlab/blob/main/docs/user-guide.md"
            target="_blank"
            rel="noreferrer"
            title="Open the user guide"
          >
            <CircleHelp size={15} aria-hidden="true" />
            Help
          </a>
          <button
            type="button"
            className={styles.button}
            onClick={onCycleTheme}
            aria-label={`Theme: ${THEME_LABEL[themePreference]}. Change theme`}
            title="Change theme"
          >
            <ThemeIcon size={15} aria-hidden="true" />
            {THEME_LABEL[themePreference]}
          </button>
        </div>
      </header>

      <div className={styles.body} ref={bodyRef}>
        <aside className={styles.side} aria-label="Sidebar">
          <Sidebar
            panels={props.sidebarPanels ?? {}}
            {...(props.sidebarSection ? { active: props.sidebarSection } : {})}
            {...(props.onSidebarSection ? { onActiveChange: props.onSidebarSection } : {})}
          />
          <Splitter
            orientation="vertical"
            label="Resize sidebar"
            value={layout.sidebarWidth}
            min={SIDEBAR.min}
            max={SIDEBAR.max}
            step={SIDEBAR.step}
            valueText={`${layout.sidebarWidth} pixels`}
            onChange={(w) => onLayoutChange({ ...layout, sidebarWidth: clampSidebar(w) })}
            valueFromPointer={(x) => x - (bodyRef.current?.getBoundingClientRect().left ?? 0)}
          />
        </aside>

        <main className={`${styles.work} ${beside ? styles.beside : styles.below}`} ref={workRef}>
          <section className={styles.request} style={{ flexBasis: sharePercent }} aria-label="Request">
            {props.tabs}
            {props.request ?? (
              <div className={styles.placeholder}>
                <p className={styles.placeholderTitle}>New request</p>
              </div>
            )}
          </section>

          <Splitter
            orientation={beside ? 'vertical' : 'horizontal'}
            label="Resize request and response panels"
            value={layout.requestShare}
            min={SPLIT.min}
            max={SPLIT.max}
            step={SPLIT.step}
            valueText={`Request panel ${sharePercent}`}
            onChange={(s) => onLayoutChange({ ...layout, requestShare: clampShare(s) })}
            valueFromPointer={(x, y) => {
              const rect = workRef.current?.getBoundingClientRect();
              if (!rect) return layout.requestShare;
              return beside ? (x - rect.left) / rect.width : (y - rect.top) / rect.height;
            }}
          />

          <section className={styles.response} aria-label="Response">
            <div className={styles.panelHeader}>Response</div>
            {props.response}
          </section>
        </main>
      </div>

      <footer className={styles.statusbar}>
        <span className={styles.status} role="status">
          <span className={`${styles.dot} ${styles[connection]}`} aria-hidden="true" />
          {CONNECTION_LABEL[connection]}
          {connection === 'connected' && engineVersion ? (
            <>
              <span aria-hidden="true">·</span>
              <span>engine {engineVersion}</span>
            </>
          ) : null}
        </span>
        <button
          type="button"
          className={styles.linkButton}
          aria-pressed={beside}
          onClick={() => onLayoutChange({ ...layout, orientation: beside ? 'below' : 'beside' })}
        >
          Response {beside ? 'beside' : 'below'}
        </button>
      </footer>
    </div>
  );
}
