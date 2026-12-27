import { Plus, X } from 'lucide-react';
import { tabTitle, type RequestDraft } from '../request/model.js';
import styles from './Editor.module.css';

interface RequestTabsProps {
  drafts: RequestDraft[];
  activeId: string;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onNew: () => void;
  /** Opens the import dialog (FR-IMP-1). */
  onImport?: () => void;
}

/** Open requests as tabs, with a dot for unsaved changes (FR-REQ-8). */
export function RequestTabs({ drafts, activeId, onSelect, onClose, onNew, onImport }: RequestTabsProps) {
  return (
    <div className={styles.tabbar}>
      <div className={styles.tabs} role="list" aria-label="Open requests">
        {drafts.map((draft) => {
          const title = tabTitle(draft);
          const selected = draft.id === activeId;
          return (
            <div
              key={draft.id}
              role="listitem"
              className={`${styles.tab} ${selected ? styles.tabActive : ''}`}
            >
              <button
                type="button"
                aria-current={selected ? 'page' : undefined}
                className={styles.tabButton}
                onClick={() => onSelect(draft.id)}
                onAuxClick={(e) => {
                  if (e.button === 1) onClose(draft.id); // middle click closes
                }}
                title={draft.url || title}
              >
                <span className={styles.tabMethod} data-method={draft.method}>
                  {draft.method || '?'}
                </span>
                <span className={styles.tabTitle}>{title}</span>
                {draft.dirty ? (
                  <span className={styles.dirty} aria-label="Unsaved changes" title="Unsaved changes" />
                ) : null}
              </button>
              <button
                type="button"
                className={styles.tabClose}
                aria-label={`Close ${title}`}
                title="Close"
                onClick={() => onClose(draft.id)}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
      <button
        type="button"
        className={styles.newTab}
        onClick={onNew}
        aria-label="New request"
        title="New request"
      >
        <Plus size={16} aria-hidden="true" />
      </button>
      {onImport ? (
        <button
          type="button"
          className={styles.importButton}
          onClick={onImport}
          title="Import a cURL command or a collection"
        >
          Import
        </button>
      ) : null}
    </div>
  );
}
