import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router';

import { isApiError } from '../../api/client';
import type { PracticeAttempt, Rudiment } from '../../api/types';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { ClockEmblem, DynamicsEmblem, GridEmblem, HandsEmblem } from '../../ui/Emblem';
import { ErrorState } from '../../ui/EmptyState';
import { Frame } from '../../ui/Frame';
import { SkeletonList } from '../../ui/Skeleton';
import { FamilyEmblem } from './FamilyEmblem';
import { usePracticeAttempt, useRudiments } from './hooks';
import { setPendingBpm } from './pendingBpm';
import styles from './PracticeResultPage.module.css';
import { progressOf, shortDate, shortTime } from './progress';
import {
  criteria,
  nextBpm,
  practiceBpm,
  reason,
  RESULT_TABS,
  verdict,
  type ResultTab,
} from './result';
import { historyUrl, type HistoryState } from './links';
import { DynamicsPane, HandsPane, NotesPane, TempoPane } from './ResultPanes';

const t = strings.practice.result;

/** A aba aberta fica na URL (`?aba=maos`, trocada com `replace`). */
export const TAB_PARAM = 'aba';

/** De onde a tela foi aberta (`location.state.from`): da tentativa que acabou ou do histórico. */
export interface ResultState {
  from?: 'praticar' | 'historico' | 'treino';
}

/**
 * Quanto a aba aperta para caber sem rolar: 0 é o desenho do protótipo; 1 e 2 encolhem a folha e
 * escondem as legendas; de 3 em diante a folha tem uma linha por página, e os degraus voltam a
 * encolher (3, 4) até esconder os números de apoio (5).
 */
const MAX_DENSITY = 5;
const ONE_ROW = 3;

function useWindowHeight(): number {
  const [h, setH] = useState(() => window.innerHeight);
  useEffect(() => {
    const on = () => {
      setH(window.innerHeight);
    };
    window.addEventListener('resize', on);
    return () => {
      window.removeEventListener('resize', on);
    };
  }, []);
  return h;
}

/**
 * Aperta a aba até ela caber na altura que sobra (sem rolar, #296): a cada troca de aba ou de
 * altura da janela, volta ao desenho cheio e sobe um degrau enquanto transbordar.
 */
function useFitDensity(ref: RefObject<HTMLElement | null>, key: string): number {
  const [fit, setFit] = useState({ key, level: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const step = () => {
      setFit((f) => {
        if (f.key !== key) return { key, level: 0 };
        const over = el.clientHeight > 0 && el.scrollHeight - el.clientHeight > 1;
        return over && f.level < MAX_DENSITY ? { key, level: f.level + 1 } : f;
      });
    };
    step();
  }, [ref, key, fit]);
  return fit.key === key ? fit.level : 0;
}

const TAB_ICONS: Record<ResultTab, typeof ClockEmblem> = {
  tempo: ClockEmblem,
  maos: HandsEmblem,
  dinamica: DynamicsEmblem,
  notas: GridEmblem,
};

function Verdict({ attempt }: { attempt: PracticeAttempt }) {
  const v = verdict(attempt);
  return (
    <div className={styles.visor}>
      <span className={styles.pct}>
        <span className={styles.pctNum}>{t.pct(v.pct)}</span>
        <span className={styles.pctLabel}>{t.inTime}</span>
      </span>
      <span className={styles.verdict}>
        <span className={cx(styles.verdictText, v.clean ? styles.good : styles.badText)}>
          <span className={styles.verdictBox} aria-hidden="true" />
          {v.clean ? t.clean : t.notClean}
        </span>
        {v.stoppedAt !== null ? (
          <span className={styles.verdictNote}>{t.stoppedAt(v.stoppedAt)}</span>
        ) : v.clean && v.newClean ? (
          <span className={cx(styles.verdictNote, styles.good)}>{t.newClean}</span>
        ) : null}
      </span>
    </div>
  );
}

function ResultScreen({
  rudiment,
  attempt,
  cleanBpm,
}: {
  rudiment: Rudiment;
  attempt: PracticeAttempt;
  cleanBpm: number | null;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const from = (location.state as ResultState | null)?.from;
  const raw = params.get(TAB_PARAM);
  const tab: ResultTab = RESULT_TABS.includes(raw as ResultTab) ? (raw as ResultTab) : 'tempo';
  // Mãos e Dinâmica mostram a mesma página do ciclo; Notas, o compasso e a página dele.
  const [cyclePage, setCyclePage] = useState(0);
  const [bar, setBar] = useState(1);
  const [barPage, setBarPage] = useState(0);
  const height = useWindowHeight();
  const panesRef = useRef<HTMLDivElement>(null);
  const density = useFitDensity(panesRef, `${tab}|${String(height)}`);
  const maxRows = density >= ONE_ROW ? 1 : 2;

  const r = attempt.result;
  const why = reason(rudiment, r);
  const crit = criteria(r);
  const practiceUrl = (bpm: number) => `/pratica/${String(rudiment.n)}?bpm=${String(bpm)}`;
  // Aberta pela tentativa que acabou, a tela de praticar está logo atrás: voltar no histórico (o
  // back do Android faz o mesmo) e pedir o andamento a ela. Aberta direto, troca a entrada.
  const idx = (window.history.state as { idx?: number } | null)?.idx;
  const inApp = idx !== undefined ? idx > 0 : location.key !== 'default';
  const backToPractice = (bpm: number) => {
    if (from === 'praticar' && inApp) {
      setPendingBpm(rudiment.n, bpm);
      void navigate(-1);
    } else {
      void navigate(practiceUrl(bpm), { replace: true });
    }
  };
  const goBack = () => {
    if (from && inApp) void navigate(-1);
    else void navigate(practiceUrl(attempt.bpm), { replace: true });
  };
  const setTab = (next: ResultTab) => {
    const search = new URLSearchParams(params);
    search.set(TAB_PARAM, next);
    setParams(search, { replace: true, state: location.state as unknown });
  };
  // Aberta pelo histórico ou pelo Seu treino, o pé é "Praticar a N BPM" e o ‹ volta para lá.
  const fromList = from === 'historico' || from === 'treino';
  // "Histórico" no topo: depois da tentativa que acabou, o histórico toma o lugar do resultado,
  // e o ‹ dele volta para a tela de praticar (protótipo).
  const openHistory = () => {
    void navigate(historyUrl(rudiment.n), {
      replace: from === 'praticar' && inApp,
      state: { from: 'praticar' } satisfies HistoryState,
    });
  };
  const port = strings.practice.ports[attempt.input].name;
  const next = nextBpm(attempt);
  const historyBpm = practiceBpm(attempt, cleanBpm);

  return (
    <div className={styles.page}>
      <div className={styles.top}>
        <Button
          variant="ghost"
          icon="chevron_left"
          iconOnly
          label={from === 'historico' ? t.backHistory : from === 'treino' ? t.backTraining : t.back}
          onClick={goBack}
        />
        <span className={styles.when}>
          {t.when(shortDate(attempt.created_at), shortTime(attempt.created_at))}
        </span>
        {fromList ? (
          <span className={styles.topSpace} />
        ) : (
          <button type="button" className={styles.historyLink} onClick={openHistory}>
            {strings.practice.history.link}
          </button>
        )}
      </div>
      <Frame className={styles.card}>
        <div className={styles.head}>
          <FamilyEmblem family={rudiment.familia} n={rudiment.n} played />
          <span className={styles.headText}>
            <h1 className={styles.name}>{rudiment.nome}</h1>
            <span className={styles.meta}>
              {t.sub(attempt.bpm, attempt.bars_played, attempt.bars_requested, port)}
            </span>
          </span>
        </div>
        <Verdict attempt={attempt} />
        {why && <p className={styles.reason}>{why}</p>}
        <div className={styles.criteria} role="list" aria-label={t.criteria}>
          {crit.map((c) => (
            <span key={c.label} role="listitem" className={styles.crit}>
              <span
                className={cx(
                  styles.critBox,
                  c.notMeasured ? styles.critNm : c.ok ? styles.critOk : styles.critBad,
                )}
                aria-hidden="true"
              />
              <span className={styles.critLabel}>{c.label}</span>
              <span className={styles.critValue}>{c.value}</span>
              {!c.notMeasured && (
                <span className={styles.sr}>{c.ok ? t.critOk : t.critMissing}</span>
              )}
            </span>
          ))}
        </div>
      </Frame>
      <div className={styles.tabs} role="tablist" aria-label={t.tabsLabel}>
        {RESULT_TABS.map((k) => {
          const Icon = TAB_ICONS[k];
          const on = tab === k;
          return (
            <button
              key={k}
              type="button"
              role="tab"
              id={`aba-${k}`}
              aria-selected={on}
              aria-controls="analise"
              aria-label={t.tabs[k]}
              title={t.tabs[k]}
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
        ref={panesRef}
        id="analise"
        className={styles.panes}
        role="tabpanel"
        aria-labelledby={`aba-${tab}`}
        data-density={density}
        key={tab}
      >
        {tab === 'tempo' && <TempoPane attempt={attempt} />}
        {tab === 'maos' && (
          <HandsPane
            rudiment={rudiment}
            result={r}
            page={cyclePage}
            onPage={setCyclePage}
            maxRows={maxRows}
          />
        )}
        {tab === 'dinamica' && (
          <DynamicsPane
            rudiment={rudiment}
            attempt={attempt}
            page={cyclePage}
            onPage={setCyclePage}
            maxRows={maxRows}
          />
        )}
        {tab === 'notas' && (
          <NotesPane
            rudiment={rudiment}
            result={r}
            bar={bar}
            onBar={setBar}
            page={barPage}
            onPage={setBarPage}
            maxRows={maxRows}
          />
        )}
      </div>
      <div className={styles.transport}>
        {fromList ? (
          <button
            type="button"
            className={styles.primary}
            onClick={() => {
              void navigate(practiceUrl(historyBpm));
            }}
          >
            <svg width="16" height="18" viewBox="0 0 30 34" aria-hidden="true" focusable="false">
              <path d="M3 1L29 17L3 33Z" />
            </svg>
            {t.practiceAt(historyBpm)}
          </button>
        ) : (
          <>
            <button
              type="button"
              className={styles.again}
              onClick={() => {
                backToPractice(attempt.bpm);
              }}
            >
              {t.again}
            </button>
            <button
              type="button"
              className={cx(styles.primary, styles.next)}
              onClick={() => {
                backToPractice(next);
              }}
            >
              {attempt.clean ? t.up(next) : t.down(next)}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** O resultado de uma tentativa (`/pratica/:n/tentativas/:id`, #296). */
export function PracticeResultPage() {
  const { n, id = '' } = useParams();
  const navigate = useNavigate();
  const rudiments = useRudiments();
  const attempt = usePracticeAttempt(id);
  const rudiment = rudiments.data?.find((r) => String(r.n) === n);
  const back = () => {
    void navigate(`/pratica/${n ?? ''}`, { replace: true });
  };

  if (rudiments.isPending || attempt.isPending) {
    return (
      <div className={styles.page}>
        <SkeletonList rows={3} thumb={false} label={t.loading} />
      </div>
    );
  }
  if (!rudiment || !attempt.data || attempt.data.rudiment !== rudiment.n) {
    const missing = isApiError(attempt.error, 'practice_attempt_not_found');
    return (
      <div className={styles.page}>
        <div className={styles.top}>
          <Button variant="ghost" icon="chevron_left" iconOnly label={t.back} onClick={back} />
        </div>
        <ErrorState
          title={(rudiments.isError || attempt.isError) && !missing ? t.loadError : t.notFound}
          action={
            attempt.isError && !missing ? (
              <Button
                onClick={() => {
                  void attempt.refetch();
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
    <ResultScreen
      rudiment={rudiment}
      attempt={attempt.data}
      cleanBpm={progressOf(rudiment.progress).cleanBpm}
    />
  );
}
