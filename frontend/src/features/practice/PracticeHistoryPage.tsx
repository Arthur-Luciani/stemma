import { useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router';

import type { PracticeAttemptItem, Rudiment, RudimentHistory } from '../../api/types';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { ClockEmblem, DynamicsEmblem, GridEmblem, HandsEmblem } from '../../ui/Emblem';
import { ErrorState } from '../../ui/EmptyState';
import { Frame } from '../../ui/Frame';
import { SkeletonList } from '../../ui/Skeleton';
import { AttemptsByDay, NewCleanKey } from './AttemptRows';
import { HistoryChart } from './HistoryChart';
import { usePracticeAttempts, useRudiments } from './hooks';
import type { HistoryState } from './links';
import styles from './PracticeHistoryPage.module.css';
import type { ResultState } from './PracticeResultPage';
import { RudimentHead } from './PracticeRudimentPage';
import { progressOf, shortDate } from './progress';
import { RESULT_TABS, type ResultTab } from './result';
import { HistoryNotesPane, QHead } from './ResultPanes';
import {
  decimalMinutes,
  trendDynamicsAnswer,
  trendHandsAnswer,
  trendTempoAnswer,
} from './training';

const h = strings.practice.history;

/** A aba aberta fica na URL (`?aba=maos`, trocada com `replace`), como no resultado. */
export const HISTORY_TAB_PARAM = 'aba';

const TAB_ICONS: Record<ResultTab, typeof ClockEmblem> = {
  tempo: ClockEmblem,
  maos: HandsEmblem,
  dinamica: DynamicsEmblem,
  notas: GridEmblem,
};

function inApp(locationKey: string): boolean {
  const idx = (window.history.state as { idx?: number } | null)?.idx;
  return idx !== undefined ? idx > 0 : locationKey !== 'default';
}

/** O cartão: BPM limpo grande, quanto subiu desde a primeira limpa, tentativas e tempo tocando. */
function Summary({ history }: { history: RudimentHistory }) {
  const gain =
    history.clean_bpm !== null && history.first_clean
      ? history.clean_bpm - history.first_clean.bpm
      : 0;
  return (
    <>
      <div className={styles.clean}>
        <span className={styles.cleanCol}>
          <span className={styles.label}>{h.cleanBpm}</span>
          <span className={styles.cleanNum}>{history.clean_bpm ?? h.noClean}</span>
        </span>
        {gain > 0 && history.first_clean && (
          <span className={styles.gainCol}>
            <span className={styles.gain}>{h.gain(gain)}</span>
            <span className={styles.gainSince}>{h.since(shortDate(history.first_clean.at))}</span>
          </span>
        )}
      </div>
      <div className={styles.stats}>
        <div className={styles.stat}>
          <span className={styles.statLabel}>{h.attempts}</span>
          <b className={styles.statValue}>{history.attempts}</b>
          <em className={styles.statNote}>{h.cleanCount(history.clean_attempts)}</em>
        </div>
        <div className={cx(styles.stat, styles.statRight)}>
          <span className={styles.statLabel}>{h.playing}</span>
          <b className={styles.statValue}>{h.playingValue(decimalMinutes(history.played_ms))}</b>
          <em className={styles.statNote}>{h.since(shortDate(history.first_at))}</em>
        </div>
      </div>
    </>
  );
}

function TrendPane({
  tab,
  rudiment,
  history,
  chrono,
}: {
  tab: ResultTab;
  rudiment: Rudiment;
  history: RudimentHistory;
  chrono: PracticeAttemptItem[];
}) {
  const [page, setPage] = useState(0);
  const tr = history.trends;
  if (tab === 'tempo') {
    const a = trendTempoAnswer(tr);
    return (
      <>
        {a && <QHead question={h.tempo.question} answer={a} />}
        <div className={styles.chart}>
          <HistoryChart items={chrono} mode="firm" />
        </div>
      </>
    );
  }
  if (tab === 'maos') {
    const a = trendHandsAnswer(tr);
    return (
      <>
        {a && <QHead question={h.maos.question} answer={a} />}
        <div className={styles.chart}>
          <HistoryChart items={chrono} mode="hands" />
        </div>
      </>
    );
  }
  if (tab === 'dinamica') {
    const a = trendDynamicsAnswer(tr);
    const code = tr.dinamica.codigo;
    return (
      <>
        <QHead question={h.dinamica.question} answer={a} />
        {code === 'no_accents' || code === 'not_measured' ? (
          <p className={styles.paneText}>
            {code === 'no_accents' ? h.dinamica.noAccentsText : h.dinamica.notMeasuredText}
          </p>
        ) : (
          <div className={styles.chart}>
            <HistoryChart items={chrono} mode="acc" />
          </div>
        )}
      </>
    );
  }
  return <HistoryNotesPane rudiment={rudiment} trends={tr} page={page} onPage={setPage} />;
}

function HistoryScreen({
  rudiment,
  items,
  history,
}: {
  rudiment: Rudiment;
  items: PracticeAttemptItem[];
  history: RudimentHistory | null;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const from = (location.state as HistoryState | null)?.from;
  const raw = params.get(HISTORY_TAB_PARAM);
  const tab: ResultTab = RESULT_TABS.includes(raw as ResultTab) ? (raw as ResultTab) : 'tempo';
  const setTab = (next: ResultTab) => {
    const search = new URLSearchParams(params);
    search.set(HISTORY_TAB_PARAM, next);
    setParams(search, { replace: true, state: location.state as unknown });
  };
  const goBack = () => {
    if (from && inApp(location.key)) void navigate(-1);
    else void navigate(`/pratica/${String(rudiment.n)}`, { replace: true });
  };
  const open = (it: PracticeAttemptItem) => {
    void navigate(`/pratica/${String(rudiment.n)}/tentativas/${it.id}`, {
      state: { from: 'historico' } satisfies ResultState,
    });
  };
  const chrono = [...items].reverse();
  const progress = progressOf(rudiment.progress);

  return (
    <div className={styles.page}>
      <div className={styles.top}>
        <Button
          variant="ghost"
          icon="chevron_left"
          iconOnly
          label={from === 'treino' ? h.backTraining : h.backPractice}
          onClick={goBack}
        />
      </div>
      <Frame className={styles.card}>
        <RudimentHead rudiment={rudiment} progress={progress} />
        {history ? <Summary history={history} /> : <p className={styles.empty}>{h.empty}</p>}
      </Frame>
      {history && (
        <>
          <div className={styles.bpmChart}>
            <HistoryChart items={chrono} mode="bpm" />
          </div>
          <div className={styles.tabs} role="tablist" aria-label={h.tabsLabel}>
            {RESULT_TABS.map((k) => {
              const Icon = TAB_ICONS[k];
              const on = tab === k;
              return (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  id={`tendencia-${k}`}
                  aria-selected={on}
                  aria-controls="tendencia"
                  aria-label={strings.practice.result.tabs[k]}
                  title={strings.practice.result.tabs[k]}
                  className={cx(styles.tab, on && styles.tabOn)}
                  onClick={() => {
                    setTab(k);
                  }}
                >
                  <Icon active={on} />
                </button>
              );
            })}
          </div>
          <div
            id="tendencia"
            role="tabpanel"
            aria-labelledby={`tendencia-${tab}`}
            className={styles.pane}
            key={tab}
          >
            <TrendPane tab={tab} rudiment={rudiment} history={history} chrono={chrono} />
          </div>
        </>
      )}
      <div className={styles.allHead}>
        <h2 className={styles.allTitle}>{h.all}</h2>
        {history && <NewCleanKey />}
      </div>
      <div className={styles.list}>
        <AttemptsByDay items={items} onOpen={open} />
      </div>
    </div>
  );
}

/** O histórico de um rudimento (`/pratica/:n/historico`, #297). */
export function PracticeHistoryPage() {
  const { n } = useParams();
  const navigate = useNavigate();
  const rudiments = useRudiments();
  const num = Number(n);
  const valid = Number.isInteger(num) && num >= 1 && num <= 40;
  const attempts = usePracticeAttempts(num, valid);
  const rudiment = rudiments.data?.find((r) => r.n === num);

  if (valid && (rudiments.isPending || attempts.isPending)) {
    return (
      <div className={styles.page}>
        <SkeletonList rows={4} thumb={false} label={h.loading} />
      </div>
    );
  }
  if (!rudiment || !attempts.data) {
    const failed = rudiments.isError || attempts.isError;
    return (
      <div className={styles.page}>
        <div className={styles.top}>
          <Button
            variant="ghost"
            icon="chevron_left"
            iconOnly
            label={strings.practice.rudiment.back}
            onClick={() => {
              void navigate('/pratica', { replace: true });
            }}
          />
        </div>
        <ErrorState
          title={failed ? h.loadError : strings.practice.rudiment.notFound}
          action={
            failed ? (
              <Button
                onClick={() => {
                  void rudiments.refetch();
                  void attempts.refetch();
                }}
              >
                {strings.common.retry}
              </Button>
            ) : undefined
          }
        />
      </div>
    );
  }
  return (
    <HistoryScreen
      rudiment={rudiment}
      items={attempts.data.items}
      history={attempts.data.history ?? null}
    />
  );
}
