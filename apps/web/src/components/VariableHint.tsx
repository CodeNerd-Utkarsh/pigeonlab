import type { VariableInfo } from '@pigeonlab/engine/variables';
import { SCOPE_LABEL } from '../variables/context.js';
import styles from './Variables.module.css';

/** The card shown when hovering `{{name}}`: its value and where it comes from (FR-ENV-4). */
export function VariableCard({ name, info }: { name: string; info: VariableInfo }) {
  const masked = info.kind === 'defined' && info.secret;
  return (
    <div className={styles.card}>
      <div className={styles.cardName}>{`{{${name}}}`}</div>
      {info.kind === 'defined' ? (
        <>
          <div className={styles.cardValue}>{masked ? '••••••••' : info.resolved || <em>empty</em>}</div>
          {!masked && info.resolved !== info.value ? (
            <div className={styles.cardRaw}>{info.value}</div>
          ) : null}
          <div className={styles.cardFrom}>
            {SCOPE_LABEL[info.scope]} · {info.from}
            {masked ? ' · secret' : ''}
          </div>
          {info.unresolved.length ? (
            <div className={styles.cardMissing}>
              Uses undefined {info.unresolved.map((n) => `{{${n}}}`).join(', ')}
            </div>
          ) : null}
        </>
      ) : info.kind === 'dynamic' ? (
        <>
          <div className={styles.cardValue}>{info.description}</div>
          <div className={styles.cardFrom}>Built-in · a new value on every send</div>
        </>
      ) : (
        <div className={styles.cardMissing}>
          Not defined. It is sent as typed unless the request, its folder or collection, the active
          environment or the globals define it.
        </div>
      )}
    </div>
  );
}
