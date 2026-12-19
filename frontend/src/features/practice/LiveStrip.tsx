import type { AttemptEngine } from '../../practice/AttemptEngine';
import { BEATS_PER_BAR, COUNT_IN_BEATS } from '../../practice/schedule';
import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import styles from './LiveStrip.module.css';
import { useAttemptView } from './useAttempt';

const t = strings.practice.playing;

/** Até quantos compassos a faixa mostra um a um; acima disso, "3 de 16". */
const BARS_SHOWN = 8;

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/**
 * A contagem para entrar (#293, protótipo), como o baterista conta: 1 2 3 4, para cima. Leve, sem
 * caixas cheias: a da vez em tinta com o traço laranja, as que passaram em tinta.
 */
export function CountStrip({ engine }: { engine: AttemptEngine }) {
  const now = useAttemptView(engine, (v) => v.countBeat, -1);
  return (
    <div className={cx(styles.strip, styles.count)}>
      <span className={cx(styles.label, styles.countLabel)}>{t.counting}</span>
      {range(COUNT_IN_BEATS).map((i) => (
        <span
          key={i}
          className={cx(styles.num, i === now && styles.now, i < now && styles.past)}
          aria-hidden="true"
        >
          {i + 1}
        </span>
      ))}
      <span className={styles.sr} role="status">
        {now >= 0 ? String(now + 1) : ''}
      </span>
    </div>
  );
}

/**
 * Tocando (#293): o compasso e o tempo da vez na mesma faixa leve da contagem. Parada, só acende;
 * quem tem destaque é a folha do rudimento.
 */
export function PlayStrip({ engine, bars }: { engine: AttemptEngine; bars: number }) {
  const bar = useAttemptView(engine, (v) => Math.max(0, v.bar), 0);
  const beat = useAttemptView(engine, (v) => v.beat, -1);
  return (
    <div className={cx(styles.strip, styles.play)}>
      <span className={styles.label}>{t.bar}</span>
      {bars <= BARS_SHOWN ? (
        <span className={styles.cells} style={{ flexGrow: Math.max(bars, BEATS_PER_BAR) }}>
          {range(bars).map((i) => (
            <span
              key={i}
              className={cx(styles.num, i === bar && styles.now, i < bar && styles.past)}
            >
              {i + 1}
            </span>
          ))}
        </span>
      ) : (
        <span className={styles.barOf}>
          <span className={cx(styles.num, styles.now)}>{bar + 1}</span>
          <span className={styles.of}>{t.of(bars)}</span>
        </span>
      )}
      <span className={styles.divider} aria-hidden="true" />
      <span className={styles.label}>{t.beat}</span>
      <span className={styles.cells} style={{ flexGrow: BEATS_PER_BAR }}>
        {range(BEATS_PER_BAR).map((i) => (
          <span key={i} className={cx(styles.num, i === beat && styles.now)}>
            {i + 1}
          </span>
        ))}
      </span>
      <span className={styles.sr} role="status">
        {t.position(bar + 1, bars)}
      </span>
    </div>
  );
}
