import type { WireRequest } from '../api/types.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { sendViaServer } from '../api/client.js';
import type { ResponseState } from '../components/ResponsePanel.js';
import { newDraft, toWire, type RequestDraft } from './model.js';

const STORAGE_KEY = 'pigeonlab.tabs';

interface Saved {
  drafts: RequestDraft[];
  activeId: string;
}

function load(storage: Storage | undefined): Saved {
  try {
    const saved = JSON.parse(storage?.getItem(STORAGE_KEY) ?? 'null') as Saved | null;
    if (saved && Array.isArray(saved.drafts) && saved.drafts.length > 0) {
      // Fill in fields added since the draft was saved.
      const drafts = saved.drafts.map((d) => {
        const base = newDraft();
        return {
          ...base,
          ...d,
          body: { ...base.body, ...d.body },
          auth: { ...base.auth, ...d.auth },
          settings: { ...base.settings, ...d.settings },
        };
      });
      const activeId = drafts.some((d) => d.id === saved.activeId) ? saved.activeId : drafts[0]!.id;
      return { drafts, activeId };
    }
  } catch {
    // Unreadable: start fresh.
  }
  const draft = newDraft();
  return { drafts: [draft], activeId: draft.id };
}

function save(storage: Storage | undefined, state: Saved): void {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Too large (for example a big file in a body): keep working without saving files.
    try {
      const light = state.drafts.map((d) => ({
        ...d,
        body: {
          ...d.body,
          binary: undefined,
          multipart: d.body.multipart.map((r) => ({ ...r, file: undefined })),
        },
      }));
      storage?.setItem(STORAGE_KEY, JSON.stringify({ ...state, drafts: light }));
    } catch {
      /* storage unavailable */
    }
  }
}

/**
 * Open request tabs (FR-REQ-8), their responses, and sending/cancelling (FR-REQ-7). Drafts survive a reload;
 * saving to collections comes with workspaces (M2).
 */
export function useRequestTabs(storage: Storage | undefined) {
  const [state, setState] = useState<Saved>(() => load(storage));
  const [responses, setResponses] = useState<Record<string, ResponseState>>({});
  const inFlight = useRef(new Map<string, AbortController>());

  useEffect(() => save(storage, state), [storage, state]);

  const active = state.drafts.find((d) => d.id === state.activeId) ?? state.drafts[0]!;

  const update = useCallback((draft: RequestDraft) => {
    setState((s) => ({ ...s, drafts: s.drafts.map((d) => (d.id === draft.id ? draft : d)) }));
  }, []);

  /** Opens a new tab: blank, or with the given request (from history). */
  const open = useCallback((from?: RequestDraft) => {
    const draft = from ?? newDraft();
    setState((s) => ({ drafts: [...s.drafts, draft], activeId: draft.id }));
  }, []);

  const select = useCallback((id: string) => setState((s) => ({ ...s, activeId: id })), []);

  /** Merges fields into a tab without losing edits made meanwhile (for saves that finish later). */
  const patch = useCallback((id: string, fields: Partial<RequestDraft>) => {
    setState((s) => ({ ...s, drafts: s.drafts.map((d) => (d.id === id ? { ...d, ...fields } : d)) }));
  }, []);

  /** Changes every tab at once, for example when files move on disk. */
  const mapDrafts = useCallback((fn: (draft: RequestDraft) => RequestDraft) => {
    setState((s) => ({ ...s, drafts: s.drafts.map(fn) }));
  }, []);

  /** Replaces a tab's request, keeping the tab (for "load the disk version"). */
  const replace = useCallback((id: string, draft: RequestDraft) => {
    setState((s) => ({ ...s, drafts: s.drafts.map((d) => (d.id === id ? { ...draft, id } : d)) }));
  }, []);

  const close = useCallback((id: string) => {
    inFlight.current.get(id)?.abort();
    setState((s) => {
      const index = s.drafts.findIndex((d) => d.id === id);
      const drafts = s.drafts.filter((d) => d.id !== id);
      if (drafts.length === 0) {
        const fresh = newDraft();
        return { drafts: [fresh], activeId: fresh.id };
      }
      const activeId = s.activeId === id ? drafts[Math.max(0, index - 1)]!.id : s.activeId;
      return { drafts, activeId };
    });
  }, []);

  /** Sends a tab's request. `prepare` can adjust it first, for example with inherited auth (FR-COL-3). */
  const send = useCallback(
    async (draft: RequestDraft, prepare?: (wire: WireRequest) => Promise<WireRequest>) => {
      inFlight.current.get(draft.id)?.abort();
      const controller = new AbortController();
      inFlight.current.set(draft.id, controller);
      setResponses((r) => ({ ...r, [draft.id]: { kind: 'sending', startedAt: Date.now() } }));
      let wire = toWire(draft);
      if (prepare) wire = await prepare(wire).catch(() => wire);
      const result = await sendViaServer(wire, controller.signal);
      if (inFlight.current.get(draft.id) !== controller) return; // a newer send replaced this one
      inFlight.current.delete(draft.id);
      setResponses((r) => ({
        ...r,
        [draft.id]: result.ok
          ? { kind: 'done', response: result.response, id: Date.now() }
          : { kind: 'failed', error: result.error },
      }));
    },
    [],
  );

  const cancel = useCallback((id: string) => inFlight.current.get(id)?.abort(), []);

  return {
    drafts: state.drafts,
    active,
    response: responses[active.id] ?? ({ kind: 'idle' } as ResponseState),
    update,
    open,
    select,
    patch,
    replace,
    mapDrafts,
    close,
    send,
    cancel,
  };
}
