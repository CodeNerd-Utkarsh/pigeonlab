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
import { fromWire } from './request/model.js';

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
  const tabsSend = tabs.send;
  const send = useCallback(
    async (draft: Parameters<typeof tabsSend>[0]) => {
      await tabsSend(draft);
      refreshHistory();
    },
    [tabsSend, refreshHistory],
  );
  const historyAction = (action: Promise<unknown>) => void action.then(refreshHistory, refreshHistory);

  // Ctrl/Cmd+Enter sends and Esc cancels, from anywhere in the app (FR-REQ-7).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        if (!sending && active.url.trim()) void send(active);
      } else if (event.key === 'Escape' && sending) {
        cancel(active.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, sending, send, cancel]);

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
        <RequestEditor
          key={active.id}
          draft={active}
          onChange={tabs.update}
          sending={sending}
          onSend={() => void send(active)}
          onCancel={() => cancel(active.id)}
        />
      }
      response={<ResponsePanel state={tabs.response} />}
      sidebarPanels={{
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
