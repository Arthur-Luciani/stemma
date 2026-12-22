import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';

import type { Rudiment } from '../../api/types';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { EmptyState, ErrorState } from '../../ui/EmptyState';
import { Icon } from '../../ui/Icon';
import { Logo } from '../../ui/Logo';
import { SkeletonList } from '../../ui/Skeleton';
import { useIsDesktop } from '../../ui/useMediaQuery';
import { AboutLinks } from '../about/AboutEntry';
import { FamilyEmblem } from './FamilyEmblem';
import { usePracticeSummary, useRudiments } from './hooks';
import styles from './PracticeListPage.module.css';
import { evolution, progressMap, shortDate, shortTime, type RudimentProgress } from './progress';
import { groupRudiments, LIST_FILTERS, type ListFilter } from './rudiment';
import { trainingOf } from './training';
import { TrainingPanel } from './TrainingPanel';

const p = strings.practice;

/** A busca e o filtro ficam na URL (`?q=`, `?f=`): voltar de um rudimento acha a lista igual. */
const QUERY_PARAM = 'q';
const FILTER_PARAM = 'f';

/** O treino de cada rudimento, enquanto a lista não chegou. */
const NO_PROGRESS: ReadonlyMap<number, RudimentProgress> = new Map();

/** O filtro na URL é o nome dele na tela (`?f=Rulos`). */
function parseFilter(value: string | null): ListFilter {
  return LIST_FILTERS.find((f) => p.filterNames[f] === value) ?? 'all';
}

/** "+16 BPM desde 10/11" em verde, "limpo desde 10/11", "nunca tocado". */
export function EvolutionText({ progress }: { progress?: RudimentProgress }) {
  const e = evolution(progress);
  switch (e.kind) {
    case 'never':
      return <>{p.never}</>;
    case 'noClean':
      return <>{p.noClean(e.attempts)}</>;
    case 'up':
      return (
        <>
          <b className={styles.gain}>{p.gain(e.gain)}</b>
          {p.since(e.since)}
        </>
      );
    case 'clean':
      return <>{p.cleanSince(e.since)}</>;
  }
}

function CleanBpm({ progress, large = false }: { progress?: RudimentProgress; large?: boolean }) {
  if (!progress || progress.attempts === 0) return null;
  if (progress.cleanBpm === null) return <span className={styles.noClean}>{p.noCleanShort}</span>;
  return (
    <span className={styles.clean}>
      <span className={cx(styles.cleanNum, large && styles.cleanNumLarge)}>
        {progress.cleanBpm}
      </span>
      <span className={styles.cleanLabel}>{p.cleanBpm}</span>
    </span>
  );
}

/** Uma linha da lista: emblema da família, nome, evolução em texto e o BPM limpo. */
export function RudimentRow({
  rudiment,
  progress,
  to,
  state,
}: {
  rudiment: Rudiment;
  progress?: RudimentProgress;
  /** Para onde a linha leva: a tela de praticar, ou o histórico no Seu treino. */
  to?: string;
  state?: unknown;
}) {
  return (
    <Link to={to ?? `/pratica/${String(rudiment.n)}`} state={state} className={styles.row}>
      <FamilyEmblem
        family={rudiment.family}
        n={rudiment.n}
        played={(progress?.attempts ?? 0) > 0}
      />
      <span className={styles.rowText}>
        <span className={styles.rowName}>{rudiment.name}</span>
        <span className={styles.rowSub}>
          <EvolutionText progress={progress} />
        </span>
      </span>
      <CleanBpm progress={progress} />
    </Link>
  );
}

/**
 * O cartão Continuar (protótipo): o último rudimento tocado, com a evolução e o BPM limpo, e o
 * botão que abre a tela de praticar 4 BPM acima do limpo (ADR 0039: o degrau é de +4).
 */
export function ContinueCard({
  rudiment,
  progress,
}: {
  rudiment: Rudiment;
  progress: RudimentProgress;
}) {
  const next = progress.cleanBpm !== null ? progress.cleanBpm + 4 : null;
  const last = progress.lastAttemptAt;
  return (
    <div className={styles.continue}>
      <div className={styles.continueTop}>
        <span className={styles.label}>{p.continueTitle}</span>
        {last && (
          <span className={styles.label}>{p.lastTime(shortDate(last), shortTime(last))}</span>
        )}
      </div>
      <div className={styles.continueMain}>
        <FamilyEmblem family={rudiment.family} n={rudiment.n} played />
        <span className={styles.rowText}>
          <span className={styles.continueName}>{rudiment.name}</span>
          <span className={styles.rowSub}>
            <EvolutionText progress={progress} />
          </span>
        </span>
        <CleanBpm progress={progress} large />
      </div>
      <Link
        to={`/pratica/${String(rudiment.n)}${next !== null ? `?bpm=${String(next)}` : ''}`}
        className={styles.continuePlay}
      >
        <svg width="12" height="14" viewBox="0 0 30 34" aria-hidden="true" focusable="false">
          <path d="M3 1L29 17L3 33Z" />
        </svg>
        {next !== null ? p.practiceAt(next) : strings.practice.rudiment.play}
      </Link>
    </div>
  );
}

/** A aba Prática (`/pratica`, #292): os 40 rudimentos por família, com busca e filtros. */
export function PracticeListPage() {
  const isDesktop = useIsDesktop();
  const query = useRudiments();
  const summary = usePracticeSummary();
  const training = useMemo(
    () => (summary.data ? trainingOf(summary.data) : undefined),
    [summary.data],
  );
  const [params, setParams] = useSearchParams();
  const q = params.get(QUERY_PARAM) ?? '';
  const filter = parseFilter(params.get(FILTER_PARAM));

  const update = (key: string, value: string, empty: string) => {
    const search = new URLSearchParams(params);
    if (value === empty) search.delete(key);
    else search.set(key, value);
    setParams(search, { replace: true });
  };

  const rudiments = query.data;
  const progress = useMemo(() => (rudiments ? progressMap(rudiments) : NO_PROGRESS), [rudiments]);
  const groups = useMemo(
    () =>
      rudiments
        ? groupRudiments(rudiments, {
            query: q,
            filter,
            played: (n) => (progress.get(n)?.attempts ?? 0) > 0,
          })
        : [],
    [rudiments, q, filter, progress],
  );
  const lastPlayed = useMemo(() => {
    let best: { r: Rudiment; p: RudimentProgress } | null = null;
    for (const r of rudiments ?? []) {
      const rp = progress.get(r.n);
      if (!rp?.lastAttemptAt) continue;
      if (!best || (best.p.lastAttemptAt ?? '') < rp.lastAttemptAt) best = { r, p: rp };
    }
    return best;
  }, [rudiments, progress]);
  const playedCount = (rudiments ?? []).filter(
    (r) => (progress.get(r.n)?.attempts ?? 0) > 0,
  ).length;

  let body;
  if (query.isPending) {
    body = <SkeletonList rows={6} thumb label={p.loading} />;
  } else if (query.isError) {
    body = (
      <ErrorState
        title={p.loadError}
        action={
          <Button
            onClick={() => {
              void query.refetch();
            }}
          >
            {strings.common.retry}
          </Button>
        }
      />
    );
  } else if (groups.length === 0) {
    body = <EmptyState title={filter === 'played' && !q ? p.noPlayed : p.noMatch} />;
  } else {
    body = groups.map(({ family, items }) => {
      const played = items.filter((r) => (progress.get(r.n)?.attempts ?? 0) > 0).length;
      return (
        <section key={family} aria-labelledby={`family-${family}`}>
          <div className={styles.family}>
            <h2 id={`family-${family}`} className={styles.familyName}>
              {p.filterNames[family]}
            </h2>
            <span className={styles.label}>{p.familyCount(played, items.length)}</span>
          </div>
          <div className={styles.rows}>
            {items.map((r) => (
              <RudimentRow key={r.n} rudiment={r} progress={progress.get(r.n)} />
            ))}
          </div>
        </section>
      );
    });
  }

  return (
    <div className={styles.page}>
      {isDesktop ? (
        <h1 className={styles.title}>{p.title}</h1>
      ) : (
        <div className={styles.head}>
          <Logo />
          <h1 className={styles.visuallyHidden}>{p.title}</h1>
          <span className={styles.about}>
            <AboutLinks />
          </span>
        </div>
      )}
      {lastPlayed && <ContinueCard rudiment={lastPlayed.r} progress={lastPlayed.p} />}
      <TrainingPanel played={playedCount} total={rudiments?.length ?? 40} summary={training} />
      <label className={styles.search}>
        <Icon name="search" size={20} />
        <input
          type="search"
          aria-label={p.searchLabel}
          placeholder={p.searchPlaceholder}
          className={styles.searchInput}
          value={q}
          onChange={(event) => {
            update(QUERY_PARAM, event.target.value, '');
          }}
        />
      </label>
      <div className={styles.filters} role="group" aria-label={p.filters}>
        {LIST_FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            className={styles.chip}
            aria-pressed={filter === f}
            onClick={() => {
              update(FILTER_PARAM, p.filterNames[f], p.filterNames.all);
            }}
          >
            {p.filterNames[f]}
          </button>
        ))}
      </div>
      <div className={styles.list}>{body}</div>
    </div>
  );
}
