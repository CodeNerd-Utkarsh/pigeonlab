import { Check, Copy } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { WireResponse } from '../api/types.js';
import {
  HEX_LIMIT,
  PRETTY_LIMIT,
  VIEW_LIMIT,
  bodyBytes,
  bodyKind,
  decodeText,
  headerValue,
  hexDump,
  parseCookies,
  prettyJson,
  prettyMarkup,
  suggestedFileName,
  type BodyKind,
} from '../response/decode.js';
import { formatSize } from './BodyEditor.js';
import { CodeEditor, type CodeLanguage } from './CodeEditor.js';
import styles from './Viewer.module.css';

type Tab = 'body' | 'headers' | 'cookies' | 'timings' | 'redirects';
/** Above this many characters, lines are not wrapped: wrapping one huge line would draw all of it. */
const WRAP_LIMIT = 512 * 1024;

type View = 'pretty' | 'raw' | 'preview' | 'hex';

export const formatMs = (ms: number) =>
  ms < 1000 ? `${ms < 10 ? ms.toFixed(1) : Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} s`;

const LANGUAGE: Record<BodyKind, CodeLanguage> = {
  json: 'json',
  xml: 'xml',
  html: 'html',
  text: 'text',
  image: 'text',
  binary: 'text',
};

function useCopied(): [string | undefined, (label: string, text: string) => void] {
  const [copied, setCopied] = useState<string>();
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(undefined), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  return [
    copied,
    (label, text) => {
      void navigator.clipboard.writeText(text).then(() => setCopied(label));
    },
  ];
}

function BodyTab({ res }: { res: WireResponse }) {
  const bytes = useMemo(() => bodyBytes(res), [res]);
  const contentType = headerValue(res, 'content-type');
  const kind = bodyKind(contentType, bytes);
  const truncated = bytes.length > VIEW_LIMIT;
  const text = useMemo(
    () =>
      kind === 'binary' || kind === 'image'
        ? ''
        : decodeText(truncated ? bytes.subarray(0, VIEW_LIMIT) : bytes, contentType),
    [bytes, kind, truncated, contentType],
  );
  const canPretty =
    (kind === 'json' || kind === 'xml' || kind === 'html') && !truncated && bytes.length <= PRETTY_LIMIT;
  const canPreview = kind === 'html' || kind === 'image';
  const [view, setView] = useState<View>(() =>
    kind === 'binary' ? 'hex' : kind === 'image' ? 'preview' : canPretty ? 'pretty' : 'raw',
  );
  const [path, setPath] = useState<string>();
  const [copied, copy] = useCopied();

  const pretty = useMemo(() => {
    if (!canPretty) return text;
    return kind === 'json' ? (prettyJson(text) ?? text) : prettyMarkup(text);
  }, [canPretty, kind, text]);

  const imageUrl = useMemo(
    () =>
      kind === 'image'
        ? URL.createObjectURL(new Blob([bytes as BlobPart], { type: contentType ?? '' }))
        : undefined,
    [kind, bytes, contentType],
  );
  useEffect(() => () => (imageUrl ? URL.revokeObjectURL(imageUrl) : undefined), [imageUrl]);

  const save = () => {
    const url = URL.createObjectURL(
      new Blob([bytes as BlobPart], { type: contentType ?? 'application/octet-stream' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = suggestedFileName(res, kind);
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const views: { id: View; label: string; show: boolean }[] = [
    { id: 'pretty', label: 'Pretty', show: canPretty },
    { id: 'raw', label: 'Raw', show: kind !== 'binary' && kind !== 'image' },
    { id: 'preview', label: 'Preview', show: canPreview },
    { id: 'hex', label: 'Hex', show: true },
  ];

  return (
    <div className={styles.bodyTab}>
      <div className={styles.toolbar}>
        <div className={styles.segmented} role="radiogroup" aria-label="Body view">
          {views
            .filter((v) => v.show)
            .map((v) => (
              <button
                key={v.id}
                type="button"
                role="radio"
                aria-checked={view === v.id}
                className={styles.segment}
                onClick={() => setView(v.id)}
              >
                {v.label}
              </button>
            ))}
        </div>
        {view === 'pretty' || view === 'raw' ? (
          <span className={styles.hint}>
            <kbd className={styles.kbd}>Ctrl</kbd>/<kbd className={styles.kbd}>⌘</kbd>+
            <kbd className={styles.kbd}>F</kbd> to search
          </span>
        ) : null}
        <span className={styles.spacer} />
        {kind === 'json' && view === 'pretty' && path ? (
          <button
            type="button"
            className={styles.pathButton}
            onClick={() => copy('path', path)}
            title="Copy this path"
          >
            <code>{path}</code>
            {copied === 'path' ? <Check size={13} aria-label="Copied" /> : null}
          </button>
        ) : null}
        {text ? (
          <button
            type="button"
            className={styles.smallButton}
            onClick={() => copy('body', view === 'pretty' ? pretty : text)}
          >
            {copied === 'body' ? (
              <>
                <Check size={14} aria-hidden="true" /> Copied
              </>
            ) : (
              <>
                <Copy size={14} aria-hidden="true" /> Copy
              </>
            )}
          </button>
        ) : null}
        <button type="button" className={styles.smallButton} onClick={save} disabled={bytes.length === 0}>
          Save…
        </button>
      </div>
      {truncated ? (
        <p className={styles.notice} role="status">
          This response is {formatSize(bytes.length)}. Only the first {formatSize(VIEW_LIMIT)} are shown;{' '}
          <button type="button" className={styles.linkButton} onClick={save}>
            save it
          </button>{' '}
          to get all of it.
        </p>
      ) : null}
      {bytes.length === 0 ? <p className={styles.empty}>The response has no body.</p> : null}
      {bytes.length > 0 && (view === 'pretty' || view === 'raw') ? (
        <div className={styles.code}>
          <CodeEditor
            key={view}
            label="Response body"
            // Highlighting a body too large to pretty-print costs seconds of parsing for little gain.
            language={bytes.length <= PRETTY_LIMIT ? LANGUAGE[kind] : 'text'}
            value={view === 'pretty' ? pretty : text}
            readOnly
            wrap={(view === 'pretty' ? pretty : text).length <= WRAP_LIMIT}
            onPath={setPath}
          />
        </div>
      ) : null}
      {bytes.length > 0 && view === 'preview' && kind === 'html' ? (
        // No scripts, forms or navigation: the page is shown, never run (FR-RES-3).
        <iframe className={styles.preview} title="HTML preview" sandbox="" srcDoc={text} />
      ) : null}
      {view === 'preview' && imageUrl ? (
        <div className={styles.imagePreview}>
          <img src={imageUrl} alt="Response image" />
        </div>
      ) : null}
      {bytes.length > 0 && view === 'hex' ? (
        <div className={styles.hexWrap}>
          {bytes.length > HEX_LIMIT ? (
            <p className={styles.notice}>
              Showing the first {formatSize(HEX_LIMIT)} of {formatSize(bytes.length)}.
            </p>
          ) : null}
          <pre className={styles.hex}>{hexDump(bytes)}</pre>
        </div>
      ) : null}
    </div>
  );
}

function HeadersTab({ headers }: { headers: WireResponse['headers'] }) {
  const [copied, copy] = useCopied();
  return (
    <table className={styles.table}>
      <thead>
        <tr>
          <th scope="col">Name</th>
          <th scope="col">Value</th>
        </tr>
      </thead>
      <tbody>
        {headers.map(([name, value], i) => (
          <tr key={`${name}-${i}`}>
            <td className={styles.name}>{name}</td>
            <td className={styles.value}>
              <span>{value}</span>
              <button
                type="button"
                className={styles.copyCell}
                onClick={() => copy(`${i}`, value)}
                aria-label={`Copy ${name}`}
              >
                {copied === `${i}` ? <Check size={13} aria-label="Copied" /> : 'Copy'}
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function CookiesTab({ res }: { res: WireResponse }) {
  const cookies = parseCookies(res);
  if (cookies.length === 0) return <p className={styles.empty}>The response set no cookies.</p>;
  return (
    <table className={styles.table}>
      <thead>
        <tr>
          {['Name', 'Value', 'Domain', 'Path', 'Expires', 'Flags'].map((h) => (
            <th key={h} scope="col">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {cookies.map((c, i) => (
          <tr key={`${c.name}-${i}`}>
            <td className={styles.name}>{c.name}</td>
            <td className={styles.value}>{c.value}</td>
            <td>{c.domain ?? '—'}</td>
            <td>{c.path ?? '—'}</td>
            <td>{c.maxAge ? `in ${c.maxAge} s` : (c.expires ?? 'Session')}</td>
            <td>
              {[c.secure && 'Secure', c.httpOnly && 'HttpOnly', c.sameSite && `SameSite=${c.sameSite}`]
                .filter(Boolean)
                .join(', ') || '—'}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const PHASES = [
  { id: 'redirect', label: 'Redirects' },
  { id: 'dns', label: 'DNS lookup' },
  { id: 'connect', label: 'TCP connect' },
  { id: 'tls', label: 'TLS handshake' },
  { id: 'ttfb', label: 'Waiting (TTFB)' },
  { id: 'download', label: 'Download' },
] as const;

function TimingsTab({ res }: { res: WireResponse }) {
  const t = res.timings;
  // Each phase starts where the ones before it end.
  const starts = PHASES.map((_, i) => PHASES.slice(0, i).reduce((sum, p) => sum + t[p.id], 0));
  return (
    <div className={styles.timings}>
      <div className={styles.waterfall} role="table" aria-label="Timing phases">
        {PHASES.map((phase, i) => {
          const ms = t[phase.id];
          const left = t.total > 0 ? ((starts[i] ?? 0) / t.total) * 100 : 0;
          const width = t.total > 0 ? (ms / t.total) * 100 : 0;
          return (
            <div key={phase.id} className={styles.phase} role="row">
              <span role="cell" className={styles.phaseLabel}>
                {phase.label}
              </span>
              <span role="cell" className={styles.track}>
                <span
                  className={`${styles.bar} ${styles[`bar_${phase.id}`]}`}
                  style={{ left: `${left}%`, width: `max(${width}%, ${ms > 0 ? 2 : 0}px)` }}
                />
              </span>
              <span role="cell" className={styles.phaseValue}>
                {ms > 0 ? formatMs(ms) : '—'}
              </span>
            </div>
          );
        })}
        <div className={`${styles.phase} ${styles.totalRow}`} role="row">
          <span role="cell" className={styles.phaseLabel}>
            Total
          </span>
          <span role="cell" />
          <span role="cell" className={styles.phaseValue}>
            {formatMs(t.total)}
          </span>
        </div>
      </div>
      <dl className={styles.facts}>
        <dt>Size</dt>
        <dd>
          {formatSize(res.size.body)} body · {formatSize(res.size.headers)} headers
        </dd>
        <dt>HTTP</dt>
        <dd>
          {res.method} · HTTP/{res.httpVersion}
        </dd>
        {res.proxy ? (
          <>
            <dt>Proxy</dt>
            <dd>{res.proxy}</dd>
          </>
        ) : null}
        {res.tls ? (
          <>
            <dt>TLS</dt>
            <dd>
              {res.tls.protocol} · {res.tls.cipher}
            </dd>
            <dt>Certificate</dt>
            <dd>
              {res.tls.authorized ? (
                <span className={styles.ok}>Verified</span>
              ) : (
                <span className={styles.bad}>
                  Not verified ({res.tls.authorizationError ?? 'unknown reason'})
                </span>
              )}
              {res.tls.certificate ? (
                <>
                  <br />
                  {res.tls.certificate.subject}, issued by {res.tls.certificate.issuer}
                  <br />
                  Valid until {res.tls.certificate.validTo}
                </>
              ) : null}
            </dd>
          </>
        ) : null}
      </dl>
    </div>
  );
}

function RedirectsTab({ res }: { res: WireResponse }) {
  return (
    <ol className={styles.redirects}>
      {res.redirects.map((hop, i) => (
        <li key={i}>
          <span className={styles.hopStatus}>{hop.status}</span>
          <span className={styles.hopMethod}>{hop.method}</span>
          <span className={styles.hopUrl}>{hop.url}</span>
          <span className={styles.hopTime}>{formatMs(hop.time)}</span>
        </li>
      ))}
      <li className={styles.finalHop}>
        <span className={styles.hopStatus}>{res.status}</span>
        <span className={styles.hopMethod}>{res.method}</span>
        <span className={styles.hopUrl}>{res.url}</span>
        <span className={styles.hopTime}>final</span>
      </li>
    </ol>
  );
}

/** The full response: status line, body views, headers, cookies, timings and redirects (FR-RES-1..8). */
export function ResponseViewer({ res }: { res: WireResponse }) {
  const [tab, setTab] = useState<Tab>('body');
  const cookies = res.headers.filter(([n]) => n.toLowerCase() === 'set-cookie').length;
  const tone = res.status >= 500 ? 'bad' : res.status >= 400 ? 'warn' : res.status >= 300 ? 'info' : 'good';
  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'body', label: 'Body' },
    { id: 'headers', label: 'Headers', count: res.headers.length },
    { id: 'cookies', label: 'Cookies', count: cookies },
    { id: 'timings', label: 'Timings' },
    ...(res.redirects.length > 0
      ? [{ id: 'redirects' as const, label: 'Redirects', count: res.redirects.length }]
      : []),
  ];

  return (
    <div className={styles.viewer}>
      <div className={styles.meta} aria-live="polite">
        <span className={`${styles.status} ${styles[`status_${tone}`]}`}>
          {res.status} {res.statusText}
        </span>
        <button
          type="button"
          className={styles.metaButton}
          onClick={() => setTab('timings')}
          title="Show timings"
        >
          {formatMs(res.timings.total)}
        </button>
        <span
          className={styles.metaItem}
          title={`Body ${formatSize(res.size.body)}, headers ${formatSize(res.size.headers)}`}
        >
          {formatSize(res.size.body + res.size.headers)}
        </span>
        {res.tls && !res.tls.authorized ? <span className={styles.badgeWarn}>TLS not verified</span> : null}
      </div>
      <div className={styles.tabs} role="tablist" aria-label="Response parts">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={styles.tab}
            onClick={() => setTab(t.id)}
          >
            {t.label}
            {t.count ? <span className={styles.count}>{t.count}</span> : null}
          </button>
        ))}
      </div>
      <div className={styles.panel} role="tabpanel">
        {tab === 'body' ? <BodyTab res={res} /> : null}
        {tab === 'headers' ? <HeadersTab headers={res.headers} /> : null}
        {tab === 'cookies' ? <CookiesTab res={res} /> : null}
        {tab === 'timings' ? <TimingsTab res={res} /> : null}
        {tab === 'redirects' ? <RedirectsTab res={res} /> : null}
      </div>
    </div>
  );
}
