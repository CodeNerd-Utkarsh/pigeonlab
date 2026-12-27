import { CurlError, parseCurl, type CurlImport } from '@pigeonlab/engine/curl';
import { BUNDLE_SUFFIX } from '@pigeonlab/engine/workspace';
import { useState, type FormEvent } from 'react';
import { Modal } from './CollectionDialogs.js';
import styles from './Workspace.module.css';

type Kind = 'curl' | 'bundle';

interface ImportDialogProps {
  /** A parsed cURL command, to open as a request (FR-IMP-1). */
  onImport: (result: CurlImport) => void;
  /** Adds a collection bundle to the open workspace (FR-IMP-3); resolves to a summary for the user. */
  onBundle?: (bundle: unknown) => Promise<string>;
  /** The open workspace's name; collections can only be imported into one. */
  workspaceName?: string;
  onClose: () => void;
}

/** Import a cURL command or a collection bundle. */
export function ImportDialog({ onImport, onBundle, workspaceName, onClose }: ImportDialogProps) {
  const [kind, setKind] = useState<Kind>('curl');
  const [text, setText] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string>();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(undefined);
    if (kind === 'curl') {
      try {
        onImport(parseCurl(text));
        onClose();
      } catch (err) {
        setError(err instanceof CurlError ? err.message : 'Could not read this command.');
      }
      return;
    }
    if (!onBundle) return;
    let bundle: unknown;
    try {
      bundle = JSON.parse(text);
    } catch {
      setError('This is not valid JSON. Choose a file exported from PigeonLab.');
      return;
    }
    setBusy(true);
    try {
      setDone(await onBundle(bundle));
      setText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not import the collection.');
    } finally {
      setBusy(false);
    }
  };

  const switchTo = (next: Kind) => {
    setKind(next);
    setText('');
    setError(undefined);
    setDone(undefined);
  };

  return (
    <Modal title="Import" onClose={onClose} wide>
      <div className={styles.dialogTabs} role="tablist" aria-label="What to import">
        {(['curl', 'bundle'] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={kind === k}
            className={styles.dialogTab}
            onClick={() => switchTo(k)}
          >
            {k === 'curl' ? 'cURL command' : 'Collection'}
          </button>
        ))}
      </div>
      <form onSubmit={(e) => void submit(e)}>
        <div className={styles.dialogBody}>
          {kind === 'curl' ? (
            <>
              <label className={styles.fieldLabel} htmlFor="import-text">
                cURL command
              </label>
              <textarea
                id="import-text"
                className={styles.importText}
                value={text}
                autoFocus
                spellCheck={false}
                placeholder={"curl 'https://api.example.com/v1/items' \\\n  -H 'Authorization: Bearer …'"}
                onChange={(e) => {
                  setText(e.target.value);
                  setError(undefined);
                }}
              />
              <p className={styles.muted}>
                Paste a command from a terminal, the docs, or a browser’s <em>Copy as cURL</em> (bash or cmd).
                It opens in a new tab. Tip: pasting a cURL command into the URL field works too.
              </p>
            </>
          ) : !workspaceName ? (
            <p className={styles.muted}>
              Open a workspace first (Collections panel): an imported collection is saved into it as files.
            </p>
          ) : (
            <>
              <label className={styles.fieldLabel} htmlFor="import-file">
                Collection file (<code>{BUNDLE_SUFFIX}</code>)
              </label>
              <input
                id="import-file"
                type="file"
                accept=".json,application/json"
                className={styles.fileInput}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  setDone(undefined);
                  setError(undefined);
                  if (file) void file.text().then(setText);
                }}
              />
              <label className={styles.fieldLabel} htmlFor="import-text">
                Or paste its contents
              </label>
              <textarea
                id="import-text"
                className={styles.importText}
                value={text}
                spellCheck={false}
                placeholder={'{ "pigeonlab": 1, "type": "bundle", … }'}
                onChange={(e) => {
                  setText(e.target.value);
                  setError(undefined);
                  setDone(undefined);
                }}
              />
              <p className={styles.muted}>
                Adds the collection to <strong>{workspaceName}</strong> as a new collection, with its folders,
                requests, auth, headers and variables. A collection with the same name is kept: the new one
                gets a number.
              </p>
            </>
          )}
        </div>
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
        {done ? (
          <p className={styles.success} role="status">
            {done}
          </p>
        ) : null}
        <div className={styles.dialogActions}>
          <button type="button" className={styles.secondary} onClick={onClose}>
            {done ? 'Close' : 'Cancel'}
          </button>
          <button
            type="submit"
            className={styles.primary}
            disabled={!text.trim() || busy || (kind === 'bundle' && !workspaceName)}
          >
            {busy ? 'Importing…' : 'Import'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
