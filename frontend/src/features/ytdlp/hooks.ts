import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { getYtDlp, startYtDlpUpdate } from '../../api/endpoints';
import type { YtDlpStatus } from '../../api/types';
import { queryKeys } from '../../app/queryKeys';
import { useErrorToast } from '../../app/useErrorToast';
import { ytdlpView } from './status';
import { UPDATE_CHECK_MS, UPDATE_POLL_MS, UPDATE_STALE_MS } from '../update/hooks';

/**
 * Status do yt-dlp (ADR 0016), com o mesmo ritmo do status do Stemma (o backend tem cache).
 * Atualizando, acompanha a cada 5 s: o servidor sai do ar por uns 30 s e os erros não apagam
 * o último dado, que segue "running".
 */
export function useYtDlp() {
  return useQuery({
    queryKey: queryKeys.ytdlp,
    queryFn: ({ signal }) => getYtDlp(signal),
    staleTime: UPDATE_STALE_MS,
    refetchInterval: (query) =>
      query.state.data?.last_run?.state === 'running' ? UPDATE_POLL_MS : UPDATE_CHECK_MS,
    refetchIntervalInBackground: false,
    retry: false,
  });
}

export function useStartYtDlpUpdate() {
  const client = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: startYtDlpUpdate,
    onSuccess: (run) => {
      client.setQueryData<YtDlpStatus>(queryKeys.ytdlp, (old) =>
        old ? { ...old, last_run: run } : old,
      );
    },
    onError: (error) => {
      onError(error);
      void client.invalidateQueries({ queryKey: queryKeys.ytdlp });
    },
  });
}

/**
 * Aviso de yt-dlp atrasado (ADR 0016): só quando a atualização diária não instalou uma
 * versão que saiu há dias (`stale`), e enquanto ela roda. No PC é um chip na topbar; no
 * celular, um ponto no ⓘ da Biblioteca e o aviso dentro do Sobre (#83).
 */
export function useYtDlpNotice() {
  const { data } = useYtDlp();
  const start = useStartYtDlpUpdate();
  const view = data ? ytdlpView(data) : null;
  const running = view?.kind === 'running';
  const show =
    data !== undefined &&
    data.can_update &&
    (running || (data.stale && view?.kind === 'available'));
  return {
    show,
    running,
    canStart: !running && data !== undefined && data.active_jobs === 0 && !start.isPending,
    start: () => {
      start.mutate();
    },
  };
}
