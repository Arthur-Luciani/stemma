import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import { calendarWeeks, dayKey, shortDate } from './progress';
import styles from './TrainingPanel.module.css';

const s = strings.practice.training;

/** Os números do Seu treino (ADR 0039). Chegam com o histórico (#297); até lá, zerados. */
export interface TrainingSummary {
  /** Tentativas por dia (chave `dayKey`). */
  perDay: ReadonlyMap<string, number>;
  /** Soma dos ganhos de BPM limpo nos últimos 30 dias e quantos rudimentos subiram. */
  gain: { sum: number; rudiments: number };
  /** Minutos tocando nas 7 semanas. */
  minutes: number;
}

const EMPTY: TrainingSummary = { perDay: new Map(), gain: { sum: 0, rudiments: 0 }, minutes: 0 };

function heat(count: number): string | undefined {
  if (count >= 3) return styles.heat3;
  if (count === 2) return styles.heat2;
  if (count === 1) return styles.heat1;
  return undefined;
}

/**
 * O painel Seu treino no topo da lista (protótipo): o mapa das últimas 7 semanas em LED (a cor é o
 * número de tentativas no dia; o azul é hoje, sem treino ainda), o BPM limpo que subiu no mês, o
 * tempo tocando e quantos dos 40 já foram tocados.
 */
export function TrainingPanel({
  played,
  total,
  summary = EMPTY,
  today = new Date(),
}: {
  played: number;
  total: number;
  summary?: TrainingSummary;
  today?: Date;
}) {
  const weeks = calendarWeeks(today, summary.perDay);
  const todayKey = dayKey(today);
  const todayOn = (summary.perDay.get(todayKey) ?? 0) > 0;
  const thisWeek = (weeks.at(-1) ?? []).filter((d) => d.count > 0).length;
  const daysWithTraining = weeks.flat().filter((d) => d.count > 0).length;
  const since = shortDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 30));
  const { sum, rudiments } = summary.gain;

  return (
    <section className={styles.panel} aria-labelledby="seu-treino">
      <div className={styles.top}>
        <h2 id="seu-treino" className={styles.title}>
          {s.title}
        </h2>
        <span className={styles.week}>{s.daysThisWeek(thisWeek)}</span>
      </div>
      <div className={styles.body}>
        <div className={styles.map}>
          <div className={styles.calendar}>
            <div className={styles.weekdays} aria-hidden="true">
              {s.weekdays.map((d, i) => (
                <span key={i}>{d}</span>
              ))}
            </div>
            <div className={styles.leds} role="img" aria-label={s.calendarLabel(daysWithTraining)}>
              {weeks.map((week, w) => (
                <span key={w} className={styles.column}>
                  {week.map((d) => (
                    <span
                      key={d.key}
                      className={cx(
                        styles.led,
                        d.future && styles.future,
                        heat(d.count),
                        d.today && d.count === 0 && styles.today,
                      )}
                    />
                  ))}
                </span>
              ))}
            </div>
          </div>
          <span className={styles.caption}>{s.weeks}</span>
        </div>
        <div className={styles.stats}>
          <div className={styles.statWide}>
            <span className={styles.statLabel}>{s.gainTitle}</span>
            <b className={cx(styles.statValue, sum > 0 && styles.good)}>{s.gainValue(sum)}</b>
            <em className={styles.statNote}>
              {rudiments > 0 ? s.gainSome(rudiments, since) : s.gainNone(since)}
            </em>
          </div>
          <div className={styles.stat}>
            <span className={styles.statLabel}>{s.timeTitle}</span>
            <b className={styles.statValue}>{s.timeValue(Math.round(summary.minutes))}</b>
            <em className={styles.statNote}>{s.timeNote}</em>
          </div>
          <div className={cx(styles.stat, styles.statRight)}>
            <span className={styles.statLabel}>{s.playedTitle}</span>
            <b className={styles.statValue}>
              {played}
              <span className={styles.statOf}>{s.playedOf(total)}</span>
            </b>
            <em className={styles.statNote}>{s.playedNote}</em>
          </div>
        </div>
      </div>
      <div className={styles.legend} aria-hidden="true">
        <span>{s.legend}</span>
        <span>
          <i className={cx(styles.key, styles.heat1)} />1
        </span>
        <span>
          <i className={cx(styles.key, styles.heat2)} />2
        </span>
        <span>
          <i className={cx(styles.key, styles.heat3)} />
          {s.legendMore}
        </span>
        {!todayOn && (
          <span>
            <i className={cx(styles.key, styles.today)} />
            {s.legendToday}
          </span>
        )}
      </div>
    </section>
  );
}
