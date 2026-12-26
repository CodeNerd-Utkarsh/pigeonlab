import { useState, type FormEvent } from 'react';
import { ApiError, workspaces, type TreeNode } from '../api/client.js';
import type { WorkspaceApi } from '../workspace/useWorkspace.js';
import styles from './Workspace.module.css';

interface CollectionsPanelProps {
  workspace: WorkspaceApi;
  onOpenRequest: (path: string) => void;
  /** Path of the request in the active tab, to highlight it. */
  activePath: string | undefined;
}

const message = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong.');

function OpenWorkspace({ workspace }: { workspace: WorkspaceApi }) {
  const [path, setPath] = useState('');
  const [error, setError] = useState<{ text: string; canCreate: boolean }>();
  const [busy, setBusy] = useState(false);
  const value = path || workspace.suggestedPath;

  const run = async (target: string, create: boolean) => {
    setBusy(true);
    setError(undefined);
    try {
      await workspace.open(target, create);
    } catch (err) {
      const code = err instanceof ApiError ? err.code : '';
      setError({ text: message(err), canCreate: !create && code === 'NOT_A_WORKSPACE' });
    } finally {
      setBusy(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(value.trim(), false);
  };

  return (
    <div className={styles.openForm}>
      <p className={styles.lead}>
        A workspace is a folder of plain JSON files: one per request, easy to keep in git.
      </p>
      <form onSubmit={submit}>
        <label className={styles.label} htmlFor="workspace-path">
          Workspace folder
        </label>
        <input
          id="workspace-path"
          className={styles.input}
          value={value}
          onChange={(e) => setPath(e.target.value)}
          spellCheck={false}
          placeholder="/Users/you/PigeonLab"
        />
        <div className={styles.row}>
          <button type="submit" className={styles.primary} disabled={busy || !value.trim()}>
            Open
          </button>
          <button
            type="button"
            className={styles.secondary}
            disabled={busy || !value.trim()}
            onClick={() => void run(value.trim(), true)}
          >
            Create new
          </button>
        </div>
      </form>
      {error ? (
        <div className={styles.error} role="alert">
          {error.text}
          {error.canCreate ? (
            <button type="button" className={styles.link} onClick={() => void run(value.trim(), true)}>
              Create a workspace here
            </button>
          ) : null}
        </div>
      ) : null}
      {workspace.recent.length > 0 ? (
        <section aria-label="Recent workspaces" className={styles.recent}>
          <h3 className={styles.heading}>Recent</h3>
          <ul>
            {workspace.recent.map((r) => (
              <li key={r.path} className={styles.recentItem}>
                <button
                  type="button"
                  className={styles.recentOpen}
                  onClick={() => void run(r.path, false)}
                  title={r.path}
                >
                  <span className={styles.recentName}>{r.name}</span>
                  <span className={styles.recentPath}>{r.path}</span>
                </button>
                <button
                  type="button"
                  className={styles.iconButton}
                  aria-label={`Remove ${r.name} from recent`}
                  title="Remove from recent"
                  onClick={() => void workspace.forget(r.path).then(workspace.refreshRecent)}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function Tree({
  nodes,
  depth,
  expanded,
  toggle,
  onOpenRequest,
  activePath,
}: {
  nodes: TreeNode[];
  depth: number;
  expanded: Set<string>;
  toggle: (path: string) => void;
  onOpenRequest: (path: string) => void;
  activePath: string | undefined;
}) {
  return (
    <ul
      role={depth === 0 ? 'tree' : 'group'}
      aria-label={depth === 0 ? 'Collections' : undefined}
      className={styles.tree}
    >
      {nodes.map((node) => {
        const pad = { paddingLeft: `${8 + depth * 14}px` };
        if (node.type === 'request') {
          return (
            <li key={node.path} role="treeitem" aria-selected={node.path === activePath}>
              <button
                type="button"
                className={styles.node}
                style={pad}
                onClick={() => onOpenRequest(node.path)}
                title={node.error ?? node.path}
              >
                <span className={styles.method} data-method={node.method}>
                  {node.error ? '!' : node.method}
                </span>
                <span className={node.error ? styles.broken : styles.nodeName}>{node.name}</span>
              </button>
            </li>
          );
        }
        const open = expanded.has(node.path);
        return (
          <li key={node.path} role="treeitem" aria-expanded={open} aria-selected={false}>
            <button
              type="button"
              className={styles.node}
              style={pad}
              onClick={() => toggle(node.path)}
              title={node.error ?? node.path}
            >
              <span className={styles.chevron} aria-hidden="true">
                {open ? '▾' : '▸'}
              </span>
              <span className={node.type === 'collection' ? styles.collectionName : styles.nodeName}>
                {node.name}
              </span>
              {node.children?.length ? <span className={styles.count}>{node.children.length}</span> : null}
            </button>
            {open && node.children?.length ? (
              <Tree
                nodes={node.children}
                depth={depth + 1}
                expanded={expanded}
                toggle={toggle}
                onOpenRequest={onOpenRequest}
                activePath={activePath}
              />
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/** The Collections sidebar: open or create a workspace, then browse it (FR-COL-1, FR-COL-5). */
export function CollectionsPanel({ workspace, onOpenRequest, activePath }: CollectionsPanelProps) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState<string>();

  if (workspace.loading) return <p className={styles.muted}>Loading…</p>;
  const info = workspace.info;
  if (!info) return <OpenWorkspace workspace={workspace} />;

  // Collections and folders start open; remember the ones the user closes.
  const expanded = new Set<string>();
  const walk = (nodes: TreeNode[]) =>
    nodes.forEach((n) => {
      if (n.type !== 'request' && !collapsed.has(n.path)) expanded.add(n.path);
      if (n.children) walk(n.children);
    });
  walk(workspace.tree);
  const toggle = (path: string) =>
    setCollapsed((c) => {
      const next = new Set(c);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });

  const createCollection = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    try {
      await workspace.mutate(() => workspaces.create(info.id, 'collection', '', name.trim()));
      setName('');
      setNaming(false);
      setError(undefined);
    } catch (err) {
      setError(message(err));
    }
  };

  return (
    <div className={styles.panel}>
      <div className={styles.header}>
        <span className={styles.workspaceName} title={info.path}>
          {info.name}
        </span>
        <button
          type="button"
          className={styles.iconButton}
          aria-label="New collection"
          title="New collection"
          onClick={() => setNaming(true)}
        >
          +
        </button>
        <button
          type="button"
          className={styles.textButton}
          onClick={() => void workspace.close()}
          title="Close this workspace"
        >
          Switch
        </button>
      </div>
      {workspace.changedOnDisk ? (
        <div className={styles.banner} role="status">
          Files changed on disk.
          <button type="button" className={styles.link} onClick={() => void workspace.reload(info.id)}>
            Reload
          </button>
        </div>
      ) : null}
      {naming ? (
        <form className={styles.newForm} onSubmit={(e) => void createCollection(e)}>
          <input
            className={styles.input}
            autoFocus
            aria-label="Collection name"
            placeholder="Collection name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                setNaming(false);
              }
            }}
          />
          <button type="submit" className={styles.primary} disabled={!name.trim()}>
            Create
          </button>
        </form>
      ) : null}
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {workspace.tree.length === 0 ? (
        <div className={styles.empty}>
          <p className={styles.emptyTitle}>No collections yet</p>
          <p className={styles.muted}>
            Create one with <strong>+</strong>, then save requests into it with{' '}
            <kbd className={styles.kbd}>Ctrl</kbd>/<kbd className={styles.kbd}>⌘</kbd>+
            <kbd className={styles.kbd}>S</kbd>.
          </p>
        </div>
      ) : (
        <div className={styles.treeWrap}>
          <Tree
            nodes={workspace.tree}
            depth={0}
            expanded={expanded}
            toggle={toggle}
            onOpenRequest={onOpenRequest}
            activePath={activePath}
          />
        </div>
      )}
    </div>
  );
}
