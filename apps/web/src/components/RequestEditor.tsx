import { CodeXml } from 'lucide-react';
import { looksLikeCurl } from '@pigeonlab/engine/curl';
import { VariableInput } from './VariableInput.js';
import type { Inherited } from '@pigeonlab/engine/workspace';
import { useMemo, useState } from 'react';
import { METHODS, type RequestDraft, type Row } from '../request/model.js';
import { parseQuery, withQuery } from '../request/query.js';
import { AuthEditor, SettingsEditor } from './AuthSettings.js';
import { BodyEditor } from './BodyEditor.js';
import { KeyValueTable } from './KeyValueTable.js';
import styles from './Editor.module.css';

type Section = 'params' | 'headers' | 'body' | 'auth' | 'variables' | 'settings';

/** Common request headers for name autocomplete (FR-REQ-3). */
const HEADER_NAMES = [
  'Accept',
  'Accept-Encoding',
  'Accept-Language',
  'Authorization',
  'Cache-Control',
  'Content-Type',
  'Cookie',
  'If-Match',
  'If-Modified-Since',
  'If-None-Match',
  'Origin',
  'Pragma',
  'Range',
  'Referer',
  'User-Agent',
  'X-API-Key',
  'X-Correlation-ID',
  'X-Request-ID',
  'X-Requested-With',
] as const;

interface RequestEditorProps {
  draft: RequestDraft;
  onChange: (draft: RequestDraft) => void;
  sending: boolean;
  onSend: () => void;
  /** Save to the workspace (Ctrl/⌘ + S). */
  onSave?: () => void;
  /** Shows the request as code (FR-IMP-2). */
  onCode?: () => void;
  /** A cURL command was pasted into the URL field (FR-IMP-1). */
  onPasteCurl?: (command: string) => void;
  /** Headers and auth from the collection and folders around a saved request (FR-COL-3). */
  inherited?: Inherited | undefined;
  onCancel: () => void;
}

/** Method, URL, send, and the Params, Headers, Body, Auth and Settings tabs (FR-REQ-1..7). */
export function RequestEditor({
  draft,
  onChange,
  sending,
  onSend,
  onCancel,
  onSave,
  onPasteCurl,
  onCode,
  inherited,
}: RequestEditorProps) {
  const [section, setSection] = useState<Section>('params');
  const [customMethod, setCustomMethod] = useState(!(METHODS as readonly string[]).includes(draft.method));
  const edit = (patch: Partial<RequestDraft>) => onChange({ ...draft, ...patch, dirty: true });

  // Enabled params come from the URL; disabled ones are kept beside it. Ids are reused by position so the
  // inputs keep focus while the URL is re-read on every keystroke.
  const [paramIds, setParamIds] = useState<Row[]>([]);
  const enabledParams = useMemo(() => parseQuery(draft.url, paramIds), [draft.url, paramIds]);
  const paramRows: Row[] = [...enabledParams, ...draft.disabledParams];
  const setParams = (rows: Row[]) => {
    setParamIds(rows.filter((row) => row.enabled));
    edit({
      url: withQuery(
        draft.url,
        rows.filter((row) => row.enabled),
      ),
      disabledParams: rows.filter((row) => !row.enabled),
    });
  };

  const count = (rows: Row[]) => rows.filter((row) => row.enabled && row.name.trim()).length;
  const sections: { id: Section; label: string; badge?: number | string | undefined }[] = [
    { id: 'params', label: 'Params', badge: count(enabledParams) },
    { id: 'headers', label: 'Headers', badge: count(draft.headers) },
    { id: 'body', label: 'Body', badge: draft.body.mode === 'none' ? undefined : '●' },
    {
      id: 'auth',
      label: 'Auth',
      badge: draft.auth.mode === 'none' || draft.auth.mode === 'inherit' ? undefined : '●',
    },
    {
      id: 'variables',
      label: 'Variables',
      badge: draft.variables.filter((v) => v.enabled && v.name.trim()).length || undefined,
    },
    { id: 'settings', label: 'Settings' },
  ];

  return (
    <div className={styles.editor}>
      <form
        className={styles.urlBar}
        onSubmit={(e) => {
          e.preventDefault();
          if (sending) onCancel();
          else onSend();
        }}
      >
        {customMethod ? (
          <input
            className={`${styles.method} ${styles.methodInput}`}
            value={draft.method}
            aria-label="Custom method"
            spellCheck={false}
            autoFocus
            onChange={(e) => edit({ method: e.target.value.toUpperCase() })}
            onBlur={() => {
              if (!draft.method.trim()) {
                setCustomMethod(false);
                edit({ method: 'GET' });
              }
            }}
          />
        ) : (
          <select
            className={styles.method}
            value={draft.method}
            aria-label="Method"
            data-method={draft.method}
            onChange={(e) => {
              if (e.target.value === '__custom') {
                setCustomMethod(true);
                edit({ method: '' });
              } else {
                edit({ method: e.target.value });
              }
            }}
          >
            {METHODS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
            <option value="__custom">Custom…</option>
          </select>
        )}
        <VariableInput
          className={styles.url}
          value={draft.url}
          placeholder="https://api.example.com/v1/items, or paste a cURL command"
          aria-label="URL"
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => edit({ url: e.target.value })}
          onPaste={(e) => {
            const text = e.clipboardData.getData('text');
            if (onPasteCurl && looksLikeCurl(text)) {
              e.preventDefault();
              onPasteCurl(text);
            }
          }}
        />
        <button
          type="submit"
          className={sending ? styles.cancelButton : styles.sendButton}
          disabled={!sending && draft.url.trim() === ''}
          title={sending ? 'Cancel (Esc)' : 'Send (Ctrl/⌘ + Enter)'}
        >
          {sending ? 'Cancel' : 'Send'}
        </button>
        {onSave ? (
          <button
            type="button"
            className={styles.saveButton}
            onClick={onSave}
            title={
              draft.source ? `Save to ${draft.source.path} (Ctrl/⌘ + S)` : 'Save to a collection (Ctrl/⌘ + S)'
            }
          >
            Save
          </button>
        ) : null}
        {onCode ? (
          <button
            type="button"
            className={styles.saveButton}
            onClick={onCode}
            title="Show as cURL, fetch or Python code"
            aria-label="Code"
          >
            <CodeXml size={16} aria-hidden="true" />
          </button>
        ) : null}
      </form>

      <div className={styles.sections} role="tablist" aria-label="Request parts">
        {sections.map((s) => (
          <button
            key={s.id}
            type="button"
            role="tab"
            aria-selected={section === s.id}
            className={styles.sectionTab}
            onClick={() => setSection(s.id)}
          >
            {s.label}
            {s.badge ? <span className={styles.badge}>{s.badge}</span> : null}
          </button>
        ))}
      </div>

      <div className={styles.sectionBody} role="tabpanel">
        {section === 'params' ? (
          <KeyValueTable label="Query params" rows={paramRows} create={(row) => row} onChange={setParams} />
        ) : null}
        {section === 'headers' ? (
          <KeyValueTable
            label="Headers"
            rows={draft.headers}
            create={(row) => row}
            onChange={(headers) => edit({ headers })}
            nameSuggestions={HEADER_NAMES}
          />
        ) : null}
        {section === 'headers' && inherited?.headers.length ? (
          <div className={styles.inherited}>
            <p className={styles.inheritedTitle}>Inherited headers</p>
            <table className={styles.inheritedTable}>
              <tbody>
                {inherited.headers.map((h) => {
                  const overridden = draft.headers.some(
                    (own) => own.enabled && own.name.trim().toLowerCase() === h.name.toLowerCase(),
                  );
                  return (
                    <tr key={h.name} className={overridden ? styles.overridden : undefined}>
                      <td className={styles.inheritedName}>{h.name}</td>
                      <td className={styles.inheritedValue}>{h.value}</td>
                      <td className={styles.inheritedFrom}>
                        {overridden ? 'replaced by this request' : `from ${h.from}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
        {section === 'body' ? <BodyEditor body={draft.body} onChange={(body) => edit({ body })} /> : null}
        {section === 'auth' ? (
          <AuthEditor
            auth={draft.auth}
            onChange={(auth) => edit({ auth })}
            inherited={draft.source ? (inherited ? (inherited.auth ?? null) : undefined) : undefined}
            parentLabel={draft.source ? 'its collection or folder' : 'the parent'}
          />
        ) : null}
        {section === 'variables' ? (
          <div>
            <p className={styles.sectionHint}>
              Request variables win over folder, collection, environment and global ones. Use them as{' '}
              <code>{'{{name}}'}</code> in the URL, params, headers, body or auth.
            </p>
            <KeyValueTable
              label="Request variables"
              rows={draft.variables}
              create={(row) => row}
              onChange={(variables) => edit({ variables })}
            />
          </div>
        ) : null}
        {section === 'settings' ? (
          <SettingsEditor settings={draft.settings} onChange={(settings) => edit({ settings })} />
        ) : null}
      </div>
    </div>
  );
}
