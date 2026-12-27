import { CurlError, parseCurl, type CurlImport } from '@pigeonlab/engine/curl';
import { useState, type FormEvent } from 'react';
import { Modal } from './CollectionDialogs.js';
import styles from './Workspace.module.css';

/** Paste a cURL command to open it as a request (FR-IMP-1). */
export function ImportDialog({
  onImport,
  onClose,
}: {
  onImport: (result: CurlImport) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string>();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    try {
      onImport(parseCurl(text));
      onClose();
    } catch (err) {
      setError(err instanceof CurlError ? err.message : 'Could not read this command.');
    }
  };

  return (
    <Modal title="Import" onClose={onClose} wide>
      <form onSubmit={submit}>
        <div className={styles.dialogBody}>
          <label className={styles.fieldLabel} htmlFor="import-curl">
            cURL command
          </label>
          <textarea
            id="import-curl"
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
            Paste a command from a terminal, the docs, or a browser’s <em>Copy as cURL</em> (bash or cmd). It
            opens in a new tab. Tip: pasting a cURL command into the URL field works too.
          </p>
        </div>
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
        <div className={styles.dialogActions}>
          <button type="button" className={styles.secondary} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className={styles.primary} disabled={!text.trim()}>
            Import
          </button>
        </div>
      </form>
    </Modal>
  );
}
