import { ChevronDown, ChevronRight, Ellipsis, Plus, X } from 'lucide-react';
import { BUNDLE_SUFFIX } from '@pigeonlab/engine/workspace';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ApiError, workspaces, type TreeNode } from '../api/client.js';
import type { WorkspaceApi } from '../workspace/useWorkspace.js';
import { ContainerSettingsDialog, DeleteDialog, MoveDialog } from './CollectionDialogs.js';
import styles from './Workspace.module.css';

interface CollectionsPanelProps {
  workspace: WorkspaceApi;
  onOpenRequest: (path: string) => void;
  /** Path of the request in the active tab, to highlight it. */
  activePath: string | undefined;
  /** A request or folder moved or was renamed: open tabs follow it. */
  /** For a renamed request, also its new name and revision, since both live in the file. */
  onPathChange: (from: string, to: string, renamed?: { name: string; revision: string }) => void;
  /** A request, folder or collection was deleted. */
  onRemoved: (path: string) => void;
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

  const sample = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await workspace.openSample(value.trim());
    } catch (err) {
      setError({ text: message(err), canCreate: false });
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
      {workspace.recent.length === 0 ? (
        <section className={styles.sample} aria-labelledby="sample-title">
          <h2 id="sample-title" className={styles.sampleTitle}>
            New here?
          </h2>
          <p className={styles.sampleText}>
            Start with a sample workspace: a few requests, an environment and variables, all calling a
            built-in echo endpoint, so they work offline.
          </p>
          <button
            type="button"
            className={styles.primary}
            disabled={busy || !value.trim()}
            onClick={() => void sample()}
          >
            Create the sample workspace
          </button>
        </section>
      ) : null}
      {workspace.recent.length > 0 ? (
        <section aria-label="Recent workspaces" className={styles.recent}>
          <h2 className={styles.heading}>Recent</h2>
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
                  <X size={14} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

type Dialog =
  | { kind: 'delete'; node: TreeNode }
  | { kind: 'move'; node: TreeNode }
  | { kind: 'settings'; node: TreeNode };

export interface MenuItem {
  label: string;
  run: () => void;
  danger?: boolean;
}

/** A small popup menu for a tree row; closes on outside click, Esc or after a choice. */
export function NodeMenu({ items, onClose }: { items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector('button')?.focus();
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [onClose]);
  return (
    <div
      ref={ref}
      className={styles.menu}
      role="menu"
      onKeyDown={(e) => {
        const buttons = [...(ref.current?.querySelectorAll('button') ?? [])];
        const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          buttons[(at + (e.key === 'ArrowDown' ? 1 : buttons.length - 1)) % buttons.length]?.focus();
        }
      }}
    >
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          className={item.danger ? `${styles.menuItem} ${styles.menuDanger}` : styles.menuItem}
          onClick={() => {
            onClose();
            item.run();
          }}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

const DRAG_TYPE = 'application/x-pigeonlab-path';
const parentOf = (path: string) => path.split('/').slice(0, -1).join('/');

/** The Collections sidebar: open a workspace, then organize it (FR-COL-1, FR-COL-2, FR-COL-3, FR-COL-5). */
export function CollectionsPanel({
  workspace,
  onOpenRequest,
  activePath,
  onPathChange,
  onRemoved,
}: CollectionsPanelProps) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState<string>();
  const [menuFor, setMenuFor] = useState<string>();
  const [renaming, setRenaming] = useState<string>();
  const [dialog, setDialog] = useState<Dialog>();
  const [dragging, setDragging] = useState<string>();
  const [dropOn, setDropOn] = useState<string>();

  if (workspace.loading)
    return (
      <p className={styles.muted} aria-live="polite">
        Opening the workspace…
      </p>
    );
  const info = workspace.info;
  if (!info) return <OpenWorkspace workspace={workspace} />;
  const id = info.id;

  const run = async <T extends { fingerprint: string }>(change: () => Promise<T>): Promise<T | undefined> => {
    try {
      setError(undefined);
      return await workspace.mutate(change);
    } catch (err) {
      setError(message(err));
      return undefined;
    }
  };

  /** Downloads a collection as one bundle file (FR-IMP-3). */
  const exportCollection = async (node: TreeNode) => {
    try {
      const bundle = await workspaces.exportBundle(id, node.path);
      const blob = new Blob([`${JSON.stringify(bundle, null, 2)}\n`], { type: 'application/json' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `${node.path.split('/').pop() ?? 'collection'}${BUNDLE_SUFFIX}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch (err) {
      setError(message(err));
    }
  };

  const createCollection = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    if (await run(() => workspaces.create(id, 'collection', '', name.trim()))) {
      setName('');
      setNaming(false);
    }
  };

  const newIn = async (parent: string, type: 'folder' | 'request') => {
    const created = await run(() =>
      workspaces.create(id, type, parent, type === 'folder' ? 'New folder' : 'New request'),
    );
    if (!created) return;
    setCollapsed((c) => {
      const next = new Set(c);
      next.delete(parent);
      return next;
    });
    const nodePath = type === 'folder' ? parentOf(created.path) : created.path; // a folder's file is <dir>/folder.json
    if (type === 'request') onOpenRequest(nodePath);
    setRenaming(nodePath);
  };

  const rename = async (node: TreeNode, next: string) => {
    setRenaming(undefined);
    if (!next.trim() || next.trim() === node.name) return;
    const result = await run(() => workspaces.rename(id, node.path, next.trim()));
    if (!result) return;
    if (node.type === 'request' && result.revision)
      onPathChange(node.path, result.path, { name: next.trim(), revision: result.revision });
    else if (result.path !== node.path) onPathChange(node.path, result.path);
  };

  const move = async (path: string, parent: string) => {
    if (parent === parentOf(path) || parent === path || parent.startsWith(`${path}/`)) return;
    const result = await workspace.mutate(() => workspaces.move(id, path, parent));
    if (result.path !== path) onPathChange(path, result.path);
  };

  const menuItems = (node: TreeNode): MenuItem[] => {
    const items: MenuItem[] = [];
    if (node.type === 'request') items.push({ label: 'Open', run: () => onOpenRequest(node.path) });
    else {
      items.push({ label: 'New request', run: () => void newIn(node.path, 'request') });
      items.push({ label: 'New folder', run: () => void newIn(node.path, 'folder') });
    }
    items.push({ label: 'Rename', run: () => setRenaming(node.path) });
    items.push({ label: 'Duplicate', run: () => void run(() => workspaces.duplicate(id, node.path)) });
    if (node.type !== 'collection')
      items.push({ label: 'Move to…', run: () => setDialog({ kind: 'move', node }) });
    if (node.type !== 'request')
      items.push({ label: 'Auth and headers…', run: () => setDialog({ kind: 'settings', node }) });
    if (node.type === 'collection') items.push({ label: 'Export…', run: () => void exportCollection(node) });
    items.push({ label: 'Delete…', danger: true, run: () => setDialog({ kind: 'delete', node }) });
    return items;
  };

  // Collections and folders start open; remember the ones the user closes.
  const isOpen = (path: string) => !collapsed.has(path);
  const toggle = (path: string) =>
    setCollapsed((c) => {
      const next = new Set(c);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });

  // Drop targets: a collection or folder, or a request (meaning its folder).
  const dropTarget = (node: TreeNode) => (node.type === 'request' ? parentOf(node.path) : node.path);
  const canDrop = (target: string) =>
    Boolean(dragging) &&
    target !== parentOf(dragging ?? '') &&
    target !== dragging &&
    !target.startsWith(`${dragging}/`);

  const renderNodes = (nodes: TreeNode[], depth: number): ReactNode => (
    <ul
      role={depth === 0 ? 'tree' : 'group'}
      aria-label={depth === 0 ? 'Collections' : undefined}
      className={styles.tree}
    >
      {nodes.map((node) => {
        const open = node.type !== 'request' && isOpen(node.path);
        const target = dropTarget(node);
        return (
          <li
            key={node.path}
            role="treeitem"
            aria-selected={node.path === activePath}
            aria-expanded={node.type === 'request' ? undefined : open}
          >
            <div
              className={`${styles.nodeRow} ${dropOn === node.path ? styles.dropTarget : ''} ${dragging === node.path ? styles.dragSource : ''}`}
              draggable={node.type !== 'collection' && renaming !== node.path}
              onDragStart={(e) => {
                e.dataTransfer.setData(DRAG_TYPE, node.path);
                e.dataTransfer.effectAllowed = 'move';
                setDragging(node.path);
              }}
              onDragEnd={() => {
                setDragging(undefined);
                setDropOn(undefined);
              }}
              onDragOver={(e) => {
                if (!canDrop(target)) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                setDropOn(node.type === 'request' ? parentOf(node.path) : node.path);
              }}
              onDragLeave={() => setDropOn((d) => (d === node.path ? undefined : d))}
              onDrop={(e) => {
                e.preventDefault();
                const from = e.dataTransfer.getData(DRAG_TYPE);
                setDragging(undefined);
                setDropOn(undefined);
                if (from) move(from, target).catch((err: unknown) => setError(message(err)));
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenuFor(node.path);
              }}
            >
              {renaming === node.path ? (
                <input
                  className={styles.renameInput}
                  style={{ marginLeft: `${8 + depth * 14}px` }}
                  defaultValue={node.name}
                  aria-label={`New name for ${node.name}`}
                  autoFocus
                  onFocus={(e) => e.target.select()}
                  onBlur={(e) => void rename(node, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                    if (e.key === 'Escape') {
                      e.stopPropagation();
                      setRenaming(undefined);
                    }
                  }}
                />
              ) : (
                <button
                  type="button"
                  className={styles.node}
                  style={{ paddingLeft: `${8 + depth * 14}px` }}
                  title={node.error ?? node.path}
                  onClick={() => (node.type === 'request' ? onOpenRequest(node.path) : toggle(node.path))}
                  onKeyDown={(e) => {
                    if (e.key === 'F2') {
                      e.preventDefault();
                      setRenaming(node.path);
                    } else if (e.key === 'Delete' || (e.key === 'Backspace' && e.metaKey)) {
                      e.preventDefault();
                      setDialog({ kind: 'delete', node });
                    } else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
                      e.preventDefault();
                      setMenuFor(node.path);
                    }
                  }}
                >
                  {node.type === 'request' ? (
                    <span className={styles.method} data-method={node.method}>
                      {node.error ? '!' : node.method}
                    </span>
                  ) : (
                    <span className={styles.chevron} aria-hidden="true">
                      {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    </span>
                  )}
                  <span
                    className={
                      node.error
                        ? styles.broken
                        : node.type === 'collection'
                          ? styles.collectionName
                          : styles.nodeName
                    }
                  >
                    {node.name}
                  </span>
                  {node.type !== 'request' && node.children?.length ? (
                    <span className={styles.count}>{node.children.length}</span>
                  ) : null}
                </button>
              )}
              <button
                type="button"
                className={styles.rowMenuButton}
                aria-label={`Actions for ${node.name}`}
                aria-haspopup="menu"
                aria-expanded={menuFor === node.path}
                title="Actions"
                onClick={() => setMenuFor(menuFor === node.path ? undefined : node.path)}
              >
                <Ellipsis size={16} aria-hidden="true" />
              </button>
              {menuFor === node.path ? (
                <NodeMenu items={menuItems(node)} onClose={() => setMenuFor(undefined)} />
              ) : null}
            </div>
            {open && node.children?.length ? renderNodes(node.children, depth + 1) : null}
          </li>
        );
      })}
    </ul>
  );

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
          <Plus size={16} aria-hidden="true" />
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
          <button type="button" className={styles.link} onClick={() => void workspace.reload(id)}>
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
        <div className={styles.treeWrap}>{renderNodes(workspace.tree, 0)}</div>
      )}

      {dialog?.kind === 'delete' ? (
        <DeleteDialog
          node={dialog.node}
          onClose={() => setDialog(undefined)}
          onConfirm={async () => {
            await workspace.mutate(() => workspaces.remove(id, dialog.node.path));
            onRemoved(dialog.node.path);
          }}
        />
      ) : null}
      {dialog?.kind === 'move' ? (
        <MoveDialog
          node={dialog.node}
          tree={workspace.tree}
          onClose={() => setDialog(undefined)}
          onMove={(parent) => move(dialog.node.path, parent)}
        />
      ) : null}
      {dialog?.kind === 'settings' ? (
        <ContainerSettingsDialog
          workspaceId={id}
          node={dialog.node}
          onClose={() => setDialog(undefined)}
          onSaved={() => void workspace.reload(id)}
        />
      ) : null}
    </div>
  );
}
