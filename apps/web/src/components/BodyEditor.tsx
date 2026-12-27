import { useVariables } from '../variables/context.js';
import { useRef } from 'react';
import type { RawLanguage } from '../api/types.js';
import {
  emptyMultipartRow,
  readFile,
  type BodyMode,
  type FileValue,
  type MultipartRow,
  type RequestDraft,
} from '../request/model.js';
import { CodeEditor } from './CodeEditor.js';
import { KeyValueTable } from './KeyValueTable.js';
import styles from './Editor.module.css';

type Body = RequestDraft['body'];

const MODES: { id: BodyMode; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'raw', label: 'Raw' },
  { id: 'urlencoded', label: 'Form (URL-encoded)' },
  { id: 'multipart', label: 'Multipart form' },
  { id: 'binary', label: 'Binary file' },
];

const LANGUAGES: { id: RawLanguage; label: string; contentType: string }[] = [
  { id: 'json', label: 'JSON', contentType: 'application/json' },
  { id: 'text', label: 'Text', contentType: 'text/plain' },
  { id: 'xml', label: 'XML', contentType: 'application/xml' },
  { id: 'html', label: 'HTML', contentType: 'text/html' },
];

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function FilePicker({
  file,
  onPick,
  label,
}: {
  file?: FileValue | undefined;
  onPick: (file: FileValue) => void;
  label: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <span className={styles.filePicker}>
      <button type="button" className={styles.smallButton} onClick={() => input.current?.click()}>
        {file ? 'Change file' : 'Choose file'}
      </button>
      <span className={styles.fileName} title={file?.fileName}>
        {file ? `${file.fileName} · ${formatSize(file.size)}` : 'No file chosen'}
      </span>
      <input
        ref={input}
        type="file"
        hidden
        aria-label={label}
        onChange={async (e) => {
          const picked = e.target.files?.[0];
          if (picked) onPick(await readFile(picked));
          e.target.value = '';
        }}
      />
    </span>
  );
}

/** Body types: none, raw with highlighting, URL-encoded, multipart with files, binary (FR-REQ-4). */
export function BodyEditor({ body, onChange }: { body: Body; onChange: (body: Body) => void }) {
  const variables = useVariables();
  const set = (patch: Partial<Body>) => onChange({ ...body, ...patch });
  const autoType =
    body.mode === 'raw'
      ? LANGUAGES.find((l) => l.id === body.raw.language)?.contentType
      : body.mode === 'urlencoded'
        ? 'application/x-www-form-urlencoded'
        : body.mode === 'multipart'
          ? 'multipart/form-data (with a boundary)'
          : body.mode === 'binary'
            ? body.binary?.contentType || 'application/octet-stream'
            : undefined;

  return (
    <div className={styles.bodyEditor}>
      <div className={styles.toolbar}>
        <div className={styles.segmented} role="radiogroup" aria-label="Body type">
          {MODES.map((mode) => (
            <button
              key={mode.id}
              type="button"
              role="radio"
              aria-checked={body.mode === mode.id}
              className={styles.segment}
              onClick={() => set({ mode: mode.id })}
            >
              {mode.label}
            </button>
          ))}
        </div>
        {body.mode === 'raw' ? (
          <>
            <select
              className={styles.select}
              value={body.raw.language}
              aria-label="Raw body language"
              onChange={(e) => set({ raw: { ...body.raw, language: e.target.value as RawLanguage } })}
            >
              {LANGUAGES.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>
            {body.raw.language === 'json' ? (
              <button
                type="button"
                className={styles.smallButton}
                onClick={() => {
                  try {
                    set({ raw: { ...body.raw, text: JSON.stringify(JSON.parse(body.raw.text), null, 2) } });
                  } catch {
                    /* not valid JSON yet; leave it */
                  }
                }}
              >
                Format
              </button>
            ) : null}
          </>
        ) : null}
        {autoType ? (
          <span className={styles.hint}>
            Content-Type: <code>{autoType}</code>
            {body.mode === 'multipart' ? null : ' unless set in Headers'}
          </span>
        ) : null}
      </div>

      {body.mode === 'none' ? <p className={styles.empty}>This request has no body.</p> : null}
      {body.mode === 'raw' ? (
        <div className={styles.codeWrap}>
          <CodeEditor
            label="Request body"
            language={body.raw.language}
            value={body.raw.text}
            placeholder={body.raw.language === 'json' ? '{ "key": "value" }' : ''}
            variables={variables}
            onChange={(text) => set({ raw: { ...body.raw, text } })}
          />
        </div>
      ) : null}
      {body.mode === 'urlencoded' ? (
        <KeyValueTable
          label="Form fields"
          rows={body.urlencoded}
          create={(row) => row}
          onChange={(urlencoded) => set({ urlencoded })}
        />
      ) : null}
      {body.mode === 'multipart' ? (
        <KeyValueTable<MultipartRow>
          label="Multipart fields"
          rows={body.multipart}
          create={(row) => ({ ...emptyMultipartRow(), ...row })}
          onChange={(multipart) => set({ multipart })}
          renderExtra={(row, update) => (
            <select
              className={styles.select}
              value={row.kind}
              aria-label="Field type"
              onChange={(e) => update({ kind: e.target.value as 'text' | 'file' })}
            >
              <option value="text">Text</option>
              <option value="file">File</option>
            </select>
          )}
          renderValue={(row, update) =>
            row.kind === 'file' ? (
              <FilePicker label="Field file" file={row.file} onPick={(file) => update({ file })} />
            ) : (
              <input
                className={styles.input}
                value={row.value}
                placeholder="Value"
                aria-label="Value"
                onChange={(e) => update({ value: e.target.value })}
              />
            )
          }
        />
      ) : null}
      {body.mode === 'binary' ? (
        <div className={styles.padded}>
          <FilePicker label="Body file" file={body.binary} onPick={(binary) => set({ binary })} />
        </div>
      ) : null}
    </div>
  );
}
