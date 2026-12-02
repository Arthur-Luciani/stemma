import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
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
import { Modal } from '../../ui/Modal';
import { SkeletonList } from '../../ui/Skeleton';
import { useIsDesktop } from '../../ui/useMediaQuery';
import styles from './AddPage.module.css';
import { suggestsYtDlpUpdate } from '../ytdlp/status';
import { useSession } from '../session/hooks';
import { useBackgroundLibrary } from '../library/background';
import { LibraryPage } from '../library/LibraryPage';
import { YtDlpHint } from '../ytdlp/YtDlpHint';
import { useSearch } from './hooks';
import { IdentityForm } from './IdentityForm';
import { cascadeItem, cascadeStyle } from '../../ui/cascade';
import { panelKey } from './keys';
import { KindTag } from './KindTag';
import { PreviewBar, PreviewProvider } from './preview';
import { usePreviewState } from './previewState';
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
        {isDesktop
          ? strings.add.resultsYouTube(results.length)
          : `${strings.add.results(results.length)} · ${strings.add.resultsTapHint}`}
      </div>
      {/* Nova busca = lista nova, que entra em cascata (#68). */}
      <ul
        key={results[0]?.source_url ?? ''}
        className={styles.results}
        aria-label={strings.add.resultsLabel}
      >
        {results.map((result, index) => (
          <li
            key={result.source_url}
            className={cx(cascadeItem, styles.result, selected === index && styles.selected)}
            style={cascadeStyle(index)}
          >
            <Thumbnail result={result} size={isDesktop ? 'xl' : 'md'} preview />
            {/* A linha inteira escolhe (o botão cobre a linha); o ▶ da thumb fica por cima. */}
            <button
              type="button"
              data-result={index}
              aria-pressed={selected === index}
              className={styles.pick}
              onClick={() => {
                onSelect(index);
              }}
            >
              <span className={styles.resultTitle}>{result.source_title}</span>
              {result.source_channel && (
                <span className={styles.resultChannel}>{result.source_channel}</span>
              )}
              <KindTag kind={result.kind} />
            </button>
            {!isDesktop && selected === index && (
              <Icon name="check_circle" filled className={styles.check} />
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * `/add` (ADR 0020): buscar (ou colar link) → escolher → confirmar identidade → Separar → tela da
 * música. A busca troca a entrada do histórico: o back volta para a Biblioteca. O ▶ de cada
 * resultado ouve 30 s sem escolher (#79); sair do Adicionar para e apaga as prévias.
 */
export function AddPage() {
  return (
    <PreviewProvider>
      <AddScreen />
    </PreviewProvider>
  );
}

function AddScreen() {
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
  const formId = useId();
  const panelList = useRef<HTMLDivElement>(null);
  const results = search.data;
  const preview = usePreviewState().player;
  // Busca nova: a prévia de um resultado que saiu da lista não pode seguir tocando sem controle.
  useEffect(() => {
    preview?.stop();
  }, [q, preview]);

  const pickIndex = pick === null ? null : Number(pick);
  const picked =
    pickIndex !== null && Number.isInteger(pickIndex) ? (results?.[pickIndex] ?? null) : null;

  // Link colado: o único resultado já vem escolhido. No PC (#115), o 1º de toda busca, como no
  // painel. Só uma vez por busca: depois de fechar (ou separar), a escolha não pode voltar sozinha.
  const autoPickedFor = useRef<string | null>(null);
  useEffect(() => {
    if (pick !== null || !results?.length) return;
    if (!isDesktop && !(isLink(q) && results.length === 1)) return;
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

  const replaceBanner = replacing && (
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
  );

  if (isDesktop) {
    return (
      <AddPanel
        onClose={replaceId ? backToSong : goBack}
        formId={formId}
        count={results?.length ?? 0}
        index={picked ? pickIndex : null}
        onPreview={() => {
          if (picked) preview?.toggle(picked.source_url);
        }}
        onMove={(index) => {
          setPick(String(index), { replace: true });
          // O foco acompanha: a lista rola até o escolhido.
          panelList.current
            ?.querySelector<HTMLElement>(`[data-result="${String(index)}"]`)
            ?.focus();
        }}
        left={
          <>
            {replaceBanner}
            <SearchBox query={q} onSearch={onSearch} onClear={onClear} autoFocus />
            <div ref={panelList} className={styles.panelResults}>
              {body}
            </div>
          </>
        }
        right={
          picked ? (
            <div key={picked.source_url} className={styles.picked}>
              <Thumbnail result={picked} size="hero" preview />
              <span className={styles.pickedTitle}>{picked.source_title}</span>
              <KindTag kind={picked.kind} />
              <IdentityForm
                id={formId}
                result={picked}
                variant="panel"
                onSeparated={onSeparated}
                replacing={replacing}
              />
            </div>
          ) : q && results?.length ? (
            <p className={styles.pickHint}>{strings.add.pickHint}</p>
          ) : null
        }
      />
    );
  }

  return (
    <div className={styles.page}>
      <div className={styles.columns}>
        <div className={styles.main}>
          <div className={styles.head}>
            <Button
              variant="ghost"
              icon="chevron_left"
              iconOnly
              label={strings.nav.backToLibrary}
              onClick={goBack}
            />
            <h1 className={styles.title}>{strings.add.title}</h1>
          </div>
          {replaceBanner}
          <SearchBox query={q} onSearch={onSearch} onClear={onClear} />
          {body}
          {results && <PreviewBar results={results} />}
        </div>
      </div>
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
    </div>
  );
}

/**
 * PC (#115, painel "Adicionar · PC"): o Adicionar num painel de duas colunas sobre a Biblioteca
 * escurecida (a Biblioteca de onde se veio, só para ver). ↑↓ escolhem, Espaço ouve a prévia do
 * escolhido (#79) e Enter separa; Esc, ✕, o véu e o back fecham.
 */
function AddPanel({
  onClose,
  formId,
  count,
  index,
  onMove,
  onPreview,
  left,
  right,
}: {
  onClose: () => void;
  formId: string;
  count: number;
  index: number | null;
  onMove: (index: number) => void;
  onPreview: () => void;
  left: ReactNode;
  right: ReactNode;
}) {
  const background = useBackgroundLibrary();
  const behind = useRef<HTMLDivElement>(null);
  // A Biblioteca por trás não recebe foco nem clique (React 18 ainda não tipa o `inert`).
  useEffect(() => {
    behind.current?.setAttribute('inert', '');
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Na coluna da direita as setas rolam o formulário (tela baixa), como no resto da web.
    const inForm = event.target instanceof Element && event.target.closest('[data-panel-right]');
    if (inForm && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) return;
    const action = panelKey(event, { count, index });
    if (!action) return;
    event.preventDefault();
    if (action.type === 'move') onMove(action.index);
    else if (action.type === 'preview') onPreview();
    else (document.getElementById(formId) as HTMLFormElement | null)?.requestSubmit();
  };

  return (
    <>
      <div ref={behind} aria-hidden="true">
        <LibraryPage background={background} />
      </div>
      <Modal
        open
        onClose={onClose}
        label={strings.add.panelLabel}
        layerClassName={styles.panelLayer}
        panelClassName={styles.panel}
      >
        <div className={styles.panelInner} onKeyDown={onKeyDown}>
          <header className={styles.panelHead}>
            <h1 className={styles.panelTitle}>{strings.add.title}</h1>
            <span className={styles.keysHint}>{strings.add.keysHint}</span>
            <button type="button" className={styles.close} onClick={onClose}>
              <span className={styles.key} aria-hidden="true">
                {strings.about.closeHint}
              </span>
              <Icon name="close" size={22} />
              <span className={styles.visuallyHidden}>{strings.common.close}</span>
            </button>
          </header>
          <div className={styles.panelBody}>
            <div className={styles.panelLeft}>{left}</div>
            <div className={styles.panelRight} data-panel-right>
              {right}
            </div>
          </div>
        </div>
      </Modal>
    </>
  );
}
