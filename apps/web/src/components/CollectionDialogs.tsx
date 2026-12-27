import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { Container } from '@pigeonlab/engine/workspace';
import { ApiError, workspaces, type TreeNode } from '../api/client.js';
import { authStateFrom, pairsFromRows, rowsFromPairs, storedAuthFrom, type Row } from '../request/model.js';
import { containers } from '../workspace/useWorkspace.js';
import { AuthEditor } from './AuthSettings.js';
import { KeyValueTable } from './KeyValueTable.js';
import styles from './Workspace.module.css';

const HEADER_HINTS = [
  'Accept',
  'Authorization',
  'Content-Type',
  'User-Agent',
  'X-API-Key',
  'X-Request-Id',
] as const;

/** A modal `<dialog>`: focus is trapped, Esc closes, the page behind is inert. */
export function Modal({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // No close() on cleanup: in StrictMode it would fire onClose and unmount the dialog at once.
  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide ? `${styles.dialog} ${styles.dialogWide}` : styles.dialog}
      onClose={onClose}
      aria-labelledby={titleId}
    >
      <h2 id={titleId} className={styles.dialogTitle}>
        {title}
      </h2>
      {children}
    </dialog>
  );
}

const countRequests = (node: TreeNode): number =>
  node.type === 'request' ? 1 : (node.children ?? []).reduce((sum, child) => sum + countRequests(child), 0);

/** Confirms a delete, saying how many requests go with it (FR-COL-2). */
export function DeleteDialog({
  node,
  onConfirm,
  onClose,
}: {
  node: TreeNode;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const count = countRequests(node);
  const what = node.type === 'request' ? 'request' : node.type;
  return (
    <Modal title={`Delete ${what}?`} onClose={onClose}>
      <p className={styles.muted}>
        <strong>{node.name}</strong>
        {node.type === 'request'
          ? ' will be deleted from disk.'
          : count > 0
            ? ` and the ${count} request${count === 1 ? '' : 's'} inside it will be deleted from disk.`
            : ' will be deleted from disk.'}{' '}
        If the workspace is in git, you can get it back from there.
      </p>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      <div className={styles.dialogActions}>
        <button type="button" className={styles.secondary} onClick={onClose} autoFocus>
          Cancel
        </button>
        <button
          type="button"
          className={styles.danger}
          disabled={busy}
          onClick={() => {
            setBusy(true);
            onConfirm().then(onClose, (err: unknown) => {
              setBusy(false);
              setError(err instanceof Error ? err.message : 'Could not delete.');
            });
          }}
        >
          Delete
        </button>
      </div>
    </Modal>
  );
}

/** Picks a new collection or folder for a request or folder: the keyboard way to drag and drop. */
export function MoveDialog({
  node,
  tree,
  onMove,
  onClose,
}: {
  node: TreeNode;
  tree: TreeNode[];
  onMove: (parent: string) => Promise<void>;
  onClose: () => void;
}) {
  const currentParent = node.path.split('/').slice(0, -1).join('/');
  const places = containers(tree).filter(
    (p) => p.path !== currentParent && p.path !== node.path && !p.path.startsWith(`${node.path}/`),
  );
  const [parent, setParent] = useState(places[0]?.path ?? '');
  const [error, setError] = useState<string>();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onMove(parent).then(onClose, (err: unknown) =>
      setError(err instanceof Error ? err.message : 'Could not move.'),
    );
  };
  return (
    <Modal title={`Move “${node.name}”`} onClose={onClose}>
      <form onSubmit={submit}>
        {places.length === 0 ? (
          <p className={styles.muted}>
            There is nowhere else to move it. Create another collection or folder first.
          </p>
        ) : (
          <>
            <label className={styles.label} htmlFor="move-to">
              Move to
            </label>
            <select
              id="move-to"
              className={styles.input}
              value={parent}
              onChange={(e) => setParent(e.target.value)}
              autoFocus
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
          {places.length > 0 ? (
            <button type="submit" className={styles.primary}>
              Move
            </button>
          ) : null}
        </div>
      </form>
    </Modal>
  );
}

const countLabel = (rows: Row[]) => {
  const n = rows.filter((r) => r.name.trim()).length;
  return n ? ` ${n}` : '';
};

const metaPathOf = (node: TreeNode) =>
  `${node.path}/${node.type === 'collection' ? 'collection.json' : 'folder.json'}`;

/** Auth and headers for a collection or folder, inherited by every request inside (FR-COL-3). */
export function ContainerSettingsDialog({
  workspaceId,
  node,
  onSaved,
  onClose,
}: {
  workspaceId: string;
  node: TreeNode;
  onSaved: (fingerprint: string) => void;
  onClose: () => void;
}) {
  const isCollection = node.type === 'collection';
  const [loaded, setLoaded] = useState<{ revision: string | null; data: Container & { type: string } }>();
  const [auth, setAuth] = useState(() => authStateFrom(undefined, isCollection ? 'none' : 'inherit'));
  const [headers, setHeaders] = useState<Row[]>([]);
  const [variables, setVariables] = useState<Row[]>([]);
  const [tab, setTab] = useState<'auth' | 'headers' | 'variables'>('auth');
  const [error, setError] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    workspaces.read<Container & { type: string }>(workspaceId, metaPathOf(node)).then(
      (file) => {
        if (cancelled) return;
        setLoaded({ revision: file.revision, data: file.data });
        setAuth(authStateFrom(file.data.auth, isCollection ? 'none' : 'inherit'));
        setHeaders(rowsFromPairs(file.data.headers));
        setVariables(rowsFromPairs(file.data.variables));
      },
      (err: unknown) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.code === 'NOT_FOUND' && !isCollection) {
          // A plain folder with no folder.json yet: it is written on save.
          setLoaded({ revision: null, data: { pigeonlab: 1, type: 'folder', name: node.name } });
        } else {
          setError(err instanceof Error ? err.message : 'Could not read the settings.');
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [workspaceId, node, isCollection]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!loaded) return;
    const { auth: _oldAuth, headers: _oldHeaders, variables: _oldVariables, ...rest } = loaded.data;
    const stored = storedAuthFrom(auth);
    const kept = pairsFromRows(headers);
    const vars = pairsFromRows(variables);
    const data = {
      ...rest,
      ...(stored && !(isCollection && stored.type === 'none') ? { auth: stored } : {}),
      ...(kept.length ? { headers: kept } : {}),
      ...(vars.length ? { variables: vars } : {}),
    };
    try {
      const result = await workspaces.write(workspaceId, metaPathOf(node), data, loaded.revision);
      onSaved(result.fingerprint);
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiError && err.code === 'CONFLICT'
          ? 'These settings changed on disk while you were editing. Close and open them again.'
          : err instanceof Error
            ? err.message
            : 'Could not save.',
      );
    }
  };

  return (
    <Modal title={`${node.name}: auth and headers`} onClose={onClose} wide>
      <p className={styles.muted}>
        Every request in this {node.type} uses these auth, headers and variables unless it sets its own.
        {isCollection ? '' : ' Folders inherit from the folders and collection around them.'}
      </p>
      <form onSubmit={(e) => void save(e)}>
        <div className={styles.dialogTabs} role="tablist" aria-label="Settings">
          {(['auth', 'headers', 'variables'] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              className={styles.dialogTab}
              onClick={() => setTab(t)}
            >
              {t === 'auth'
                ? 'Auth'
                : `${t === 'headers' ? 'Headers' : 'Variables'}${countLabel(t === 'headers' ? headers : variables)}`}
            </button>
          ))}
        </div>
        <div className={styles.dialogBody}>
          {!loaded && !error ? <p className={styles.muted}>Loading…</p> : null}
          {loaded && tab === 'auth' ? (
            <AuthEditor
              auth={auth}
              onChange={setAuth}
              allowInherit={!isCollection}
              parentLabel={`this ${node.type}`}
            />
          ) : null}
          {loaded && tab === 'variables' ? (
            <KeyValueTable
              label={`${node.name} variables`}
              rows={variables}
              create={(row) => row}
              onChange={setVariables}
            />
          ) : null}
          {loaded && tab === 'headers' ? (
            <KeyValueTable
              label={`${node.name} headers`}
              rows={headers}
              create={(row) => row}
              onChange={setHeaders}
              nameSuggestions={HEADER_HINTS}
            />
          ) : null}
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
          <button type="submit" className={styles.primary} disabled={!loaded}>
            Save
          </button>
        </div>
      </form>
    </Modal>
  );
}

/**
 * Edits the variables of an environment file or of the workspace (globals) (FR-ENV-1, FR-ENV-2).
 * Everything else in the file is kept as is.
 */
export function VariablesDialog({
  workspaceId,
  path,
  title,
  description,
  onSaved,
  onClose,
}: {
  workspaceId: string;
  path: string;
  title: string;
  description: string;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [loaded, setLoaded] = useState<{ revision: string; data: Record<string, unknown> }>();
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    workspaces
      .read<{ variables?: { name: string; value: string; enabled?: boolean }[] } & Record<string, unknown>>(
        workspaceId,
        path,
      )
      .then(
        (file) => {
          if (cancelled) return;
          setLoaded({ revision: file.revision, data: file.data });
          setRows(rowsFromPairs(file.data.variables));
        },
        (err: unknown) => {
          if (!cancelled) setError(err instanceof Error ? err.message : 'Could not read the variables.');
        },
      );
    return () => {
      cancelled = true;
    };
  }, [workspaceId, path]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!loaded) return;
    try {
      await workspaces.write(
        workspaceId,
        path,
        { ...loaded.data, variables: pairsFromRows(rows) },
        loaded.revision,
      );
      onSaved();
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiError && err.code === 'CONFLICT'
          ? 'These variables changed on disk while you were editing. Close and open them again.'
          : err instanceof Error
            ? err.message
            : 'Could not save.',
      );
    }
  };

  return (
    <Modal title={title} onClose={onClose} wide>
      <p className={styles.muted}>{description}</p>
      <form onSubmit={(e) => void save(e)}>
        <div className={styles.dialogBody}>
          {loaded ? (
            <>
              <KeyValueTable
                label={`${title} variables`}
                rows={rows}
                create={(row) => row}
                onChange={setRows}
                renderExtra={(row, update) =>
                  row.name.trim() || row.secret ? (
                    <button
                      type="button"
                      className={row.secret ? styles.secretOn : styles.secretOff}
                      aria-pressed={row.secret === true}
                      aria-label={
                        row.secret ? `${row.name} is secret. Make it plain` : `Make ${row.name} secret`
                      }
                      title={
                        row.secret
                          ? 'Secret: masked, and kept in .pigeonlab/ (git-ignored, only you can read it)'
                          : 'Make secret'
                      }
                      onClick={() => update({ secret: !row.secret })}
                    >
                      {row.secret ? 'Secret' : 'Plain'}
                    </button>
                  ) : null
                }
                renderValue={(row, update) =>
                  row.secret ? (
                    <input
                      className={styles.input}
                      type="password"
                      value={row.value}
                      autoComplete="off"
                      aria-label="Value"
                      placeholder="Secret value"
                      onChange={(e) => update({ value: e.target.value })}
                    />
                  ) : (
                    <input
                      className={styles.input}
                      value={row.value}
                      spellCheck={false}
                      aria-label="Value"
                      placeholder="Value"
                      onChange={(e) => update({ value: e.target.value })}
                    />
                  )
                }
              />
              <p className={styles.muted}>
                Secret values are masked and saved only in this workspace’s <code>.pigeonlab/</code> folder,
                which git ignores and only you can read. Teammates see the name and set their own value.
              </p>
            </>
          ) : !error ? (
            <p className={styles.muted}>Loading…</p>
          ) : null}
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
          <button type="submit" className={styles.primary} disabled={!loaded}>
            Save
          </button>
        </div>
      </form>
    </Modal>
  );
}
