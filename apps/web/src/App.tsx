import { Search, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { VariableLevel } from '@pigeonlab/engine/variables';
import { VariablesContext, type VariablesView } from './variables/context.js';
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
import styles from './components/Workspace.module.css';
import { history as historyApi, type HistoryList } from './api/client.js';
import { HistoryPanel } from './components/HistoryPanel.js';
import {
  fromRequestFile,
  fromWire,
  pairsFromRows,
  tabTitle,
  toRequestFile,
  toWire,
  type RequestDraft,
} from './request/model.js';
import { ApiError, workspaces } from './api/client.js';
import type { RequestFile, WireRequest } from './api/types.js';
import { applyInherited, type Inherited } from '@pigeonlab/engine/workspace';
import { resolveRequest, variableScope } from '@pigeonlab/engine/variables';
import { EnvironmentSwitcher, EnvironmentsPanel } from './components/EnvironmentsPanel.js';
import { ImportDialog } from './components/ImportDialog.js';
import { CodeDialog } from './components/CodeDialog.js';
import { CommandPalette, type Command } from './components/CommandPalette.js';
import type { SidebarSection } from './components/Sidebar.js';
import type { TreeNode } from './api/client.js';
import type { CodeRequest } from '@pigeonlab/engine/codegen';
import { CurlError, parseCurl, type CurlImport } from '@pigeonlab/engine/curl';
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
  const [historyError, setHistoryError] = useState<string>();
  const refreshHistory = useCallback(() => {
    historyApi.list().then(
      (list) => {
        setHistoryList(list);
        setHistoryError(undefined);
      },
      (err: unknown) => setHistoryError(err instanceof Error ? err.message : 'The server did not answer.'),
    );
  }, []);
  useEffect(() => {
    if (connection === 'connected') refreshHistory();
  }, [connection, refreshHistory]);
  // Workspaces: open a folder, browse it, save requests into it (FR-COL-1, FR-COL-4, FR-COL-5).
  const workspace = useWorkspace(connection === 'connected', storage);
  const workspaceId = workspace.info?.id;
  const activeEnvironment = workspace.activeEnvironment;
  /** Variables that had no value when each tab last sent (FR-ENV-3). */
  const [unresolved, setUnresolved] = useState<Record<string, string[]>>({});

  const tabsSend = tabs.send;
  const send = useCallback(
    async (draft: Parameters<typeof tabsSend>[0]) => {
      const source = draft.source?.workspaceId === workspaceId ? draft.source : undefined;
      const prepare = async (wire: WireRequest): Promise<WireRequest> => {
        let out = wire;
        // A saved request gets the headers and auth of its collection and folders (FR-COL-3).
        if (source) {
          const inherited = await workspaces.inherited(source.workspaceId, source.path);
          const { auth, ...rest } = out;
          const own =
            draft.auth.mode === 'inherit'
              ? { type: 'inherit' as const }
              : (auth ?? { type: 'none' as const });
          out = applyInherited({ ...rest, auth: own }, inherited);
        }
        // Then {{variables}}: request > folder > collection > environment > global (FR-ENV-2, FR-ENV-3).
        const levels = workspaceId
          ? (await workspaces.variables(workspaceId, source?.path ?? '', activeEnvironment)).levels
          : [];
        const scope = variableScope([
          ...levels,
          { scope: 'request', name: draft.name, variables: pairsFromRows(draft.variables) },
        ]);
        const resolved = resolveRequest(out, scope);
        setUnresolved((u) => ({ ...u, [draft.id]: resolved.unresolved }));
        return resolved.request;
      };
      await tabsSend(draft, prepare);
      refreshHistory();
    },
    [tabsSend, refreshHistory, workspaceId, activeEnvironment],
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

  // The variables in effect for the active tab, for highlights and hovers (FR-ENV-3, FR-ENV-4).
  const [levels, setLevels] = useState<{ key: string; value: VariableLevel[] }>();
  const levelsKey = workspaceId
    ? `${workspaceId}:${activeSource?.path ?? ''}:${activeEnvironment ?? ''}`
    : '';
  useEffect(() => {
    if (!workspaceId) return;
    let cancelled = false;
    workspaces.variables(workspaceId, activeSource?.path ?? '', activeEnvironment).then(
      ({ levels: value }) => {
        if (!cancelled) setLevels({ key: levelsKey, value });
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
    // Refetch when the workspace reloads too: variables may have been edited.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [levelsKey, tree, workspace.environments]);
  const outerLevels = levels && levels.key === levelsKey ? levels.value : undefined;
  const requestVariables = active.variables;
  const requestName = active.name;
  const variablesView = useMemo<VariablesView>(
    () => ({
      scope: variableScope([
        ...(outerLevels ?? []),
        { scope: 'request', name: requestName, variables: pairsFromRows(requestVariables) },
      ]),
    }),
    [outerLevels, requestVariables, requestName],
  );

  // cURL import (FR-IMP-1): from the Import dialog into a new tab, or pasted into the URL field.
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState<{ draftId: string; title: string; lines: string[] }>();
  const importInto = (result: CurlImport, draftId?: string) => {
    const draft = fromRequestFile(result.request);
    // A blank, untouched tab is reused rather than left behind.
    if (!draftId && !active.source && !active.dirty && !active.url.trim()) draftId = active.id;
    let id: string;
    if (draftId) {
      // Keep the tab's link to its file: the import replaces what it sends, and Save writes it back.
      const current = tabs.drafts.find((d) => d.id === draftId);
      replace(draftId, {
        ...draft,
        name: current?.source ? current.name : draft.name,
        ...(current?.source ? { source: current.source } : {}),
        dirty: true,
      });
      id = draftId;
    } else {
      draft.dirty = true;
      openTab(draft);
      id = draft.id;
    }
    setNotice(
      result.warnings.length
        ? { draftId: id, title: 'Imported from cURL, with some options left out:', lines: result.warnings }
        : undefined,
    );
  };
  // Code export (FR-IMP-2): what would be sent, inheritance applied, variables optionally resolved.
  const [showCode, setShowCode] = useState(false);
  const inheritedNow = inheritKey && inherited?.key === inheritKey ? inherited.value : undefined;
  const codeRequest = (resolve: boolean) => {
    let wire: CodeRequest = toWire(active);
    const binary = active.body.mode === 'binary' ? active.body.binary : undefined;
    if (binary && wire.body?.type === 'binary') {
      wire = { ...wire, body: { ...wire.body, fileName: binary.fileName } };
    }
    if (inheritedNow) {
      const { auth, ...rest } = wire;
      const own =
        active.auth.mode === 'inherit' ? { type: 'inherit' as const } : (auth ?? { type: 'none' as const });
      wire = applyInherited({ ...rest, auth: own }, inheritedNow);
    }
    return resolve ? resolveRequest(wire, variablesView.scope).request : wire;
  };
  const secretsUsed = () => {
    const text = JSON.stringify(toWire(active));
    return [...variablesView.scope]
      .filter(([name, v]) => v.secret && text.includes(`{{${name}}}`))
      .map(([name]) => name);
  };

  const pasteCurl = (command: string) => {
    try {
      importInto(parseCurl(command), active.id);
    } catch (err) {
      setNotice({
        draftId: active.id,
        title: 'Could not import this cURL command:',
        lines: [err instanceof CurlError ? err.message : 'It could not be read.'],
      });
    }
  };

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
  const activeEnvName = workspace.environments.find((e) => e.path === activeEnvironment)?.name;
  const saving = saveFor ? tabs.drafts.find((d) => d.id === saveFor) : undefined;

  // Command palette and shortcuts (FR-UI-3).
  const [palette, setPalette] = useState(false);
  const [section, setSection] = useState<SidebarSection>('collections');
  const focusUrl = () => document.querySelector<HTMLInputElement>('input[aria-label="URL"]')?.focus();
  const cycleEnvironment = () => {
    const paths = [undefined, ...workspace.environments.map((e) => e.path)];
    const next = paths[(paths.indexOf(activeEnvironment) + 1) % paths.length];
    workspace.setActiveEnvironment(next);
  };
  const commands = (): Command[] => {
    const list: Command[] = [
      {
        id: 'send',
        title: 'Send request',
        group: 'Request',
        shortcut: 'Ctrl/⌘ Enter',
        run: () => active.url.trim() && void send(active),
      },
      { id: 'save', title: 'Save request', group: 'Request', shortcut: 'Ctrl/⌘ S', run: () => save(active) },
      { id: 'new', title: 'New request', group: 'Tabs', shortcut: 'Alt N', run: () => tabs.open() },
      { id: 'close', title: 'Close tab', group: 'Tabs', shortcut: 'Alt W', run: () => tabs.close(active.id) },
      { id: 'url', title: 'Go to URL', group: 'Request', shortcut: 'Alt L', run: focusUrl },
      {
        id: 'import',
        title: 'Import a cURL command or a collection…',
        group: 'Request',
        run: () => setImporting(true),
      },
      {
        id: 'code',
        title: 'Show as code (cURL, fetch, Python)…',
        group: 'Request',
        run: () => setShowCode(true),
      },
      { id: 'theme', title: 'Change theme (light, dark, system)', group: 'View', run: cycleTheme },
      {
        id: 'layout',
        title: layout.orientation === 'beside' ? 'Show the response below' : 'Show the response beside',
        group: 'View',
        run: () => setLayout((l) => ({ ...l, orientation: l.orientation === 'beside' ? 'below' : 'beside' })),
      },
      ...(['collections', 'history', 'environments'] as const).map((s) => ({
        id: `panel-${s}`,
        title: `Go to ${s[0]!.toUpperCase()}${s.slice(1)}`,
        group: 'Sidebar',
        run: () => setSection(s),
      })),
    ];
    if (workspace.info) {
      list.push({
        id: 'env-cycle',
        title: 'Next environment',
        group: 'Environment',
        shortcut: 'Alt E',
        run: cycleEnvironment,
      });
      list.push({
        id: 'env-none',
        title: 'Use no environment',
        group: 'Environment',
        run: () => workspace.setActiveEnvironment(undefined),
      });
      for (const env of workspace.environments) {
        list.push({
          id: `env-${env.path}`,
          title: `Use environment: ${env.name}`,
          group: 'Environment',
          run: () => workspace.setActiveEnvironment(env.path),
        });
      }
      const walk = (nodes: TreeNode[], trail: string[]) => {
        for (const node of nodes) {
          if (node.type === 'request') {
            list.push({
              id: `open-${node.path}`,
              title: `${node.method ?? ''} ${node.name}`.trim(),
              detail: trail.join(' › '),
              group: 'Saved request',
              run: () => openRequest(node.path),
            });
          } else walk(node.children ?? [], [...trail, node.name]);
        }
      };
      walk(workspace.tree, []);
    }
    tabs.drafts.forEach((d, i) => {
      if (d.id !== active.id) {
        list.push({
          id: `tab-${d.id}`,
          title: `Switch to ${tabTitle(d)}`,
          group: 'Open tab',
          ...(i < 9 ? { shortcut: `Alt ${i + 1}` } : {}),
          run: () => select(d.id),
        });
      }
    });
    return list;
  };

  // Ctrl/Cmd+Enter sends, Ctrl/Cmd+S saves and Esc cancels, from anywhere in the app (FR-REQ-7).
  // Alt shortcuts avoid the browser's own Ctrl/⌘ ones (new window, close tab, address bar).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey;
      if (mod && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPalette((open) => !open);
        return;
      }
      if (event.altKey && !mod && !event.shiftKey) {
        const code = event.code;
        const digit = /^Digit([1-9])$/.exec(code)?.[1];
        const action =
          code === 'KeyN'
            ? () => tabs.open()
            : code === 'KeyW'
              ? () => tabs.close(active.id)
              : code === 'KeyL'
                ? focusUrl
                : code === 'KeyE' && workspace.info
                  ? cycleEnvironment
                  : digit
                    ? () => {
                        const d = tabs.drafts[Number(digit) - 1];
                        if (d) select(d.id);
                      }
                    : undefined;
        if (action) {
          event.preventDefault(); // also stops macOS Option characters from being typed
          action();
          return;
        }
      }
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
    // The handler reads the latest state each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    active,
    sending,
    send,
    cancel,
    save,
    tabs.drafts,
    workspace.info,
    workspace.environments,
    activeEnvironment,
  ]);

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
          onImport={() => setImporting(true)}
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
          {showCode ? (
            <CodeDialog request={codeRequest} secrets={secretsUsed()} onClose={() => setShowCode(false)} />
          ) : null}
          {importing ? (
            <ImportDialog
              onImport={(result) => importInto(result)}
              {...(workspace.info ? { workspaceName: workspace.info.name } : {})}
              onBundle={async (bundle) => {
                if (!workspaceId) throw new Error('Open a workspace first.');
                const result = await workspace.mutate(() => workspaces.importBundle(workspaceId, bundle));
                const name =
                  (bundle as { collection?: { name?: string } }).collection?.name ?? 'The collection';
                return `${name} was added to ${workspace.info?.name ?? 'the workspace'} with ${result.requests} request${result.requests === 1 ? '' : 's'}. Find it in the Collections panel.`;
              }}
              onClose={() => setImporting(false)}
            />
          ) : null}
          {notice && notice.draftId === active.id ? (
            <div className={styles.notice} role="status">
              <div>
                <strong>{notice.title}</strong>
                <ul>
                  {notice.lines.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </div>
              <button
                type="button"
                className={styles.iconButton}
                aria-label="Dismiss"
                onClick={() => setNotice(undefined)}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          ) : null}
          <VariablesContext value={variablesView}>
            <RequestEditor
              key={active.id}
              draft={active}
              onChange={tabs.update}
              sending={sending}
              onSend={() => void send(active)}
              onCancel={() => cancel(active.id)}
              onSave={() => save(active)}
              onPasteCurl={pasteCurl}
              onCode={() => setShowCode(true)}
              inherited={inheritKey && inherited?.key === inheritKey ? inherited.value : undefined}
            />
          </VariablesContext>
        </>
      }
      response={
        <>
          {tabs.response.kind !== 'idle' && unresolved[active.id]?.length ? (
            <div className={styles.unresolved} role="status">
              <strong>Not resolved:</strong> {unresolved[active.id]!.map((name) => `{{${name}}}`).join(', ')}.
              They were sent as typed. Define them in the request’s Variables tab, its collection, the{' '}
              {activeEnvName ? `${activeEnvName} environment` : 'active environment (none is selected)'} or
              the globals.
            </div>
          ) : null}
          <ResponsePanel state={tabs.response} />
        </>
      }
      headerExtra={
        <>
          <button
            type="button"
            className={styles.paletteButton}
            onClick={() => setPalette(true)}
            title="Search and run commands (Ctrl/⌘ K)"
          >
            <Search size={14} aria-hidden="true" />
            Commands <kbd>⌘K</kbd>
          </button>
          <EnvironmentSwitcher workspace={workspace} />
          {palette ? <CommandPalette commands={commands()} onClose={() => setPalette(false)} /> : null}
        </>
      }
      sidebarSection={section}
      onSidebarSection={setSection}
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
        environments: <EnvironmentsPanel workspace={workspace} />,
        history: (
          <HistoryPanel
            list={historyList}
            {...(historyError ? { error: historyError } : {})}
            onRetry={refreshHistory}
            connected={connection === 'connected'}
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
