import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';

import { listSessions, searchArtists } from '../../api/endpoints';
import type { SessionCounts, SessionSort, SessionState } from '../../api/types';
import { queryKeys } from '../../app/queryKeys';
import { ACTIVE_STATES } from '../../lib/session';

/** Biblioteca do PC: 8 por página, numerada (#114, painel). Cabe em 900px sem rolar. */
export const DESKTOP_PAGE_SIZE = 8;
/** Celular: 10 de cada vez, com rolagem infinita e "Mostrar mais" de reserva. */
export const MOBILE_PAGE_SIZE = 10;
/** Artistas na gaveta/popover (#78): os mais usados; a busca acha o resto. */
export const ARTIST_OPTIONS_LIMIT = 50;

export const FILTERS = ['all', 'ready', 'active', 'draft', 'failed'] as const;
export type LibraryFilter = (typeof FILTERS)[number];

export const SORTS = [
  'newest',
  'oldest',
  'title',
  'artist',
  'longest',
  'shortest',
] as const satisfies readonly SessionSort[];

export const filterStates: Record<LibraryFilter, SessionState[] | undefined> = {
  all: undefined,
  ready: ['ready'],
  active: [...ACTIVE_STATES],
  draft: ['draft'],
  failed: ['failed'],
};

export function filterCount(filter: LibraryFilter, counts: SessionCounts | undefined): number {
  if (!counts) return 0;
  const states = filterStates[filter] ?? (Object.keys(counts) as SessionState[]);
  return states.reduce((sum, state) => sum + counts[state], 0);
}

export function parseFilter(value: string | null): LibraryFilter {
  return (FILTERS as readonly string[]).includes(value ?? '') ? (value as LibraryFilter) : 'all';
}

/** Ordenações oferecidas: num repertório (#77), a "Ordem do show" vem primeiro e é a padrão. */
export function sortOptions(inSetlist: boolean): readonly SessionSort[] {
  return inSetlist ? ['show', ...SORTS] : SORTS;
}

/** A ordenação padrão (a que não vai para a URL). */
export function defaultSort(inSetlist: boolean): SessionSort {
  return inSetlist ? 'show' : 'newest';
}

export function parseSort(value: string | null, inSetlist = false): SessionSort {
  return (sortOptions(inSetlist) as readonly string[]).includes(value ?? '')
    ? (value as SessionSort)
    : defaultSort(inSetlist);
}

/** Página da URL (`?p=`, a partir de 1); qualquer outra coisa é a 1ª. */
export function parsePage(value: string | null): number {
  const page = Number(value);
  return Number.isInteger(page) && page >= 1 ? page : 1;
}

/** Uma página da Biblioteca do PC (`pageSize` por página). */
export function useLibraryPage({
  q,
  artist,
  setlist,
  filter,
  sort,
  page,
  pageSize,
  enabled = true,
}: {
  q: string;
  artist: string;
  setlist: string;
  filter: LibraryFilter;
  sort: SessionSort;
  page: number;
  pageSize: number;
  enabled?: boolean;
}) {
  const params = {
    q: q || undefined,
    artist: artist || undefined,
    setlist: setlist || undefined,
    state: filterStates[filter],
    sort,
  };
  return useQuery({
    queryKey: queryKeys.sessionLibraryPage(params, page, pageSize),
    queryFn: ({ signal }) =>
      listSessions({ ...params, limit: pageSize, offset: (page - 1) * pageSize }, signal),
    enabled,
    // Trocar de página, filtro ou busca mantém a anterior na tela até chegar a nova.
    placeholderData: keepPreviousData,
  });
}

/** Biblioteca do celular: `MOBILE_PAGE_SIZE` de cada vez, a próxima ao rolar até o fim. */
export function useLibraryInfinite({
  q,
  artist,
  setlist,
  filter,
  sort,
  enabled = true,
}: {
  q: string;
  artist: string;
  setlist: string;
  filter: LibraryFilter;
  sort: SessionSort;
  enabled?: boolean;
}) {
  const params = {
    q: q || undefined,
    artist: artist || undefined,
    setlist: setlist || undefined,
    state: filterStates[filter],
    sort,
  };
  return useInfiniteQuery({
    queryKey: queryKeys.sessionLibrary(params),
    queryFn: ({ pageParam, signal }) =>
      listSessions({ ...params, limit: MOBILE_PAGE_SIZE, offset: pageParam }, signal),
    initialPageParam: 0,
    enabled,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((sum, page) => sum + page.items.length, 0);
      return last.items.length > 0 && loaded < last.total ? loaded : undefined;
    },
    // Trocar filtro ou busca mantém a lista anterior na tela até chegar a nova.
    placeholderData: keepPreviousData,
  });
}

/**
 * Chave do artista para marcar o escolhido, como a do servidor (`normalize_artist`): sem acento,
 * caixa, pontuação nem "official/vevo". O servidor agrupa "Queen Official" em "Queen".
 */
export function artistKey(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\b(official|vevo)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Artistas da gaveta/popover Artista ▾ (#78), com a contagem; `q` busca no servidor. */
export function useArtistOptions(q: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.artistOptions(q),
    queryFn: ({ signal }) => searchArtists(q, signal, ARTIST_OPTIONS_LIMIT),
    enabled,
    placeholderData: keepPreviousData,
  });
}
