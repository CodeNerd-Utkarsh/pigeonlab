import { X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { containers } from '../workspace/useWorkspace.js';
import type { TreeNode } from '../api/client.js';
import styles from './Workspace.module.css';

interface SaveDialogProps {
  defaultName: string;
  tree: TreeNode[];
  workspaceOpen: boolean;
  onSave: (parent: string, name: string) => Promise<void>;
  onClose: () => void;
}

/** Save a new request into a collection or folder (FR-COL-4). */
export function SaveDialog({ defaultName, tree, workspaceOpen, onSave, onClose }: SaveDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const places = containers(tree);
  const [name, setName] = useState(defaultName);
  const [parent, setParent] = useState(places[0]?.path ?? '');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  // Open as a modal (focus trap, Esc closes). No close on cleanup: in StrictMode that would fire
  // onClose and unmount the dialog straight away; unmounting removes it anyway.
  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await onSave(parent, name.trim());
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog ref={dialog} className={styles.dialog} onClose={onClose} aria-labelledby="save-title">
      <form onSubmit={(e) => void submit(e)}>
        <h2 id="save-title" className={styles.dialogTitle}>
          Save request
        </h2>
        {!workspaceOpen ? (
          <p className={styles.muted}>Open or create a workspace in the Collections panel first.</p>
        ) : places.length === 0 ? (
          <p className={styles.muted}>
            Create a collection in the Collections panel first, with its + button.
          </p>
        ) : (
          <>
            <label className={styles.label} htmlFor="save-name">
              Name
            </label>
            <input
              id="save-name"
              className={styles.input}
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
            <label className={styles.label} htmlFor="save-parent">
              Save to
            </label>
            <select
              id="save-parent"
              className={styles.input}
              value={parent}
              onChange={(e) => setParent(e.target.value)}
            >
              {places.map((p) => (
                <option key={p.path} value={p.path}>
                  {p.label}
                </option>
              ))}
            </select>
          </>
        )}
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
        <div className={styles.dialogActions}>
          <button type="button" className={styles.secondary} onClick={onClose}>
            Cancel
          </button>
          {workspaceOpen && places.length > 0 ? (
            <button type="submit" className={styles.primary} disabled={busy || !name.trim()}>
              Save
            </button>
          ) : null}
        </div>
      </form>
    </dialog>
  );
}

/** Shown when a save found the file changed on disk since it was opened (FR-COL-5). */
export function ConflictBar({
  deleted,
  onOverwrite,
  onReload,
  onDismiss,
}: {
  deleted: boolean;
  onOverwrite: () => void;
  onReload: () => void;
  onDismiss: () => void;
}) {
  return (
    <div className={styles.conflict} role="alert">
      <span>
        {deleted
          ? 'This request was deleted on disk since you opened it.'
          : 'This request changed on disk since you opened it (for example by git pull).'}
      </span>
      <button type="button" className={styles.secondary} onClick={onOverwrite}>
        {deleted ? 'Save it again' : 'Overwrite with mine'}
      </button>
      {deleted ? null : (
        <button type="button" className={styles.secondary} onClick={onReload}>
          Load the disk version
        </button>
      )}
      <button type="button" className={styles.iconButton} aria-label="Dismiss" onClick={onDismiss}>
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}
