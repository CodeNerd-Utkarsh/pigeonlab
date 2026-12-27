import { CODE_TARGETS, generateCode, type CodeRequest, type CodeTarget } from '@pigeonlab/engine/codegen';
import { useState } from 'react';
import { CodeEditor } from './CodeEditor.js';
import { Modal } from './CollectionDialogs.js';
import styles from './Workspace.module.css';

const TARGET_KEY = 'pigeonlab.codeTarget';

function savedTarget(): CodeTarget {
  try {
    const saved = localStorage.getItem(TARGET_KEY);
    if (saved && saved in CODE_TARGETS) return saved as CodeTarget;
  } catch {
    // Storage unavailable.
  }
  return 'curl-bash';
}

/** The request as cURL, fetch or Python code, ready to copy (FR-IMP-2). */
export function CodeDialog({
  request,
  secrets,
  onClose,
}: {
  /** Builds the request to export, with or without variables resolved. */
  request: (resolve: boolean) => CodeRequest;
  /** Secret variables the request uses: their values appear in the code when resolved. */
  secrets: string[];
  onClose: () => void;
}) {
  const [target, setTarget] = useState<CodeTarget>(savedTarget);
  const [resolve, setResolve] = useState(true);
  const [copied, setCopied] = useState(false);
  let code: string;
  try {
    code = generateCode(request(resolve), target);
  } catch (err) {
    code = `// ${err instanceof Error ? err.message : 'This request cannot be exported.'}`;
  }

  return (
    <Modal title="Code" onClose={onClose} wide>
      <div className={styles.codeBar}>
        <label className={styles.codeTarget}>
          <span className={styles.fieldLabel}>Language</span>
          <select
            className={styles.input}
            value={target}
            onChange={(e) => {
              const next = e.target.value as CodeTarget;
              setTarget(next);
              setCopied(false);
              try {
                localStorage.setItem(TARGET_KEY, next);
              } catch {
                // Storage unavailable.
              }
            }}
          >
            {(Object.keys(CODE_TARGETS) as CodeTarget[]).map((t) => (
              <option key={t} value={t}>
                {CODE_TARGETS[t]}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={resolve}
            onChange={(e) => {
              setResolve(e.target.checked);
              setCopied(false);
            }}
          />
          Resolve variables
        </label>
        <button
          type="button"
          className={styles.primary}
          onClick={() => {
            void navigator.clipboard.writeText(code).then(() => setCopied(true));
          }}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      {resolve && secrets.length ? (
        <p className={styles.warningText} role="status">
          Contains the value of secret {secrets.map((s) => `{{${s}}}`).join(', ')}. Take care where you paste
          it.
        </p>
      ) : null}
      <div className={styles.codeView}>
        <CodeEditor label="Generated code" language="text" value={code} readOnly />
      </div>
      <p className={styles.muted}>
        File contents are not included: the code names each file for you to point at. Inherited auth and
        headers are included.
      </p>
    </Modal>
  );
}
