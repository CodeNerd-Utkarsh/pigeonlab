import { useCallback, useEffect, useRef, useState } from 'react';
import {
  workspaces,
  type EnvironmentInfo,
  type RecentWorkspace,
  type TreeNode,
  type WorkspaceInfo,
} from '../api/client.js';

const STORAGE_KEY = 'pigeonlab.workspace';
const POLL_MS = 2000;
/** The active environment is a personal choice, so it lives in the browser, not the workspace. */
const envKey = (workspacePath: string) => `pigeonlab.environment:${workspacePath}`;

export interface WorkspaceState {
  info: WorkspaceInfo | undefined;
  tree: TreeNode[];
  environments: EnvironmentInfo[];
  /** Path of the active environment, if any (FR-ENV-1). Remembered per workspace. */
  activeEnvironment: string | undefined;
  recent: RecentWorkspace[];
  suggestedPath: string;
  /** Files changed on disk without this app saving them: offer to reload (FR-COL-5). */
  changedOnDisk: boolean;
  loading: boolean;
}

/** The open workspace: its tree, the recent list, and change detection by polling (FR-COL-1, FR-COL-5). */
export function useWorkspace(connected: boolean, storage: Storage | undefined) {
  const [state, setState] = useState<WorkspaceState>({
    info: undefined,
    tree: [],
    environments: [],
    activeEnvironment: undefined,
    recent: [],
    suggestedPath: '',
    changedOnDisk: false,
    loading: true,
  });
  const known = useRef<string>(undefined);
  const busy = useRef(0);

  const loadList = useCallback(async () => {
    const list = await workspaces.list();
    setState((s) => ({ ...s, recent: list.recent, suggestedPath: list.suggestedPath }));
  }, []);

  const reload = useCallback(
    async (id: string) => {
      const result = await workspaces.tree(id);
      known.current = result.fingerprint;
      const remembered = storage?.getItem(envKey(result.workspace.path)) ?? undefined;
      setState((s) => ({
        ...s,
        info: result.workspace,
        tree: result.collections,
        environments: result.environments,
        // Keep the active environment only while it still exists.
        activeEnvironment: result.environments.some((e) => e.path === remembered) ? remembered : undefined,
        changedOnDisk: false,
        loading: false,
      }));
    },
    [storage],
  );

  const open = useCallback(
    async (path: string, create = false) => {
      const { workspace } = await workspaces.open(path, create);
      storage?.setItem(STORAGE_KEY, workspace.path);
      await reload(workspace.id);
      void loadList();
      return workspace;
    },
    [reload, loadList, storage],
  );

  /** Create and open the sample workspace, with its Local environment selected. */
  const openSample = useCallback(
    async (path: string) => {
      const { workspace } = await workspaces.sample(path);
      storage?.setItem(STORAGE_KEY, workspace.path);
      storage?.setItem(envKey(workspace.path), 'environments/local.env.json');
      await reload(workspace.id);
      void loadList();
      return workspace;
    },
    [reload, loadList, storage],
  );

  const close = useCallback(async () => {
    const id = state.info?.id;
    storage?.removeItem(STORAGE_KEY);
    known.current = undefined;
    setState((s) => ({
      ...s,
      info: undefined,
      tree: [],
      environments: [],
      activeEnvironment: undefined,
      changedOnDisk: false,
    }));
    if (id) await workspaces.close(id).catch(() => undefined);
    void loadList();
  }, [state.info?.id, storage, loadList]);

  // On connect: the recent list, and the workspace that was open last time.
  useEffect(() => {
    if (!connected) return;
    let cancelled = false;
    void (async () => {
      await loadList().catch(() => undefined);
      const last = storage?.getItem(STORAGE_KEY);
      if (last && !cancelled) {
        await open(last).catch(() => storage?.removeItem(STORAGE_KEY));
      }
      if (!cancelled) setState((s) => ({ ...s, loading: false }));
    })();
    return () => {
      cancelled = true;
    };
  }, [connected, loadList, open, storage]);

  // Poll the fingerprint while the page is visible; a change we did not make means an outside edit.
  const id = state.info?.id;
  useEffect(() => {
    if (!id) return;
    const timer = setInterval(() => {
      if (document.hidden || busy.current > 0) return;
      workspaces.fingerprint(id).then(
        ({ fingerprint }) => {
          if (busy.current === 0 && known.current && fingerprint !== known.current) {
            setState((s) => ({ ...s, changedOnDisk: true }));
          }
        },
        () => undefined,
      );
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [id]);

  /** Runs a change made by this app, so the poll does not mistake it for an outside edit. */
  const mutate = useCallback(
    async <T extends { fingerprint: string }>(change: () => Promise<T>, refreshTree = true): Promise<T> => {
      busy.current++;
      try {
        const result = await change();
        if (refreshTree && id) await reload(id);
        else known.current = result.fingerprint;
        return result;
      } finally {
        busy.current--;
      }
    },
    [id, reload],
  );

  const workspacePath = state.info?.path;
  const setActiveEnvironment = useCallback(
    (path: string | undefined) => {
      if (workspacePath) {
        if (path) storage?.setItem(envKey(workspacePath), path);
        else storage?.removeItem(envKey(workspacePath));
      }
      setState((s) => ({ ...s, activeEnvironment: path }));
    },
    [storage, workspacePath],
  );

  return {
    ...state,
    open,
    openSample,
    close,
    reload,
    mutate,
    setActiveEnvironment,
    forget: workspaces.forget,
    refreshRecent: loadList,
  };
}

export type WorkspaceApi = ReturnType<typeof useWorkspace>;

/** Every collection and folder as `{ path, label }`, for picking where to save. */
export function containers(tree: TreeNode[], depth = 0): { path: string; label: string }[] {
  return tree.flatMap((node) =>
    node.type === 'request'
      ? []
      : [
          { path: node.path, label: `${'  '.repeat(depth)}${node.name}` },
          ...containers(node.children ?? [], depth + 1),
        ],
  );
}
