import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  chooseCover,
  getCoverOptions,
  getCoverPanel,
  getGeneratedCover,
  uploadCover,
} from '../../api/endpoints';
import type { CoverChoice, Session } from '../../api/types';
import { queryKeys } from '../../app/queryKeys';

/** Opções do Trocar capa: busca o álbum (uma vez) e baixa as imagens no servidor. */
export function useCoverOptions(id: string, refresh = false) {
  return useQuery({
    queryKey: queryKeys.coverOptions(id, refresh),
    queryFn: ({ signal }) => getCoverOptions(id, refresh, signal),
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
}

/** Prévia da capa gerada com o nº; segura a anterior na tela enquanto a nova chega. */
export function useGeneratedCover(id: string, seed: number, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.generatedCover(id, seed),
    queryFn: ({ signal }) => getGeneratedCover(id, seed, signal),
    enabled,
    staleTime: Infinity,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

/** O painel da capa atual (para a prévia da que já está). */
export function useCurrentPanel(session: Session) {
  return useQuery({
    queryKey: queryKeys.coverPanel(session.id, session.cover),
    queryFn: ({ signal }) => getCoverPanel(session.id, signal),
    enabled: session.cover !== null,
    staleTime: Infinity,
    retry: false,
  });
}

export function useUploadCover(id: string) {
  return useMutation({ mutationFn: (file: File) => uploadCover(id, file) });
}

export function useChooseCover(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (choice: CoverChoice) => chooseCover(id, choice),
    onSuccess: (session: Session) => {
      queryClient.setQueryData(queryKeys.session(session.id), session);
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessionLists });
      void queryClient.invalidateQueries({ queryKey: queryKeys.jobs });
    },
  });
}
