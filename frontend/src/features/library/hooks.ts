import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { listSessions, searchArtists } from '../../api/endpoints';
import type { SessionCounts, SessionSort, SessionState } from '../../api/types';
import { queryKeys } from '../../app/queryKeys';
import { ACTIVE_STATES } from '../../lib/session';

/** Biblioteca do PC: 8 por página, numerada (#114, painel). Cabe em 900px sem rolar. */
export const DESKTOP_PAGE_SIZE = 8;
/** Celular: 7 por página (#78, painel), no lugar da rolagem infinita. */
export const MOBILE_PAGE_SIZE = 7;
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

/** Uma página da Biblioteca (`pageSize` por página: 8 no PC, 7 no celular). */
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
