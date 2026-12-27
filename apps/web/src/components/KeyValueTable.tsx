import { X } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { newId, type Row } from '../request/model.js';
import styles from './Editor.module.css';
import { VariableInput } from './VariableInput.js';

interface KeyValueTableProps<R extends Row> {
  rows: R[];
  onChange: (rows: R[]) => void;
  /** Makes a new row when the user types in the blank last row. */
  create: (row: Row) => R;
  label: string;
  namePlaceholder?: string;
  valuePlaceholder?: string;
  /** Suggestions for the name column (FR-REQ-3 header autocomplete). */
  nameSuggestions?: readonly string[];
  /** Replaces the value cell, for example with a file picker. */
  renderValue?: (row: R, update: (patch: Partial<R>) => void) => ReactNode;
  /** Extra cell before the value, for example a text/file switch. */
  renderExtra?: (row: R, update: (patch: Partial<R>) => void) => ReactNode;
}

/** Editable rows with an on/off switch per row. A blank row at the end adds new rows as you type. */
export function KeyValueTable<R extends Row>(props: KeyValueTableProps<R>) {
  const { rows, onChange, create, label, nameSuggestions, renderValue, renderExtra } = props;
  const listId = useId();
  // The blank row's id becomes the new row's id, so React keeps the same input and the cursor stays put.
  const [blankId, setBlankId] = useState(newId);
  const blank: Row = { id: blankId, name: '', value: '', enabled: true };

  const update = (id: string, patch: Partial<R>) => {
    if (id === blankId) {
      onChange([...rows, create({ ...blank, ...patch })]);
      setBlankId(newId());
    } else {
      onChange(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
    }
  };
  const remove = (id: string) => onChange(rows.filter((row) => row.id !== id));

  return (
    <div className={styles.table} role="table" aria-label={label}>
      {nameSuggestions ? (
        <datalist id={listId}>
          {nameSuggestions.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      ) : null}
      {[...rows, blank as R].map((row) => {
        const isBlank = row.id === blankId;
        const patch = (p: Partial<R>) => update(row.id, p);
        return (
          <div key={row.id} role="row" className={`${styles.row} ${row.enabled ? '' : styles.rowOff}`}>
            <span role="cell" className={styles.checkCell}>
              {isBlank ? null : (
                <input
                  type="checkbox"
                  checked={row.enabled}
                  onChange={(e) => patch({ enabled: e.target.checked } as Partial<R>)}
                  aria-label={`Use ${row.name || 'this row'}`}
                />
              )}
            </span>
            <span role="cell" className={styles.nameCell}>
              <VariableInput
                className={styles.input}
                value={row.name}
                placeholder={props.namePlaceholder ?? 'Name'}
                list={nameSuggestions ? listId : undefined}
                spellCheck={false}
                aria-label="Name"
                onChange={(e) => patch({ name: e.target.value } as Partial<R>)}
              />
            </span>
            {renderExtra ? (
              <span role="cell" className={styles.extraCell}>
                {renderExtra(row, patch)}
              </span>
            ) : null}
            <span role="cell" className={styles.valueCell}>
              {renderValue ? (
                renderValue(row, patch)
              ) : (
                <VariableInput
                  className={styles.input}
                  value={row.value}
                  placeholder={props.valuePlaceholder ?? 'Value'}
                  spellCheck={false}
                  aria-label="Value"
                  onChange={(e) => patch({ value: e.target.value } as Partial<R>)}
                />
              )}
            </span>
            <span role="cell" className={styles.removeCell}>
              {isBlank ? null : (
                <button
                  type="button"
                  className={styles.iconButton}
                  onClick={() => remove(row.id)}
                  aria-label={`Remove ${row.name || 'row'}`}
                  title="Remove"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}
