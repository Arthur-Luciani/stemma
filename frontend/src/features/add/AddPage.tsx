import { useEffect, useRef, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router';

import { isApiError } from '../../api/client';
import type { SearchResult } from '../../api/types';
import { useGoBack } from '../../app/useGoBack';
import { useUrlParam } from '../../app/useUrlParam';
import { isLink } from '../../lib/links';
import { displayName, REPLACE_PARAM, sessionPath } from '../../lib/session';
import { strings } from '../../strings';
import { BottomSheet } from '../../ui/BottomSheet';
import { Button } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { EmptyState, ErrorState } from '../../ui/EmptyState';
import { Icon } from '../../ui/Icon';
import { SkeletonList } from '../../ui/Skeleton';
import { useIsDesktop } from '../../ui/useMediaQuery';
import styles from './AddPage.module.css';
import { suggestsYtDlpUpdate } from '../ytdlp/status';
import { useSession } from '../session/hooks';
import { YtDlpHint } from '../ytdlp/YtDlpHint';
import { useSearch } from './hooks';
import { IdentityForm } from './IdentityForm';
import { SearchBox } from './SearchBox';
import { Thumbnail } from './Thumbnail';

function ResultList({
  results,
  selected,
  onSelect,
  isDesktop,
}: {
  results: SearchResult[];
  selected: number | null;
  onSelect: (index: number) => void;
  isDesktop: boolean;
}) {
  return (
    <>
      <div className={styles.count}>
        {strings.add.results(results.length)}
        {!isDesktop && ` · ${strings.add.resultsTapHint}`}
      </div>
      <ul className={styles.results} aria-label={strings.add.resultsLabel}>
        {results.map((result, index) => (
          <li key={result.source_url}>
            <button
              type="button"
              aria-pressed={selected === index}
              className={cx(styles.result, selected === index && styles.selected)}
              onClick={() => {
                onSelect(index);
              }}
            >
              <Thumbnail result={result} size={isDesktop ? 'lg' : 'md'} />
              <span className={styles.resultText}>
                <span className={styles.resultTitle}>{result.source_title}</span>
                {result.source_channel && (
                  <span className={styles.resultChannel}>{result.source_channel}</span>
                )}
              </span>
              {selected === index && <Icon name="check_circle" filled className={styles.check} />}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * `/add` (ADR 0020): buscar (ou colar link) → escolher → confirmar identidade → Separar → tela da
 * música. A busca troca a entrada do histórico: o back volta para a Biblioteca.
 */
export function AddPage() {
  const isDesktop = useIsDesktop();
  const navigate = useNavigate();
  const goBack = useGoBack();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  // Escolher outro vídeo (#82): só vale para uma música que (ainda) falhou.
  const replaceId = params.get(REPLACE_PARAM);
  const replaceQuery = useSession(replaceId ?? '', replaceId !== null);
  const replacing =
    replaceQuery.data?.state === 'failed' && replaceQuery.data.id === replaceId
      ? replaceQuery.data
      : undefined;
  // Trocou o vídeo: volta para a música (a entrada de trás), que vira o processando no lugar.
  const backToSong = useGoBack(replaceId ? sessionPath(replaceId) : '/');
  const [pick, setPick, clearPick] = useUrlParam('pick');
  const search = useSearch(q);
  const results = search.data;

  const pickIndex = pick === null ? null : Number(pick);
  const picked =
    pickIndex !== null && Number.isInteger(pickIndex) ? (results?.[pickIndex] ?? null) : null;

  // Link colado: o único resultado já vem escolhido.
  // Só uma vez por busca: depois de fechar (ou separar), a escolha não pode voltar sozinha.
  const autoPickedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!isLink(q) || results?.length !== 1 || pick !== null) return;
    if (autoPickedFor.current === q) return;
    autoPickedFor.current = q;
    setPick('0', { replace: isDesktop });
  }, [q, results, pick, isDesktop, setPick]);

  const onSearch = (next: string) => {
    if (next === q) {
      void search.refetch();
      return;
    }
    setParams(withReplace({ q: next }), { replace: true });
  };

  const onClear = () => {
    setParams(withReplace({}), { replace: true });
  };

  // A busca troca a entrada sem perder o modo troca.
  function withReplace(next: Record<string, string>): Record<string, string> {
    return replaceId ? { ...next, [REPLACE_PARAM]: replaceId } : next;
  }

  const stopReplacing = () => {
    const next = new URLSearchParams(params);
    next.delete(REPLACE_PARAM);
    setParams(next, { replace: true });
  };

  // Separou: fecha a escolha (o back do pick, no celular) e só então troca o /add pela tela da
  // música. Assim o histórico fica Biblioteca → música, e o back dela volta para a Biblioteca.
  // Na troca de vídeo, volta para a música: o histórico continua Biblioteca → música.
  const separated = useRef<{ id: string; replaced: boolean } | null>(null);
  const onSeparated = (sessionId?: string) => {
    separated.current = sessionId ? { id: sessionId, replaced: replacing !== undefined } : null;
    clearPick();
  };
  useEffect(() => {
    const done = separated.current;
    if (done === null || pick !== null) return;
    separated.current = null;
    if (done.replaced) backToSong();
    else void navigate(sessionPath(done.id), { replace: true });
  }, [pick, navigate, backToSong]);

  const select = (index: number) => {
    // No desktop a escolha só troca o card; no celular abre o sheet (o back fecha).
    setPick(String(index), { replace: isDesktop });
  };

  let body: ReactNode;
  if (!q) {
    body = null;
  } else if (search.isPending) {
    body = <SkeletonList rows={3} label={strings.app.loading} />;
  } else if (search.isError) {
    const linkError = isApiError(search.error) && search.error.status === 422;
    // yt-dlp velho: a mensagem do servidor diz isso, e a sugestão de atualizar vem junto.
    const outdated = isApiError(search.error) && suggestsYtDlpUpdate(search.error.code);
    body = (
      <ErrorState
        title={linkError ? strings.add.linkErrorTitle : strings.add.unavailableTitle}
        body={linkError || outdated ? search.error.message : strings.add.unavailableBody}
        action={
          linkError ? undefined : (
            <div className={styles.errorActions}>
              {outdated && <YtDlpHint />}
              <Button
                variant="secondary"
                onClick={() => void search.refetch()}
                disabled={search.isFetching}
              >
                {strings.common.retry}
              </Button>
            </div>
          )
        }
      />
    );
  } else if (results && results.length === 0) {
    body = <EmptyState title={strings.add.emptyTitle(q)} body={strings.add.emptyBody} />;
  } else if (results) {
    body = (
      <ResultList
        results={results}
        selected={picked ? pickIndex : null}
        onSelect={select}
        isDesktop={isDesktop}
      />
    );
  }

  return (
    <div className={styles.page}>
      <div className={styles.columns}>
        <div className={styles.main}>
          <div className={styles.head}>
            {!isDesktop && (
              <Button
                variant="ghost"
                icon="chevron_left"
                iconOnly
                label={strings.nav.backToLibrary}
                onClick={goBack}
              />
            )}
            <h1 className={styles.title}>{strings.add.title}</h1>
          </div>
          {replacing && (
            <div className={styles.replacing} role="status">
              <div className={styles.replacingText}>
                <span className={styles.replacingLabel}>{strings.add.replacing}</span>
                <span className={styles.replacingName}>{displayName(replacing)}</span>
                <span className={styles.replacingHint}>{strings.add.replacingHint}</span>
              </div>
              <Button
                variant="ghost"
                icon="close"
                iconOnly
                label={strings.add.stopReplacing}
                onClick={stopReplacing}
              />
            </div>
          )}
          <SearchBox query={q} onSearch={onSearch} onClear={onClear} />
          {body}
        </div>
        {isDesktop && picked && (
          <aside className={styles.aside}>
            <IdentityForm
              key={picked.source_url}
              result={picked}
              variant="card"
              onSeparated={onSeparated}
              replacing={replacing}
            />
          </aside>
        )}
      </div>
      {!isDesktop && (
        <BottomSheet open={picked !== null} onClose={clearPick} label={strings.identity.title}>
          {picked && (
            <IdentityForm
              key={picked.source_url}
              result={picked}
              variant="sheet"
              onSeparated={onSeparated}
              replacing={replacing}
            />
          )}
        </BottomSheet>
      )}
    </div>
  );
}
