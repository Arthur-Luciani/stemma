import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';

import type { Session } from '../../api/types';
import { useUrlParam } from '../../app/useUrlParam';
import { errorMessage } from '../../app/useErrorToast';
import { addPath, isLink } from '../../lib/links';
import { queuePositions } from '../../lib/session';
import { strings } from '../../strings';
import { BottomSheet, SheetAction } from '../../ui/BottomSheet';
import { Button, ButtonLink } from '../../ui/Button';
import { EmptyState, ErrorState } from '../../ui/EmptyState';
import { Icon } from '../../ui/Icon';
import { Logo } from '../../ui/Logo';
import { Menu } from '../../ui/Menu';
import { SegmentedControl } from '../../ui/SegmentedControl';
import { SkeletonList } from '../../ui/Skeleton';
import { useIsDesktop } from '../../ui/useMediaQuery';
import { useJobs } from '../processing/hooks';
import { AboutLinks } from '../about/AboutEntry';
import { ProcessingButton } from '../processing/ProcessingButton';
import { usePlaybackState } from '../mixer/hooks';
import { usePlayerSnapshot } from '../player/hooks';
import { useMenuItems, type SessionAct } from './actions';
import {
  DESKTOP_PAGE_SIZE,
  FILTERS,
  filterCount,
  parseFilter,
  parsePage,
  parseSort,
  SORTS,
  useLibrary,
  useLibraryPage,
  type LibraryFilter,
} from './hooks';
import { useAddLinkState } from './background';
import styles from './LibraryPage.module.css';
import { Pagination } from './Pagination';
import { ChangeCover } from '../cover/ChangeCover';
import { DeleteSessionDialog, EditSessionDialog } from './SessionDialogs';
import { SessionCard, SessionRow } from './SessionItems';

function ActionsSheet({
  session,
  open,
  onClose,
}: {
  session: Session;
  open: (act: SessionAct, session: Session) => void;
  onClose: () => void;
}) {
  const items = useMenuItems(session, open, onClose);
  return (
    <BottomSheet open onClose={onClose} label={session.title}>
      <div className={styles.sheetTitle}>
        {session.title} · <span className={styles.mono}>{session.code}</span>
      </div>
      <div className={styles.sheetActions}>
        {items.map((item) => (
          <SheetAction
            key={item.label}
            icon={item.icon ?? 'more_horiz'}
            label={item.label}
            destructive={item.destructive}
            onSelect={item.onSelect}
          />
        ))}
      </div>
    </BottomSheet>
  );
}

/** Rola até o fim → carrega a próxima página (o botão fica de reserva). */
function useInfiniteSentinel(onVisible: () => void, enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const callback = useRef(onVisible);
  useEffect(() => {
    callback.current = onVisible;
  });
  useEffect(() => {
    const node = ref.current;
    if (!enabled || !node || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) callback.current();
      },
      { rootMargin: '400px' },
    );
    observer.observe(node);
    return () => {
      observer.disconnect();
    };
  }, [enabled]);
  return ref;
}

/**
 * Biblioteca: busca, filtros por estado com contagem, ordenação, tabela/cards, ações. No PC
 * (#114), a barra lateral com a barrinha no pé e a tabela em páginas de 8 (`?p=`); no celular,
 * a lista com rolagem infinita.
 */
export function LibraryPage({ background }: { background?: string } = {}) {
  const isDesktop = useIsDesktop();
  const navigate = useNavigate();
  const [urlParams, setParams] = useSearchParams();
  // Por trás do Adicionar do PC (#115): a Biblioteca de onde se veio, só para ver.
  const readOnly = background !== undefined;
  const params = useMemo(() => {
    if (!readOnly) return urlParams;
    // Por trás, sempre a 1ª página: a lista pode ter encolhido desde que se saiu dela.
    const behind = new URLSearchParams(background);
    behind.delete('p');
    return behind;
  }, [readOnly, background, urlParams]);
  const addState = useAddLinkState();
  const q = params.get('q') ?? '';
  const filter = parseFilter(params.get('f'));
  const sort = parseSort(params.get('sort'));
  const page = parsePage(params.get('p'));
  // A lista entra em cascata ao abrir, paginar e filtrar; um refetch, um evento do /ws ou a
  // busca enquanto se digita não mudam a `key` e não animam de novo (#68).
  const listKey = `${params.get('f') ?? ''}|${sort}|${String(page)}`;

  const [draft, setDraft] = useState(q);
  const [syncedQ, setSyncedQ] = useState(q);
  // A URL mudou por fora (back/forward): o campo acompanha. Se a mudança veio do próprio
  // campo (debounce grava o texto aparado), não mexe, senão some o espaço que se digita.
  if (syncedQ !== q) {
    setSyncedQ(q);
    if (draft.trim() !== q) setDraft(q);
  }
  const searchRef = useRef<HTMLInputElement>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (typingTimer.current !== null) clearTimeout(typingTimer.current);
    },
    [],
  );

  // Mudar busca, filtro ou ordenação volta para a 1ª página (o `p` só fica se vier junto).
  // Trocar de página empilha (o back volta à anterior); o resto substitui.
  const update = (changes: Record<string, string | null>, replace = true) => {
    if (readOnly) return;
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (!('p' in changes)) next.delete('p');
        for (const [key, value] of Object.entries(changes)) {
          if (value === null || value === '') next.delete(key);
          else next.set(key, value);
        }
        return next;
      },
      { replace },
    );
  };

  // Busca digitada → URL com debounce, sem empilhar histórico.
  const onSearchChange = (value: string) => {
    if (typingTimer.current !== null) clearTimeout(typingTimer.current);
    setDraft(value);
    typingTimer.current = setTimeout(() => {
      typingTimer.current = null;
      update({ q: value.trim() });
    }, 300);
  };

  // `/` foca a busca (desktop), menos quando já se digita em algum campo.
  useEffect(() => {
    if (!isDesktop || readOnly) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target?.isContentEditable === true;
      if (event.key === '/' && !typing && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, [isDesktop, readOnly]);

  const library = useLibrary({ q, filter, sort, enabled: !isDesktop });
  const paged = useLibraryPage({ q, filter, sort, page, enabled: isDesktop });
  const query = isDesktop ? paged : library;
  const pages = library.data?.pages;
  const infinite = useMemo(() => pages?.flatMap((p) => p.items) ?? [], [pages]);
  const sessions = isDesktop ? (paged.data?.items ?? []) : infinite;
  const counts = isDesktop ? paged.data?.counts : pages?.[0]?.counts;
  const total = filterCount('all', counts);
  const filteredTotal = paged.data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(filteredTotal / DESKTOP_PAGE_SIZE));

  // Página além do fim (excluiu a última música dela, link velho): cai para a última.
  const settled = isDesktop && paged.data !== undefined && !paged.isPlaceholderData;
  useEffect(() => {
    if (readOnly || !settled || page <= pageCount) return;
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (pageCount > 1) next.set('p', String(pageCount));
        else next.delete('p');
        return next;
      },
      { replace: true },
    );
  }, [readOnly, settled, page, pageCount, setParams]);

  // "Tocando" só enquanto a música da barrinha toca de fato (pausada ou com erro, não).
  const player = usePlayerSnapshot();
  const playbackState = usePlaybackState(player.engine);
  const playing =
    player.error === null && (playbackState === 'playing' || playbackState === 'buffering')
      ? player.sessionId
      : null;
  const pastEnd = settled && page > pageCount;

  const { data: jobs } = useJobs();
  const positions = useMemo(() => queuePositions(jobs), [jobs]);

  // Menu/diálogos na URL (`?act=edit:<id>`): o back do Android fecha.
  const [act, setAct, clearAct] = useUrlParam('act');
  const [actKind, actId] = act ? (act.split(':') as [string, string | undefined]) : [];
  const actSession = sessions.find((s) => s.id === actId);
  const open = (kind: SessionAct, session: Session) => {
    // Do sheet para o diálogo troca o valor sem empilhar (fechar volta para a lista).
    setAct(`${kind}:${session.id}`);
  };

  const { fetchNextPage, hasNextPage, isFetchingNextPage } = library;
  const sentinel = useInfiniteSentinel(() => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, hasNextPage);

  const filterOptions = FILTERS.map((value) => ({
    value,
    label:
      isDesktop && counts
        ? strings.library.filterWithCount(
            strings.library.filters[value],
            filterCount(value, counts),
          )
        : isDesktop
          ? strings.library.filters[value]
          : value === 'active'
            ? strings.library.filterCount(
                strings.library.filters.active,
                filterCount('active', counts),
              )
            : strings.library.filters[value],
  }));

  const sortItems = SORTS.map((value) => ({
    label: strings.library.sorts[value],
    checked: value === sort,
    onSelect: () => {
      update({ sort: value === 'newest' ? null : value });
    },
  }));

  let body;
  // `pastEnd`: a página sumiu (o efeito acima a corrige); o esqueleto evita o "nada aqui".
  if (query.isPending || pastEnd) {
    body = <SkeletonList rows={5} thumb={false} label={strings.app.loading} />;
  } else if (query.isError) {
    body = (
      <ErrorState
        title={strings.errors.loadFailed}
        body={errorMessage(query.error)}
        action={
          <Button variant="secondary" onClick={() => void query.refetch()}>
            {strings.common.retry}
          </Button>
        }
      />
    );
  } else if (sessions.length === 0 && total === 0 && !q) {
    body = (
      <EmptyState
        icon="bars"
        title={strings.library.emptyTitle}
        body={strings.library.emptyBody}
        action={
          <ButtonLink to="/add" state={addState} variant="primary" icon="add">
            {strings.library.emptyAction}
          </ButtonLink>
        }
      />
    );
  } else if (sessions.length === 0) {
    // Buscou e não achou: talvez a música ainda não esteja aqui. A ponte leva ao YouTube.
    body = (
      <EmptyState
        title={strings.library.noMatchTitle}
        body={strings.library.noMatchBody}
        action={
          q ? (
            <ButtonLink
              to={addPath(q)}
              state={addState}
              viewTransition
              variant="secondary"
              icon="travel_explore"
            >
              {strings.library.searchYouTube(q)}
            </ButtonLink>
          ) : undefined
        }
      />
    );
  } else if (isDesktop) {
    const c = strings.library.columns;
    body = (
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col" className={styles.coverCol}>
              <span className={styles.visuallyHidden}>{c.cover}</span>
            </th>
            <th scope="col">{c.song}</th>
            <th scope="col">{c.code}</th>
            <th scope="col">{c.state}</th>
            <th scope="col">{c.duration}</th>
            <th scope="col" className={styles.createdCol}>
              {c.created}
            </th>
            <th scope="col">
              <span className={styles.visuallyHidden}>{c.actions}</span>
            </th>
          </tr>
        </thead>
        <tbody key={listKey}>
          {sessions.map((session, index) => (
            <SessionRow
              key={session.id}
              index={index}
              session={session}
              position={positions.get(session.id)}
              playing={session.id === playing}
              open={open}
            />
          ))}
        </tbody>
      </table>
    );
  } else {
    body = (
      <ul key={listKey} className={styles.cards}>
        {sessions.map((session, index) => (
          <SessionCard
            key={session.id}
            index={index}
            session={session}
            position={positions.get(session.id)}
            open={open}
          />
        ))}
      </ul>
    );
  }

  const searchField = (
    <label className={styles.search}>
      <Icon name="search" size={20} className={styles.searchIcon} />
      <input
        ref={searchRef}
        type="search"
        aria-label={strings.library.searchLabel}
        placeholder={
          isDesktop
            ? strings.library.searchPlaceholder
            : counts
              ? strings.library.searchIn(total)
              : strings.library.searchOrPaste
        }
        className={styles.searchInput}
        value={draft}
        onChange={(event) => {
          onSearchChange(event.target.value);
        }}
        onPaste={(event) => {
          // Link colado: é para adicionar, não para buscar aqui (ADR 0020). Só no colar: digitar
          // uma URL letra a letra não pode sair da tela no meio. O Adicionar já escolhe o vídeo.
          const text = event.clipboardData.getData('text');
          if (!isLink(text)) return;
          event.preventDefault();
          if (typingTimer.current !== null) clearTimeout(typingTimer.current);
          typingTimer.current = null;
          void navigate(addPath(text.trim()), { state: addState });
        }}
      />
      {isDesktop && <kbd className={styles.kbd}>/</kbd>}
    </label>
  );
  const filters = (
    <SegmentedControl<LibraryFilter>
      label={strings.library.filtersLabel}
      options={filterOptions}
      value={filter}
      tone="neutral"
      variant="chips"
      className={styles.filters}
      onChange={(value) => {
        update({ f: value === 'all' ? null : value });
      }}
    />
  );
  const sortMenu = (
    <Menu
      label={strings.library.sortLabel}
      triggerText={strings.library.sorts[sort]}
      items={sortItems}
      className={styles.sort}
    />
  );
  const overlays = (
    <>
      {actSession && actKind === 'menu' && (
        <ActionsSheet session={actSession} open={open} onClose={clearAct} />
      )}
      {actSession && actKind === 'edit' && (
        <EditSessionDialog key={actSession.id} session={actSession} onClose={clearAct} />
      )}
      {actSession && actKind === 'cover' && (
        <ChangeCover key={actSession.id} session={actSession} onClose={clearAct} />
      )}
      {actSession && actKind === 'delete' && (
        <DeleteSessionDialog session={actSession} onClose={clearAct} />
      )}
    </>
  );

  if (isDesktop) {
    return (
      <div className={styles.desktop}>
        {/* Barra lateral (#114): Todas as músicas; os Repertórios (#77) entram aqui. A barrinha
            fica no pé dela (a casca a posiciona). */}
        <nav className={styles.sidebar} aria-label={strings.library.sidebar}>
          <Link
            to="/"
            className={styles.allSongs}
            aria-current={!q && filter === 'all' ? 'page' : undefined}
          >
            <span>{strings.library.allSongs}</span>
            {counts && <span className={styles.allCount}>{total}</span>}
          </Link>
        </nav>
        <div className={styles.main}>
          <div className={styles.desktopHead}>
            <h1 className={styles.title}>{strings.library.title}</h1>
            {counts && <span className={styles.count}>{strings.library.count(total)}</span>}
          </div>
          <div className={styles.searchRow}>
            {searchField}
            {sortMenu}
          </div>
          {filters}
          {body}
          {paged.data && filteredTotal > 0 && (
            <Pagination
              page={Math.min(page, pageCount)}
              pageSize={DESKTOP_PAGE_SIZE}
              total={filteredTotal}
              onChange={(next) => {
                update({ p: next > 1 ? String(next) : null }, false);
              }}
            />
          )}
          {overlays}
        </div>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        {/* Celular: o logo abre a tela; o título fica só para leitor de tela (painel Impresso). */}
        <Logo />
        <h1 className={styles.visuallyHidden}>{strings.library.title}</h1>
        <span className={styles.about}>
          <ProcessingButton />
          <AboutLinks />
        </span>
        {searchField}
      </div>
      <div className={styles.toolbar}>
        {filters}
        {sortMenu}
      </div>
      {body}
      {hasNextPage && (
        <div ref={sentinel} className={styles.more}>
          <Button
            variant="ghost"
            disabled={isFetchingNextPage}
            onClick={() => void fetchNextPage()}
          >
            {strings.common.loadMore}
          </Button>
        </div>
      )}
      {overlays}
    </div>
  );
}
