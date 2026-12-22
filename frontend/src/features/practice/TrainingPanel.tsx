import { Link } from 'react-router';

import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import { calendarWeeks, dayKey } from './progress';
import { emptyTraining, type TrainingSummary } from './training';
import styles from './TrainingPanel.module.css';

const s = strings.practice.training;

function heat(count: number): string | undefined {
  if (count >= 3) return styles.heat3;
  if (count === 2) return styles.heat2;
  if (count === 1) return styles.heat1;
  return undefined;
}

/**
 * O mapa das últimas 7 semanas em LED (protótipo): uma coluna por semana, de segunda a domingo,
 * terminando na semana de hoje. A cor é o número de tentativas no dia; o azul é hoje, sem treino
 * ainda. `large` é o da página Seu treino.
 */
export function TrainingCalendar({
  summary,
  large = false,
}: {
  summary: TrainingSummary;
  large?: boolean;
}) {
  const weeks = calendarWeeks(summary.today, summary.perDay);
  const days = weeks.flat().filter((d) => d.count > 0).length;
  return (
    <div className={cx(styles.calendar, large && styles.large)}>
      <div className={styles.weekdays} aria-hidden="true">
        {s.weekdays.map((d, i) => (
          <span key={i}>{d}</span>
        ))}
      </div>
      <div className={styles.leds} role="img" aria-label={s.calendarLabel(days)}>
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
  );
}

/** A legenda do mapa: tentativas no dia e, sem treino hoje, o azul. */
export function TrainingLegend({
  summary,
  centered = false,
}: {
  summary: TrainingSummary;
  centered?: boolean;
}) {
  const todayOn = summary.perDay.has(dayKey(summary.today));
  return (
    <div className={cx(styles.legend, centered && styles.legendCentered)} aria-hidden="true">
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
  );
}

/**
 * O painel Seu treino no topo da lista (protótipo): o mapa, o BPM limpo que subiu no mês, o tempo
 * tocando nas 7 semanas e quantos dos 40 já foram tocados. O painel inteiro abre a página Seu
 * treino ("ver tudo ›").
 */
export function TrainingPanel({
  played,
  total,
  summary = emptyTraining(),
}: {
  played: number;
  total: number;
  summary?: TrainingSummary;
}) {
  const { sum, rudiments, since } = summary.gain;
  const week = s.daysThisWeek(summary.daysThisWeek);

  return (
    <section className={styles.panel} aria-labelledby="practice-training">
      <Link to="/pratica/treino" className={styles.open} aria-label={s.open(week)} />
      <div className={styles.top}>
        <h2 id="practice-training" className={styles.title}>
          {s.title}
        </h2>
        <span className={styles.topRight}>
          <span className={styles.week}>{week}</span>
          <span className={styles.seeAll} aria-hidden="true">
            {s.seeAll}
          </span>
        </span>
      </div>
      <div className={styles.body}>
        <div className={styles.map}>
          <TrainingCalendar summary={summary} />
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
            <b className={styles.statValue}>{s.timeValue(summary.minutes)}</b>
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
      <TrainingLegend summary={summary} />
    </section>
  );
}
