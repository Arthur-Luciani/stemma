import type { PracticeAttemptItem } from '../../api/types';
import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import styles from './AttemptRows.module.css';
import { shortTime } from './progress';
import { roundPct } from './result';
import { byDay } from './training';

const h = strings.practice.history;

/**
 * Uma tentativa nas listas do histórico e do Seu treino (protótipo): a hora, o BPM e a % no tempo
 * (no Seu treino, o nome do rudimento em cima), "≈ microfone" quando foi pelo microfone e,
 * à direita, limpa ou não. A marca laranja é o BPM limpo novo (só no histórico).
 */
function AttemptRow({
  item,
  name,
  onOpen,
}: {
  item: PracticeAttemptItem;
  name?: string;
  onOpen: (item: PracticeAttemptItem) => void;
}) {
  const pct = roundPct(item.pct_in_time);
  const mic = item.input === 'microphone';
  return (
    <button
      type="button"
      className={styles.row}
      onClick={() => {
        onOpen(item);
      }}
    >
      <span className={styles.time}>{shortTime(item.created_at)}</span>
      <span className={styles.text}>
        {name ? (
          <>
            <span className={styles.name}>{name}</span>
            <span className={styles.sub}>
              {h.rowBpm(item.bpm)} · {h.rowPctLong(pct)}
              {mic && ` · ${h.mic}`}
            </span>
          </>
        ) : (
          <>
            <span className={styles.bpm}>
              {h.rowBpm(item.bpm)}
              <span className={styles.pct}>{h.rowPct(pct)}</span>
              {item.new_clean_bpm && (
                <span className={styles.mark} role="img" aria-label={h.newClean} />
              )}
            </span>
            {mic && <span className={styles.sub}>{h.mic}</span>}
          </>
        )}
      </span>
      <span className={cx(styles.status, item.clean && styles.clean)}>
        <span className={styles.box} aria-hidden="true" />
        {item.clean ? h.clean : h.notClean}
      </span>
    </button>
  );
}

/** As tentativas agrupadas pelo dia, a mais nova em cima. */
export function AttemptsByDay({
  items,
  nameOf,
  onOpen,
}: {
  items: readonly PracticeAttemptItem[];
  /** No Seu treino, o nome do rudimento de cada tentativa. */
  nameOf?: (rudiment: number) => string;
  onOpen: (item: PracticeAttemptItem) => void;
}) {
  return (
    <>
      {byDay(items).map((day) => (
        <section key={day.key} aria-label={day.label}>
          <div className={styles.day}>{day.label}</div>
          <div className={styles.rows}>
            {day.items.map((it) => (
              <AttemptRow key={it.id} item={it} name={nameOf?.(it.rudiment)} onOpen={onOpen} />
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

/** "■ BPM limpo novo": a legenda da marca laranja. */
export function NewCleanKey() {
  return (
    <span className={styles.key}>
      <span className={styles.mark} aria-hidden="true" />
      {h.newClean}
    </span>
  );
}
