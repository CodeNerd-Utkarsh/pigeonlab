import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import styles from './Sidebar.module.css';

export type SidebarSection = 'collections' | 'history' | 'environments';

const SECTIONS: { id: SidebarSection; label: string; empty: string; hint: string }[] = [
  {
    id: 'collections',
    label: 'Collections',
    empty: 'No collections yet',
    hint: 'Save requests into collections to keep them organised.',
  },
  { id: 'history', label: 'History', empty: 'No history yet', hint: 'Requests you send will appear here.' },
  {
    id: 'environments',
    label: 'Environments',
    empty: 'No environments yet',
    hint: 'Use environments to switch variables such as base URLs and tokens.',
  },
];

/** Sidebar with ARIA tabs: arrow keys move between tabs, Home and End jump to the ends. */
export function Sidebar({
  panels = {},
  active: controlled,
  onActiveChange,
}: {
  panels?: Partial<Record<SidebarSection, ReactNode>>;
  /** Set to control the open section, for example from the command palette. */
  active?: SidebarSection;
  onActiveChange?: (section: SidebarSection) => void;
}) {
  const [own, setOwn] = useState<SidebarSection>('collections');
  const active = controlled ?? own;
  const setActive = (section: SidebarSection) => {
    setOwn(section);
    onActiveChange?.(section);
  };
  const baseId = useId();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = SECTIONS.findIndex((s) => s.id === active);
    const last = SECTIONS.length - 1;
    const next =
      event.key === 'ArrowRight'
        ? (index + 1) % SECTIONS.length
        : event.key === 'ArrowLeft'
          ? (index + last) % SECTIONS.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    const section = SECTIONS[next];
    if (!section) return;
    setActive(section.id);
    tabRefs.current[next]?.focus();
  }

  return (
    <nav className={styles.sidebar} aria-label="Sidebar">
      <div role="tablist" aria-label="Sidebar sections" className={styles.tabs} onKeyDown={onKeyDown}>
        {SECTIONS.map((section, i) => (
          <button
            key={section.id}
            ref={(el) => {
              tabRefs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`${baseId}-tab-${section.id}`}
            aria-selected={active === section.id}
            aria-controls={`${baseId}-panel-${section.id}`}
            tabIndex={active === section.id ? 0 : -1}
            className={styles.tab}
            onClick={() => setActive(section.id)}
          >
            {section.label}
          </button>
        ))}
      </div>
      {SECTIONS.map((section) => (
        <div
          key={section.id}
          role="tabpanel"
          id={`${baseId}-panel-${section.id}`}
          aria-labelledby={`${baseId}-tab-${section.id}`}
          hidden={active !== section.id}
          className={panels[section.id] ? styles.panelFull : styles.panel}
        >
          {panels[section.id] ?? (
            <div className={styles.empty}>
              <p className={styles.emptyTitle}>{section.empty}</p>
              <p className={styles.emptyHint}>{section.hint}</p>
            </div>
          )}
        </div>
      ))}
    </nav>
  );
}
