import { useCallback, useEffect, useState } from 'react';
import { AppShell, type ConnectionState } from './components/AppShell.js';
import { loadLayout, saveLayout, type Layout } from './layout/layout.js';
import {
  loadPreference,
  nextPreference,
  resolveTheme,
  savePreference,
  type ThemePreference,
} from './theme/theme.js';
import type { Health } from './health.js';
import { RequestEditor } from './components/RequestEditor.js';
import { RequestTabs } from './components/RequestTabs.js';
import { ResponsePanel } from './components/ResponsePanel.js';
import { useRequestTabs } from './request/tabs.js';
import { history as historyApi, type HistoryList } from './api/client.js';
import { HistoryPanel } from './components/HistoryPanel.js';
import { fromRequestFile, fromWire, tabTitle, toRequestFile, type RequestDraft } from './request/model.js';
import { ApiError, workspaces } from './api/client.js';
import type { RequestFile, WireRequest } from './api/types.js';
import { applyInherited, type Inherited } from '@pigeonlab/engine/workspace';
import { CollectionsPanel } from './components/CollectionsPanel.js';
import { ConflictBar, SaveDialog } from './components/SaveDialog.js';
import { useWorkspace } from './workspace/useWorkspace.js';

const storage = typeof window === 'undefined' ? undefined : window.localStorage;
const darkQuery = () => window.matchMedia('(prefers-color-scheme: dark)');

/** Applies a theme to `<html data-theme>`. Exported so main.tsx can set it before the first paint. */
export function applyTheme(preference: ThemePreference): void {
  document.documentElement.dataset.theme = resolveTheme(preference, darkQuery().matches);
}

export function App() {
  const [preference, setPreference] = useState<ThemePreference>(() => loadPreference(storage));
  const [layout, setLayout] = useState<Layout>(() => loadLayout(storage));
  const [connection, setConnection] = useState<ConnectionState>('connecting');
  const [engineVersion, setEngineVersion] = useState<string>();

  // Theme: apply now, and follow OS changes while set to "system".
  useEffect(() => {
    applyTheme(preference);
    savePreference(storage, preference);
    const query = darkQuery();
    const onChange = () => applyTheme(preference);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, [preference]);

  useEffect(() => saveLayout(storage, layout), [layout]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/health')
      .then((res) => (res.ok ? (res.json() as Promise<Health>) : Promise.reject(new Error(res.statusText))))
      .then(
        (health) => {
          if (cancelled) return;
          setConnection(health.ok ? 'connected' : 'unreachable');
          setEngineVersion(health.engine);
        },
        () => {
          if (!cancelled) setConnection('unreachable');
        },
      );
    return () => {
      cancelled = true;
    };
  }, []);

  const cycleTheme = useCallback(() => setPreference((p) => nextPreference(p)), []);
  const tabs = useRequestTabs(storage);
  const sending = tabs.response.kind === 'sending';
  const { active, cancel } = tabs;

  // History lives on the server, in the user data folder (FR-HIS).
  const [historyList, setHistoryList] = useState<HistoryList>();
  const refreshHistory = useCallback(() => {
    historyApi.list().then(setHistoryList, () => undefined);
  }, []);
  useEffect(() => {
    if (connection === 'connected') refreshHistory();
  }, [connection, refreshHistory]);
  // Workspaces: open a folder, browse it, save requests into it (FR-COL-1, FR-COL-4, FR-COL-5).
  const workspace = useWorkspace(connection === 'connected', storage);
  const workspaceId = workspace.info?.id;

  const tabsSend = tabs.send;
  const send = useCallback(
    async (draft: Parameters<typeof tabsSend>[0]) => {
      const source = draft.source;
      // A saved request gets the headers and auth of its collection and folders (FR-COL-3).
      const prepare =
        source && source.workspaceId === workspaceId
          ? async (wire: WireRequest) => {
              const inherited = await workspaces.inherited(source.workspaceId, source.path);
              const { auth, ...rest } = wire;
              const own =
                draft.auth.mode === 'inherit'
                  ? { type: 'inherit' as const }
                  : (auth ?? { type: 'none' as const });
              return applyInherited({ ...rest, auth: own }, inherited);
            }
          : undefined;
      await tabsSend(draft, prepare);
      refreshHistory();
    },
    [tabsSend, refreshHistory, workspaceId],
  );
  const historyAction = (action: Promise<unknown>) => void action.then(refreshHistory, refreshHistory);

  const [saveFor, setSaveFor] = useState<string>();
  const [conflict, setConflict] = useState<{ draftId: string; deleted: boolean }>();
  const { patch, replace, open: openTab, select, mapDrafts } = tabs;

  // What the active saved request inherits, shown in its Headers and Auth tabs (FR-COL-3).
  const [inherited, setInherited] = useState<{ key: string; value: Inherited }>();
  const activeSource = active.source?.workspaceId === workspaceId ? active.source : undefined;
  const inheritKey = activeSource ? `${activeSource.workspaceId}:${activeSource.path}` : '';
  const tree = workspace.tree;
  useEffect(() => {
    if (!activeSource) return;
    let cancelled = false;
    workspaces.inherited(activeSource.workspaceId, activeSource.path).then(
      (value) => {
        if (!cancelled) setInherited({ key: inheritKey, value });
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
    // Refetch when the tree reloads too: a collection's settings may have changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inheritKey, tree]);

  /** Tabs follow a renamed or moved file or folder (FR-COL-2). */
  const followPath = useCallback(
    (from: string, to: string, renamed?: { name: string; revision: string }) =>
      mapDrafts((d) => {
        const s = d.source;
        if (!s || s.workspaceId !== workspaceId) return d;
        if (s.path === from) {
          return renamed
            ? { ...d, name: renamed.name, source: { ...s, path: to, revision: renamed.revision } }
            : { ...d, source: { ...s, path: to } };
        }
        if (s.path.startsWith(`${from}/`))
          return { ...d, source: { ...s, path: to + s.path.slice(from.length) } };
        return d;
      }),
    [mapDrafts, workspaceId],
  );

  /** Tabs of deleted requests stay open, unsaved, so nothing typed is lost. */
  const forgetPath = useCallback(
    (path: string) =>
      mapDrafts((d) => {
        const s = d.source;
        if (!s || s.workspaceId !== workspaceId || (s.path !== path && !s.path.startsWith(`${path}/`)))
          return d;
        const { source: _gone, ...rest } = d;
        return { ...rest, dirty: true };
      }),
    [mapDrafts, workspaceId],
  );
  const { mutate } = workspace;

  const writeBack = useCallback(
    async (draft: RequestDraft, force: boolean) => {
      const source = draft.source;
      if (!source) return;
      try {
        const result = await mutate(() =>
          workspaces.write(
            source.workspaceId,
            source.path,
            toRequestFile(draft),
            force ? undefined : source.revision,
          ),
        );
        patch(draft.id, { source: { ...source, revision: result.revision }, dirty: false });
        setConflict(undefined);
      } catch (err) {
        if (err instanceof ApiError && err.code === 'CONFLICT') {
          setConflict({
            draftId: draft.id,
            deleted: Boolean((err.details as { deleted?: boolean } | undefined)?.deleted),
          });
        } else if (err instanceof ApiError && err.code === 'NOT_FOUND') {
          setConflict({ draftId: draft.id, deleted: true });
        } else {
          throw err;
        }
      }
    },
    [mutate, patch],
  );

  const save = useCallback(
    (draft: RequestDraft) => {
      if (draft.source && draft.source.workspaceId === workspaceId) void writeBack(draft, false);
      else setSaveFor(draft.id);
    },
    [workspaceId, writeBack],
  );

  const saveNew = async (draft: RequestDraft, parent: string, name: string) => {
    if (!workspaceId) return;
    const created = await mutate(() =>
      workspaces.create(workspaceId, 'request', parent, name, toRequestFile(draft, name)),
    );
    patch(draft.id, {
      name,
      dirty: false,
      source: { workspaceId, path: created.path, revision: created.revision },
    });
  };

  const openFromDisk = useCallback(
    async (path: string, into?: string) => {
      if (!workspaceId) return;
      const file = await workspaces.read<RequestFile>(workspaceId, path);
      const draft = fromRequestFile(file.data, { workspaceId, path, revision: file.revision });
      if (into) replace(into, draft);
      else openTab(draft);
    },
    [workspaceId, replace, openTab],
  );

  const openRequest = (path: string) => {
    const already = tabs.drafts.find((d) => d.source?.workspaceId === workspaceId && d.source?.path === path);
    if (already) select(already.id);
    else void openFromDisk(path);
  };
  const saving = saveFor ? tabs.drafts.find((d) => d.id === saveFor) : undefined;

  // Ctrl/Cmd+Enter sends, Ctrl/Cmd+S saves and Esc cancels, from anywhere in the app (FR-REQ-7).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === 's' && (event.ctrlKey || event.metaKey) && !event.altKey) {
        event.preventDefault();
        save(active);
      } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        if (!sending && active.url.trim()) void send(active);
      } else if (event.key === 'Escape' && sending) {
        cancel(active.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, sending, send, cancel, save]);

  return (
    <AppShell
      layout={layout}
      onLayoutChange={setLayout}
      themePreference={preference}
      onCycleTheme={cycleTheme}
      connection={connection}
      engineVersion={engineVersion}
      tabs={
        <RequestTabs
          drafts={tabs.drafts}
          activeId={active.id}
          onSelect={tabs.select}
          onClose={tabs.close}
          onNew={() => tabs.open()}
        />
      }
      request={
        <>
          {conflict?.draftId === active.id ? (
            <ConflictBar
              deleted={conflict.deleted}
              onOverwrite={() => {
                if (conflict.deleted && active.source) {
                  // Deleted on disk: save it again as a new file in the workspace.
                  const { source: _gone, ...rest } = active;
                  setConflict(undefined);
                  replace(active.id, rest);
                  setSaveFor(active.id);
                } else void writeBack(active, true);
              }}
              onReload={() => {
                if (active.source)
                  void openFromDisk(active.source.path, active.id).then(() => setConflict(undefined));
              }}
              onDismiss={() => setConflict(undefined)}
            />
          ) : null}
          {saving ? (
            <SaveDialog
              defaultName={tabTitle(saving)}
              tree={workspace.tree}
              workspaceOpen={Boolean(workspace.info)}
              onSave={(parent, name) => saveNew(saving, parent, name)}
              onClose={() => setSaveFor(undefined)}
            />
          ) : null}
          <RequestEditor
            key={active.id}
            draft={active}
            onChange={tabs.update}
            sending={sending}
            onSend={() => void send(active)}
            onCancel={() => cancel(active.id)}
            onSave={() => save(active)}
            inherited={inheritKey && inherited?.key === inheritKey ? inherited.value : undefined}
          />
        </>
      }
      response={<ResponsePanel state={tabs.response} />}
      sidebarPanels={{
        collections: (
          <CollectionsPanel
            workspace={workspace}
            onPathChange={followPath}
            onRemoved={forgetPath}
            onOpenRequest={openRequest}
            activePath={active.source?.workspaceId === workspaceId ? active.source?.path : undefined}
          />
        ),
        history: (
          <HistoryPanel
            list={historyList}
            onOpen={(entry) => tabs.open(fromWire(entry.request))}
            onRemove={(id) => historyAction(historyApi.remove(id))}
            onClear={() => historyAction(historyApi.clear())}
            onLimit={(limit) => historyAction(historyApi.setLimit(limit))}
          />
        ),
      }}
    />
  );
}
