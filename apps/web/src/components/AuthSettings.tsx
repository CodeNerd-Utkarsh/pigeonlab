import { VariableInput } from './VariableInput.js';
import type { Inherited } from '@pigeonlab/engine/workspace';
import type { AuthMode, RequestDraft } from '../request/model.js';
import styles from './Editor.module.css';

type AuthState = RequestDraft['auth'];
type Settings = RequestDraft['settings'];

const AUTH_MODES: { id: AuthMode; label: string }[] = [
  { id: 'inherit', label: 'Inherit from parent' },
  { id: 'none', label: 'No auth' },
  { id: 'basic', label: 'Basic' },
  { id: 'bearer', label: 'Bearer token' },
  { id: 'apikey', label: 'API key' },
];

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className={styles.field}>
      <span className={styles.fieldLabel}>{label}</span>
      {children}
    </label>
  );
}

/** Auth: none, Basic, Bearer, API key in a header or the query (FR-REQ-5). */
const AUTH_LABEL = { basic: 'Basic', bearer: 'Bearer token', apikey: 'API key', none: 'No auth' } as const;

/** One line saying what an inherited auth is, without showing the secret. */
export function describeAuth(auth: NonNullable<Inherited['auth']>['auth']): string {
  if (auth.type === 'basic') return `Basic, user ${auth.username || '(empty)'}`;
  if (auth.type === 'apikey') return `API key ${auth.name} in the ${auth.in}`;
  return AUTH_LABEL[auth.type];
}

export function AuthEditor({
  auth,
  onChange,
  inherited,
  parentLabel = 'the parent',
  allowInherit = true,
}: {
  auth: AuthState;
  onChange: (auth: AuthState) => void;
  /** What `inherit` resolves to; `undefined` while unknown or outside a collection. */
  inherited?: Inherited['auth'] | null;
  parentLabel?: string;
  /** False for a collection: nothing is above it. */
  allowInherit?: boolean;
}) {
  return (
    <div className={styles.form}>
      <Field label="Type">
        <select
          className={styles.select}
          value={auth.mode}
          onChange={(e) => onChange({ ...auth, mode: e.target.value as AuthMode })}
        >
          {AUTH_MODES.filter((m) => allowInherit || m.id !== 'inherit').map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      </Field>
      {auth.mode === 'none' ? (
        <p className={styles.hint}>No credentials are added, even if {parentLabel} has some.</p>
      ) : null}
      {auth.mode === 'inherit' ? (
        <p className={styles.hint}>
          {inherited ? (
            <>
              Uses <strong>{describeAuth(inherited.auth)}</strong> from <strong>{inherited.from}</strong>.
            </>
          ) : inherited === null ? (
            `Nothing to inherit: ${parentLabel} has no auth, so no credentials are added.`
          ) : (
            'Takes the auth of the collection or folder this request is saved in. Unsaved requests send none.'
          )}
        </p>
      ) : null}
      {auth.mode === 'basic' ? (
        <>
          <Field label="Username">
            <VariableInput
              className={styles.input}
              value={auth.basic.username}
              autoComplete="off"
              onChange={(e) => onChange({ ...auth, basic: { ...auth.basic, username: e.target.value } })}
            />
          </Field>
          <Field label="Password">
            <input
              className={styles.input}
              type="password"
              value={auth.basic.password}
              autoComplete="off"
              onChange={(e) => onChange({ ...auth, basic: { ...auth.basic, password: e.target.value } })}
            />
          </Field>
        </>
      ) : null}
      {auth.mode === 'bearer' ? (
        <Field label="Token">
          <input
            className={`${styles.input} ${styles.mono}`}
            type="password"
            value={auth.bearer.token}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => onChange({ ...auth, bearer: { token: e.target.value } })}
          />
        </Field>
      ) : null}
      {auth.mode === 'apikey' ? (
        <>
          <Field label="Key name">
            <VariableInput
              className={styles.input}
              value={auth.apikey.name}
              spellCheck={false}
              onChange={(e) => onChange({ ...auth, apikey: { ...auth.apikey, name: e.target.value } })}
            />
          </Field>
          <Field label="Value">
            <input
              className={`${styles.input} ${styles.mono}`}
              type="password"
              value={auth.apikey.value}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => onChange({ ...auth, apikey: { ...auth.apikey, value: e.target.value } })}
            />
          </Field>
          <Field label="Send in">
            <select
              className={styles.select}
              value={auth.apikey.in}
              onChange={(e) =>
                onChange({ ...auth, apikey: { ...auth.apikey, in: e.target.value as 'header' | 'query' } })
              }
            >
              <option value="header">Header</option>
              <option value="query">Query params</option>
            </select>
          </Field>
        </>
      ) : null}
    </div>
  );
}

/** Timeout, redirects, TLS, proxy and custom CA (FR-REQ-6). */
export function SettingsEditor({
  settings,
  onChange,
}: {
  settings: Settings;
  onChange: (s: Settings) => void;
}) {
  const set = (patch: Partial<Settings>) => onChange({ ...settings, ...patch });
  const whole = (text: string) => Math.max(0, Math.floor(Number(text) || 0));
  return (
    <div className={styles.form}>
      <Field label="Timeout (ms, 0 = none)">
        <input
          className={styles.input}
          type="number"
          min={0}
          step={1000}
          value={settings.timeoutMs}
          onChange={(e) => set({ timeoutMs: whole(e.target.value) })}
        />
      </Field>
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={settings.followRedirects}
          onChange={(e) => set({ followRedirects: e.target.checked })}
        />
        Follow redirects
      </label>
      {settings.followRedirects ? (
        <Field label="Maximum redirects">
          <input
            className={styles.input}
            type="number"
            min={0}
            value={settings.maxRedirects}
            onChange={(e) => set({ maxRedirects: whole(e.target.value) })}
          />
        </Field>
      ) : null}
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={settings.verifyTls}
          onChange={(e) => set({ verifyTls: e.target.checked })}
        />
        Verify TLS certificates
      </label>
      {settings.verifyTls ? null : (
        <p className={styles.warning} role="alert">
          Certificate checks are off. Anyone on the network could read or change this request. Use this only
          for local testing.
        </p>
      )}
      <Field label="Proxy">
        <select
          className={styles.select}
          value={settings.proxy}
          onChange={(e) => set({ proxy: e.target.value as Settings['proxy'] })}
        >
          <option value="env">System (HTTP_PROXY, HTTPS_PROXY, NO_PROXY)</option>
          <option value="none">No proxy</option>
          <option value="url">Custom proxy</option>
        </select>
      </Field>
      {settings.proxy === 'url' ? (
        <Field label="Proxy URL">
          <input
            className={`${styles.input} ${styles.mono}`}
            value={settings.proxyUrl}
            placeholder="http://proxy.local:3128"
            spellCheck={false}
            onChange={(e) => set({ proxyUrl: e.target.value })}
          />
        </Field>
      ) : null}
      <Field label="Extra CA certificates (PEM)">
        <textarea
          className={`${styles.input} ${styles.mono} ${styles.textarea}`}
          value={settings.caCertificates}
          placeholder="-----BEGIN CERTIFICATE-----"
          spellCheck={false}
          onChange={(e) => set({ caCertificates: e.target.value })}
        />
      </Field>
    </div>
  );
}
