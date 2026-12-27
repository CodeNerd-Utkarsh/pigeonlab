import { Ellipsis, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { workspaces, type EnvironmentInfo } from '../api/client.js';
import type { WorkspaceApi } from '../workspace/useWorkspace.js';
import { Modal, VariablesDialog } from './CollectionDialogs.js';
import { NodeMenu, type MenuItem } from './CollectionsPanel.js';
import styles from './Workspace.module.css';

type Editing = { path: string; title: string; description: string };

const message = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong.');

/** Environments and globals for the open workspace; pick the active one (FR-ENV-1, FR-ENV-2). */
export function EnvironmentsPanel({ workspace }: { workspace: WorkspaceApi }) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<string>();
  const [menuFor, setMenuFor] = useState<string>();
  const [editing, setEditing] = useState<Editing>();
  const [deleting, setDeleting] = useState<EnvironmentInfo>();
  const [error, setError] = useState<string>();

  const info = workspace.info;
  if (!info) {
    return (
      <div className={styles.empty}>
        <p className={styles.emptyTitle}>No workspace open</p>
        <p className={styles.muted}>Open or create one in the Collections panel to use environments.</p>
      </div>
    );
  }
  const id = info.id;
  const active = workspace.activeEnvironment;

  const run = async <T extends { fingerprint: string }>(change: () => Promise<T>): Promise<T | undefined> => {
    try {
      setError(undefined);
      return await workspace.mutate(change);
    } catch (err) {
      setError(message(err));
      return undefined;
    }
  };

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    const created = await run(() => workspaces.create(id, 'environment', '', name.trim()));
    if (!created) return;
    setName('');
    setNaming(false);
    workspace.setActiveEnvironment(created.path);
    setEditing({ path: created.path, title: name.trim(), description: descriptionFor(name.trim()) });
  };

  const rename = async (env: EnvironmentInfo, next: string) => {
    setRenaming(undefined);
    if (!next.trim() || next.trim() === env.name) return;
    const result = await run(() => workspaces.rename(id, env.path, next.trim()));
    if (result && active === env.path) workspace.setActiveEnvironment(result.path);
  };

  const menu = (env: EnvironmentInfo): MenuItem[] => [
    {
      label: active === env.path ? 'Deactivate' : 'Make active',
      run: () => workspace.setActiveEnvironment(active === env.path ? undefined : env.path),
    },
    {
      label: 'Edit variables',
      run: () => setEditing({ path: env.path, title: env.name, description: descriptionFor(env.name) }),
    },
    { label: 'Rename', run: () => setRenaming(env.path) },
    { label: 'Duplicate', run: () => void run(() => workspaces.duplicate(id, env.path)) },
    { label: 'Delete…', danger: true, run: () => setDeleting(env) },
  ];

  return (
    <div className={styles.panel}>
      <div className={styles.header}>
        <span className={styles.workspaceName}>Environments</span>
        <button
          type="button"
          className={styles.iconButton}
          aria-label="New environment"
          title="New environment"
          onClick={() => setNaming(true)}
        >
          <Plus size={16} aria-hidden="true" />
        </button>
      </div>
      {naming ? (
        <form className={styles.newForm} onSubmit={(e) => void create(e)}>
          <input
            className={styles.input}
            autoFocus
            aria-label="Environment name"
            placeholder="Local, Staging, Production…"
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

      <ul className={styles.envList} aria-label="Environments">
        <li className={styles.nodeRow}>
          <button
            type="button"
            className={styles.envOpen}
            onClick={() =>
              setEditing({
                path: 'pigeonlab.json',
                title: 'Globals',
                description:
                  'Globals apply to every request in this workspace, whatever the environment. Anything more specific wins.',
              })
            }
          >
            <span className={styles.envName}>Globals</span>
            <span className={styles.envHint}>For every request</span>
          </button>
        </li>
        {workspace.environments.map((env) => (
          <li key={env.path} className={`${styles.nodeRow} ${active === env.path ? styles.envActive : ''}`}>
            {renaming === env.path ? (
              <input
                className={styles.renameInput}
                style={{ marginLeft: 'var(--space-3)' }}
                defaultValue={env.name}
                aria-label={`New name for ${env.name}`}
                autoFocus
                onFocus={(e) => e.target.select()}
                onBlur={(e) => void rename(env, e.target.value)}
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
                className={styles.envOpen}
                title={env.error ?? `Edit the variables of ${env.name}`}
                onClick={() =>
                  setEditing({ path: env.path, title: env.name, description: descriptionFor(env.name) })
                }
                onKeyDown={(e) => {
                  if (e.key === 'F2') {
                    e.preventDefault();
                    setRenaming(env.path);
                  } else if (e.key === 'Delete') {
                    e.preventDefault();
                    setDeleting(env);
                  }
                }}
              >
                <span className={env.error ? styles.broken : styles.envName}>{env.name}</span>
              </button>
            )}
            <button
              type="button"
              className={active === env.path ? styles.activePill : styles.usePill}
              aria-pressed={active === env.path}
              aria-label={
                active === env.path ? `${env.name} is active. Deactivate` : `Make ${env.name} active`
              }
              onClick={() => workspace.setActiveEnvironment(active === env.path ? undefined : env.path)}
            >
              {active === env.path ? 'Active' : 'Use'}
            </button>
            <button
              type="button"
              className={styles.rowMenuButton}
              aria-label={`Actions for ${env.name}`}
              aria-haspopup="menu"
              aria-expanded={menuFor === env.path}
              onClick={() => setMenuFor(menuFor === env.path ? undefined : env.path)}
            >
              <Ellipsis size={16} aria-hidden="true" />
            </button>
            {menuFor === env.path ? (
              <NodeMenu items={menu(env)} onClose={() => setMenuFor(undefined)} />
            ) : null}
          </li>
        ))}
      </ul>
      {workspace.environments.length === 0 ? (
        <div className={styles.empty}>
          <p className={styles.emptyTitle}>No environments yet</p>
          <p className={styles.muted}>
            Create one with <strong>+</strong> (for example Local or Staging) and switch between them from the
            top bar.
          </p>
        </div>
      ) : null}

      {editing ? (
        <VariablesDialog
          workspaceId={id}
          path={editing.path}
          title={editing.title}
          description={editing.description}
          onSaved={() => void workspace.reload(id)}
          onClose={() => setEditing(undefined)}
        />
      ) : null}
      {deleting ? (
        <Modal title="Delete environment?" onClose={() => setDeleting(undefined)}>
          <p className={styles.muted}>
            <strong>{deleting.name}</strong> and its variables will be deleted from disk. If the workspace is
            in git, you can get it back from there.
          </p>
          <div className={styles.dialogActions}>
            <button
              type="button"
              className={styles.secondary}
              onClick={() => setDeleting(undefined)}
              autoFocus
            >
              Cancel
            </button>
            <button
              type="button"
              className={styles.danger}
              onClick={() => {
                const env = deleting;
                setDeleting(undefined);
                void run(() => workspaces.remove(id, env.path)).then(() => {
                  if (active === env.path) workspace.setActiveEnvironment(undefined);
                });
              }}
            >
              Delete
            </button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

const descriptionFor = (name: string) =>
  `Variables used while ${name} is the active environment. Collection, folder and request variables win over these.`;

/** The active environment, in the top bar (FR-ENV-1). */
export function EnvironmentSwitcher({ workspace }: { workspace: WorkspaceApi }) {
  if (!workspace.info) return null;
  return (
    <label className={styles.envSwitcher}>
      <span className={styles.visuallyHidden}>Active environment</span>
      <select
        className={styles.envSelect}
        value={workspace.activeEnvironment ?? ''}
        onChange={(e) => workspace.setActiveEnvironment(e.target.value || undefined)}
        title="Active environment"
      >
        <option value="">No environment</option>
        {workspace.environments.map((env) => (
          <option key={env.path} value={env.path}>
            {env.name}
          </option>
        ))}
      </select>
    </label>
  );
}
