import { useMemo } from 'react';
import { useNavigate } from 'react-router';

import type { PracticeAttemptItem } from '../../api/types';
import { useGoBack } from '../../app/useGoBack';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { ErrorState } from '../../ui/EmptyState';
import { Frame } from '../../ui/Frame';
import { SkeletonList } from '../../ui/Skeleton';
import { AttemptsByDay } from './AttemptRows';
import { usePracticeAttempts, usePracticeSummary, useRudiments } from './hooks';
import { historyUrl, type HistoryState } from './links';
import { RudimentRow } from './PracticeListPage';
import type { ResultState } from './PracticeResultPage';
import styles from './PracticeTrainingPage.module.css';
import { progressMap } from './progress';
import { trainingOf, type TrainingSummary } from './training';
import { TrainingCalendar, TrainingLegend } from './TrainingPanel';

const s = strings.practice.training;
const tp = strings.practice.trainingPage;

function Numbers({ summary, total }: { summary: TrainingSummary; total: number }) {
  const { sum, rudiments } = summary.gain;
  return (
    <div className={styles.stats}>
      <div className={styles.stat}>
        <span className={styles.statLabel}>{s.gainTitle}</span>
        <b className={cx(styles.statValue, sum > 0 && styles.good)}>{s.gainValue(sum)}</b>
        <em className={styles.statNote}>{rudiments > 0 ? tp.gainSome(rudiments) : tp.gainNone}</em>
      </div>
      <div className={styles.stat}>
        <span className={styles.statLabel}>{s.timeTitle}</span>
        <b className={styles.statValue}>{s.timeValue(summary.minutes)}</b>
        <em className={styles.statNote}>{tp.timeWeek(summary.minutesWeek)}</em>
      </div>
      <div className={styles.stat}>
        <span className={styles.statLabel}>{tp.cleanTitle}</span>
        <b className={styles.statValue}>
          {summary.monthClean}
          <span className={styles.statOf}>{s.playedOf(summary.monthAttempts)}</span>
        </b>
        <em className={styles.statNote}>{tp.cleanNote}</em>
      </div>
      <div className={styles.stat}>
        <span className={styles.statLabel}>{s.playedTitle}</span>
        <b className={styles.statValue}>
          {summary.played}
          <span className={styles.statOf}>{s.playedOf(total)}</span>
        </b>
        <em className={styles.statNote}>{s.playedNote}</em>
      </div>
    </div>
  );
}

/**
 * Seu treino (`/pratica/treino`, #297), aberto pelo painel da lista: o mapa das 7 semanas, os
 * números do mês, os rudimentos do último tocado ao primeiro e as últimas tentativas por dia.
 */
export function PracticeTrainingPage() {
  const goBack = useGoBack('/pratica');
  const navigate = useNavigate();
  const rudiments = useRudiments();
  const summary = usePracticeSummary();
  const attempts = usePracticeAttempts(null);
  const training = useMemo(() => (summary.data ? trainingOf(summary.data) : null), [summary.data]);
  const progress = useMemo(() => progressMap(rudiments.data ?? []), [rudiments.data]);
  const byN = useMemo(() => new Map((rudiments.data ?? []).map((r) => [r.n, r])), [rudiments.data]);

  const head = (
    <div className={styles.top}>
      <Button variant="ghost" icon="chevron_left" iconOnly label={tp.back} onClick={goBack} />
    </div>
  );
  if (rudiments.isPending || summary.isPending || attempts.isPending) {
    return (
      <div className={styles.page}>
        {head}
        <SkeletonList rows={4} thumb={false} label={tp.loading} />
      </div>
    );
  }
  if (!training || !rudiments.data || !attempts.data) {
    return (
      <div className={styles.page}>
        {head}
        <ErrorState
          title={tp.loadError}
          action={
            <Button
              onClick={() => {
                void rudiments.refetch();
                void summary.refetch();
                void attempts.refetch();
              }}
            >
              {strings.common.retry}
            </Button>
          }
        />
      </div>
    );
  }

  const open = (it: PracticeAttemptItem) => {
    void navigate(`/pratica/${String(it.rudiment)}/tentativas/${it.id}`, {
      state: { from: 'training' } satisfies ResultState,
    });
  };
  const recent = training.recent.flatMap((n) => {
    const r = byN.get(n);
    return r ? [r] : [];
  });

  return (
    <div className={styles.page}>
      {head}
      <h1 className={styles.title}>{tp.title}</h1>
      <Frame className={styles.card}>
        <div className={styles.cardTop}>
          <span className={styles.cardTitle}>{s.weeks}</span>
          <span className={styles.label}>{s.daysThisWeek(training.daysThisWeek)}</span>
        </div>
        <div className={styles.map}>
          <TrainingCalendar summary={training} large />
        </div>
        <TrainingLegend summary={training} centered />
        <Numbers summary={training} total={rudiments.data.length} />
      </Frame>
      {recent.length === 0 ? (
        <p className={styles.empty}>{tp.empty}</p>
      ) : (
        <>
          <div className={styles.secHead}>
            <h2 className={styles.secTitle}>{tp.yours}</h2>
            <span className={styles.label}>{tp.yoursNote}</span>
          </div>
          <div className={styles.rows}>
            {recent.map((r) => (
              <RudimentRow
                key={r.n}
                rudiment={r}
                progress={progress.get(r.n)}
                to={historyUrl(r.n)}
                state={{ from: 'training' } satisfies HistoryState}
              />
            ))}
          </div>
          <div className={styles.secHead}>
            <h2 className={styles.secTitle}>{tp.last}</h2>
            <span className={styles.label}>{tp.lastNote}</span>
          </div>
          <div className={styles.list}>
            <AttemptsByDay
              items={attempts.data.items}
              nameOf={(n) => byN.get(n)?.name ?? ''}
              onOpen={open}
            />
          </div>
        </>
      )}
    </div>
  );
}
