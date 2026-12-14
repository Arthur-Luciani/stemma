import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';

import { isApiError } from '../../api/client';
import type { Session } from '../../api/types';
import { useSwapUrlParam, useUrlParam } from '../../app/useUrlParam';
import { errorMessage } from '../../app/useErrorToast';
import { addPath, isLink } from '../../lib/links';
import { queuePositions } from '../../lib/session';
import { strings } from '../../strings';
import { usePrefetchCoverPanels } from '../door/usePrefetchCoverPanels';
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
  MOBILE_PAGE_SIZE,
  parseFilter,
  parsePage,
  defaultSort,
  parseSort,
  sortOptions,
  useLibraryInfinite,
  useLibraryPage,
  type LibraryFilter,
} from './hooks';
import { ArtistOptions, ArtistPopover, FilterChip, FilterOption } from './LibraryFilters';
import filterStyles from './LibraryFilters.module.css';
import { useAddLinkState } from './background';
import styles from './LibraryPage.module.css';
import { Pagination } from './Pagination';
import { ChangeCover } from '../cover/ChangeCover';
import { DeleteSessionDialog, EditSessionDialog } from './SessionDialogs';
import { SessionCard, SessionRow } from './SessionItems';
import { useSetlists } from '../setlists/hooks';
import { SetlistEditor } from '../setlists/SetlistEditor';
import { SetlistOptions, SetlistSidebar } from '../setlists/SetlistNav';
import { AddToSetlist } from '../setlists/AddToSetlist';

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

/** Rolou até perto do fim → carrega a próxima leva (o botão fica de reserva). */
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

/** Gaveta de filtro aberta no celular (`?filtro=`), para o back do Android fechar. */
const FILTER_SHEETS = ['repertorio', 'artista', 'estado', 'ordem'] as const;
type FilterSheet = (typeof FILTER_SHEETS)[number];

/**
 * Biblioteca: busca, filtros (artista e estado, com contagem), ordenação, tabela/cards, ações. No
 * PC (#114), a barra lateral com a barrinha no pé e a tabela em páginas de 8 (`?p=`); no celular
 * (#78), os filtros compactos com gavetas e a lista de 10 em 10, carregando mais ao rolar.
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
  const artist = params.get('artist') ?? '';
  // Repertório (#77): só as músicas dele, na ordem do show por padrão.
  const rep = params.get('rep') ?? '';
  const filter = parseFilter(params.get('f'));
  const sort = parseSort(params.get('sort'), !!rep);
  // A página (`?p=`) é só do PC; o celular rola.
  const page = isDesktop ? parsePage(params.get('p')) : 1;
  // A lista entra em cascata ao abrir, paginar e filtrar; um refetch, um evento do /ws ou a
  // busca enquanto se digita não mudam a `key` e não animam de novo (#68).
  const listKey = `${rep}|${artist}|${params.get('f') ?? ''}|${sort}|${String(page)}`;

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

  const pageSize = DESKTOP_PAGE_SIZE;
  const listFilters = { q, artist, setlist: rep, filter, sort };
  const paged = useLibraryPage({ ...listFilters, page, pageSize, enabled: isDesktop });
  const infinite = useLibraryInfinite({ ...listFilters, enabled: !isDesktop });
  const query = isDesktop ? paged : infinite;
  const loadedPages = infinite.data?.pages;
  const loaded = useMemo(() => loadedPages?.flatMap((p) => p.items) ?? [], [loadedPages]);
  const first = isDesktop ? paged.data : loadedPages?.[0];
  const setlists = useSetlists({ enabled: !readOnly || isDesktop });
  const setlistItems = setlists.data?.items;
  const currentSetlist = rep ? setlistItems?.find((s) => s.id === rep) : undefined;
  const libraryTotal = setlists.data?.library_total;
  const showOrder = first?.show_order ?? undefined;
  const sessions = isDesktop ? (paged.data?.items ?? []) : loaded;
  usePrefetchCoverPanels(sessions);
  const counts = first?.counts;
  const total = filterCount('all', counts);
  const filteredTotal = first?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(filteredTotal / pageSize));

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

  const { fetchNextPage, hasNextPage, isFetchingNextPage } = infinite;
  const canLoadMore = !isDesktop && hasNextPage && !infinite.isPlaceholderData;
  const sentinel = useInfiniteSentinel(() => {
    if (canLoadMore && !isFetchingNextPage) void fetchNextPage();
  }, canLoadMore);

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

  // Gavetas dos filtros do celular (#78). Escolher fecha a gaveta (o back, se ela empilhou) e só
  // depois aplica o filtro, senão as duas navegações brigam pela URL.
  const [sheetParam, setSheet, clearSheet] = useUrlParam('filtro');
  const sheet =
    isDesktop || readOnly || !FILTER_SHEETS.includes(sheetParam as FilterSheet)
      ? null
      : (sheetParam as FilterSheet);
  const pendingFilter = useRef<Record<string, string | null> | null>(null);
  useEffect(() => {
    if (sheetParam !== null || pendingFilter.current === null) return;
    const changes = pendingFilter.current;
    pendingFilter.current = null;
    update(changes);
  });
  const pickFilter = (changes: Record<string, string | null>) => {
    pendingFilter.current = changes;
    clearSheet();
  };

  const filterOptions = FILTERS.map((value) => ({
    value,
    label: counts
      ? strings.library.filterWithCount(strings.library.filters[value], filterCount(value, counts))
      : strings.library.filters[value],
  }));

  const sorts = sortOptions(!!rep);
  const sortValue = (value: (typeof sorts)[number]) =>
    value === defaultSort(!!rep) ? null : value;
  const sortItems = sorts.map((value) => ({
    label: strings.library.sorts[value],
    checked: value === sort,
    onSelect: () => {
      update({ sort: sortValue(value) });
    },
  }));
  // Trocar de repertório volta para a ordem padrão dele (a do show) ou da biblioteca.
  const pickSetlist = (id: string | null) => ({ rep: id, sort: null });

  // Editor de repertório (#77): `?editar=<id>`, `?editar=novo` ou `?editar=novo:<música>` (o
  // "Novo repertório" do "Adicionar a repertório" já começa com ela); o back fecha.
  const [editParam, setEditor, clearEditor] = useUrlParam('editar');
  const editing = readOnly ? null : editParam;
  const openEditor = (id: string | null) => {
    setEditor(id ?? 'novo');
  };
  const swapToEditor = useSwapUrlParam();

  let body;
  // `pastEnd`: a página sumiu (o efeito acima a corrige); o esqueleto evita o "nada aqui".
  if (query.isPending || pastEnd) {
    body = <SkeletonList rows={5} thumb={false} label={strings.app.loading} />;
  } else if (query.isError && isApiError(query.error, 'setlist_not_found')) {
    // Link velho de um repertório excluído: volta para todas as músicas, sem "tentar de novo".
    body = (
      <ErrorState
        title={errorMessage(query.error)}
        body={strings.library.setlistGoneBody}
        action={
          <Button
            variant="secondary"
            onClick={() => {
              update(pickSetlist(null));
            }}
          >
            {strings.library.allSongs}
          </Button>
        }
      />
    );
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
  } else if (sessions.length === 0 && total === 0 && !q && !artist && rep) {
    body = (
      <EmptyState
        icon="queue_music"
        title={strings.library.emptySetlistTitle}
        body={strings.library.emptySetlistBody}
        action={
          <Button
            variant="primary"
            icon="edit"
            onClick={() => {
              openEditor(rep);
            }}
          >
            {strings.library.editSetlist}
          </Button>
        }
      />
    );
  } else if (sessions.length === 0 && total === 0 && !q && !artist) {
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
            {showOrder && (
              <th scope="col" className={styles.orderCol}>
                <abbr title={strings.library.showOrderLabel}>{strings.library.showOrder}</abbr>
              </th>
            )}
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
              showOrder={showOrder ? (showOrder[session.id] ?? null) : undefined}
              open={open}
              onArtist={(name) => {
                update({ artist: name });
              }}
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
            // Cada leva nova entra em cascata a partir do começo.
            index={index % MOBILE_PAGE_SIZE}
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
  const pagination = paged.data && filteredTotal > 0 && (
    <Pagination
      page={Math.min(page, pageCount)}
      pageSize={pageSize}
      total={filteredTotal}
      onChange={(next) => {
        update({ p: next > 1 ? String(next) : null }, false);
      }}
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
      {actSession && actKind === 'setlists' && (
        <AddToSetlist
          session={actSession}
          desktop={isDesktop}
          onClose={clearAct}
          onNew={() => {
            swapToEditor('act', 'editar', `novo:${actSession.id}`);
          }}
        />
      )}
      {editing !== null && (
        <SetlistEditor
          key={editing}
          setlistId={editing.startsWith('novo') ? null : editing}
          seedSessionId={editing.startsWith('novo:') ? editing.slice(5) : undefined}
          desktop={isDesktop}
          onClose={clearEditor}
          onSaved={(saved, created) => {
            // Novo: a Biblioteca passa a mostrar o repertório criado (no lugar do editor).
            if (created) void navigate({ search: `?rep=${saved.id}` }, { replace: true });
            else clearEditor();
          }}
          onDeleted={(id) => {
            if (rep === id) void navigate({ search: '' }, { replace: true });
            else clearEditor();
          }}
        />
      )}
    </>
  );

  if (isDesktop) {
    return (
      <div className={styles.desktop}>
        {/* Barra lateral (#114): Todas as músicas e os Repertórios (#77). A barrinha fica no pé
            dela (a casca a posiciona). */}
        <nav className={styles.sidebar} aria-label={strings.library.sidebar}>
          <SetlistSidebar
            items={setlistItems ?? []}
            libraryTotal={libraryTotal}
            selected={rep}
            allActive={!q && !artist && !rep && filter === 'all'}
            onNew={() => {
              openEditor(null);
            }}
          />
        </nav>
        <div className={styles.main}>
          <div className={styles.desktopHead}>
            <h1 className={styles.title}>{currentSetlist?.name ?? strings.library.title}</h1>
            {counts && <span className={styles.count}>{strings.library.count(total)}</span>}
            {rep && currentSetlist && (
              <Button
                variant="secondary"
                icon="edit"
                className={styles.editSetlist}
                onClick={() => {
                  openEditor(rep);
                }}
              >
                {strings.library.editSetlist}
              </Button>
            )}
          </div>
          <div className={styles.searchRow}>
            {searchField}
            <ArtistPopover
              selected={artist}
              onPick={(name) => {
                update({ artist: name });
              }}
            />
            {sortMenu}
          </div>
          {filters}
          {body}
          {pagination}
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
      <div className={filterStyles.bar} role="group" aria-label={strings.library.filterBar}>
        <FilterChip
          label={currentSetlist?.name ?? strings.library.setlist}
          active={!!rep}
          onClick={() => {
            setSheet('repertorio');
          }}
        />
        <FilterChip
          label={artist || strings.library.artist}
          active={!!artist}
          onClick={() => {
            setSheet('artista');
          }}
        />
        <FilterChip
          label={filter === 'all' ? strings.library.state : strings.library.filters[filter]}
          active={filter !== 'all'}
          onClick={() => {
            setSheet('estado');
          }}
        />
        <FilterChip
          label={strings.library.sorts[sort]}
          onClick={() => {
            setSheet('ordem');
          }}
        />
      </div>
      {body}
      {canLoadMore && !query.isError && (
        <div ref={sentinel} className={styles.more}>
          <Button
            variant="ghost"
            disabled={isFetchingNextPage}
            onClick={() => void fetchNextPage()}
          >
            {strings.library.loadMore}
          </Button>
        </div>
      )}
      {sheet && (
        <BottomSheet
          open
          tall={sheet === 'artista'}
          onClose={clearSheet}
          label={
            sheet === 'repertorio'
              ? strings.library.setlist
              : sheet === 'artista'
                ? strings.library.artist
                : sheet === 'estado'
                  ? strings.library.state
                  : strings.library.sortTitle
          }
        >
          {sheet === 'repertorio' && (
            <>
              <div className={styles.sheetHead}>
                <h2 className={styles.sheetHeading}>{strings.library.setlist}</h2>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    swapToEditor('filtro', 'editar', 'novo');
                  }}
                >
                  {strings.library.newSetlist}
                </Button>
              </div>
              <SetlistOptions
                items={setlistItems ?? []}
                libraryTotal={libraryTotal}
                selected={rep}
                onPick={(id) => {
                  pickFilter(pickSetlist(id));
                }}
                onEdit={(id) => {
                  swapToEditor('filtro', 'editar', id);
                }}
              />
            </>
          )}
          {sheet === 'artista' && (
            <>
              <h2 className={styles.sheetHeading}>{strings.library.artist}</h2>
              <ArtistOptions
                selected={artist}
                onPick={(name) => {
                  pickFilter({ artist: name || null });
                }}
              />
            </>
          )}
          {sheet === 'estado' && (
            <>
              <h2 className={styles.sheetHeading}>{strings.library.state}</h2>
              <div className={filterStyles.options}>
                {FILTERS.map((value) => (
                  <FilterOption
                    key={value}
                    label={strings.library.filters[value]}
                    count={counts ? filterCount(value, counts) : undefined}
                    selected={value === filter}
                    onSelect={() => {
                      pickFilter({ f: value === 'all' ? null : value });
                    }}
                  />
                ))}
              </div>
            </>
          )}
          {sheet === 'ordem' && (
            <>
              <h2 className={styles.sheetHeading}>{strings.library.sortTitle}</h2>
              <div className={filterStyles.options}>
                {sorts.map((value) => (
                  <FilterOption
                    key={value}
                    label={strings.library.sorts[value]}
                    selected={value === sort}
                    onSelect={() => {
                      pickFilter({ sort: sortValue(value) });
                    }}
                  />
                ))}
              </div>
            </>
          )}
        </BottomSheet>
      )}
      {overlays}
    </div>
  );
}
