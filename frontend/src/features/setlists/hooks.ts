import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';

import {
  createSetlist,
  deleteSetlist,
  getSetlist,
  listSessions,
  listSetlists,
  saveSetlist,
  setSessionInSetlist,
} from '../../api/endpoints';
import type { Setlist, SetlistSave } from '../../api/types';
import { queryKeys } from '../../app/queryKeys';
import { useErrorToast } from '../../app/useErrorToast';
import { useDebounced } from '../add/hooks';

/** "Adicionar músicas" do editor (#77, painel): 20 por vez, com "Mostrar mais". */
export const PICKER_PAGE_SIZE = 20;

/** Repertórios com a contagem e o total da biblioteca. Com `sessionId`, quais têm a música. */
export function useSetlists({
  sessionId,
  enabled = true,
}: { sessionId?: string; enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.setlistList('', sessionId),
    queryFn: ({ signal }) => listSetlists({ sessionId }, signal),
    enabled,
    placeholderData: keepPreviousData,
  });
}

/** Um repertório com as músicas na ordem do show (o editor). */
export function useSetlist(id: string | null) {
  return useQuery({
    queryKey: queryKeys.setlist(id ?? ''),
    queryFn: ({ signal }) => getSetlist(id ?? '', signal),
    enabled: id !== null,
  });
}

/** Busca da biblioteca no "Adicionar músicas", 20 por vez (no servidor, para 5000 músicas). */
export function usePickerSessions(q: string, enabled: boolean) {
  const query = useDebounced(q.trim(), 250);
  return useInfiniteQuery({
    queryKey: [...queryKeys.sessionLists, 'setlist-picker', query] as const,
    queryFn: ({ pageParam, signal }) =>
      listSessions({ q: query || undefined, limit: PICKER_PAGE_SIZE, offset: pageParam }, signal),
    initialPageParam: 0,
    enabled,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((sum, page) => sum + page.items.length, 0);
      return loaded < last.total ? loaded : undefined;
    },
    placeholderData: keepPreviousData,
  });
}

/** Repertórios mudaram: a lista, os detalhes e as páginas da Biblioteca filtradas por eles. */
export function invalidateSetlists(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: queryKeys.setlists });
  void queryClient.invalidateQueries({ queryKey: queryKeys.sessionLists });
}

/** Salva o editor: cria (`id` nulo) ou troca nome e músicas de uma vez. */
export function useSaveSetlist() {
  const queryClient = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: ({ id, body }: { id: string | null; body: SetlistSave }): Promise<Setlist> =>
      id === null ? createSetlist(body) : saveSetlist(id, body),
    onSuccess: () => {
      invalidateSetlists(queryClient);
    },
    onError,
  });
}

export function useDeleteSetlist() {
  const queryClient = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: (id: string) => deleteSetlist(id),
    onSuccess: (_, id) => {
      queryClient.removeQueries({ queryKey: queryKeys.setlist(id), exact: true });
      invalidateSetlists(queryClient);
    },
    onError,
  });
}

/** Marca ou desmarca a música num repertório (o "Adicionar a repertório"). */
export function useToggleSetlist() {
  const queryClient = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: ({
      setlistId,
      sessionId,
      inSetlist,
    }: {
      setlistId: string;
      sessionId: string;
      inSetlist: boolean;
    }) => setSessionInSetlist(setlistId, sessionId, inSetlist),
    onSuccess: () => {
      invalidateSetlists(queryClient);
    },
    onError,
  });
}
