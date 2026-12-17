import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';

import { isApiError } from '../../api/client';
import {
  deleteSession,
  getPeaks,
  getSession,
  getSourcePeaks,
  openSession,
  patchSession,
  processSession,
  replaceSessionSource,
  reprocessSession,
} from '../../api/endpoints';
import type { Job, Session, SessionPatch, SessionSourceReplace } from '../../api/types';
import { queryKeys } from '../../app/queryKeys';
import { deleteSessionKey, dropDeletedSession } from '../../app/sessionCache';
import { useErrorToast } from '../../app/useErrorToast';
import { STEMS } from '../../audio/stems';
import type { StemPeaksMap } from '../../ui/waveGrid';

/** Enquanto a música baixa da nuvem (#175), confere o progresso também sem o `/ws`. */
export const FETCH_POLL_MS = 3_000;

export function useSession(id: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.session(id),
    queryFn: ({ signal }) => getSession(id, signal),
    enabled,
    refetchInterval: (query) =>
      query.state.data?.storage === 'downloading' ? FETCH_POLL_MS : false,
  });
}

/** Sessão aberta numa tela (`/sessions/:id` e `/mix`); `notFound` com 404, ou 422 (id que não é UUID). */
export function useOpenedSession(id: string) {
  const query = useSession(id);
  const session = query.data;
  const notFound =
    isApiError(query.error) && (query.error.status === 404 || query.error.status === 422);

  return { query, session, notFound };
}

/**
 * Depois de criar/enfileirar um job: a sessão e a fila mudaram. O áudio vai ser baixado e separado
 * de novo (reprocessar, outro vídeo), então os peaks em cache (`staleTime: Infinity`) saem: a fita
 * não pode mostrar a forma do áudio antigo.
 */
export function applyNewJob(queryClient: ReturnType<typeof useQueryClient>, job: Job): void {
  queryClient.setQueryData(queryKeys.session(job.session_id), job.session);
  queryClient.removeQueries({ queryKey: queryKeys.sessionPeaks(job.session_id) });
  queryClient.setQueryData<Job[]>(queryKeys.jobs, (jobs) =>
    jobs ? [...jobs.filter((j) => j.id !== job.id), job] : jobs,
  );
  void queryClient.invalidateQueries({ queryKey: queryKeys.jobs });
  void queryClient.invalidateQueries({ queryKey: queryKeys.sessionLists });
}

export function useProcessSession() {
  const queryClient = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: processSession,
    onSuccess: (job) => {
      applyNewJob(queryClient, job);
    },
    onError,
  });
}

/** "Tentar de novo" e "Reprocessar" são a mesma rota. */
export function useReprocessSession() {
  const queryClient = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: reprocessSession,
    onSuccess: (job) => {
      applyNewJob(queryClient, job);
    },
    onError,
  });
}

/**
 * Escolher outro vídeo (#82): mesma música, vídeo novo, na fila. Capa, trechos, mix e exports
 * do vídeo antigo saíram no servidor.
 */
export function useReplaceSource() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, source }: { id: string; source: SessionSourceReplace }) =>
      replaceSessionSource(id, source),
    onSuccess: (job) => {
      applyNewJob(queryClient, job);
      const id = job.session_id;
      for (const key of [queryKeys.mix(id), queryKeys.sections(id), queryKeys.exports(id)])
        queryClient.removeQueries({ queryKey: key, exact: true });
      void queryClient.invalidateQueries({ queryKey: ['artists'] });
    },
  });
}

export function usePatchSession() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: SessionPatch }) => patchSession(id, patch),
    onSuccess: (session: Session) => {
      queryClient.setQueryData(queryKeys.session(session.id), session);
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessionLists });
      void queryClient.invalidateQueries({ queryKey: ['artists'] });
    },
  });
}

export function useDeleteSession() {
  const queryClient = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationKey: deleteSessionKey,
    mutationFn: (session: Session) => deleteSession(session.id),
    onSuccess: (_, session) => {
      dropDeletedSession(queryClient, session.id);
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessionLists });
      void queryClient.invalidateQueries({ queryKey: queryKeys.jobs });
    },
    onError,
  });
}

/** De quanto em quanto tempo pedir de novo os peaks de origem que ainda não existem. */
const SOURCE_PEAKS_RETRY_MS = 2000;

/**
 * Peaks do áudio baixado (ADR 0026): a forma da fita na espera. Só existem do download até o fim
 * do processamento; ficam no cache depois (a fita da falha mostra onde parou). `null` = 404.
 */
export function useSourcePeaks(sessionId: string, enabled: boolean): readonly number[] | null {
  const { data } = useQuery({
    queryKey: queryKeys.sourcePeaks(sessionId),
    queryFn: ({ signal }) => getSourcePeaks(sessionId, signal),
    enabled,
    retry: false,
    // Chega uma vez: pedido de novo só se ainda não veio. O "procurando a capa" (progresso 100)
    // pode chegar antes do arquivo ser gravado, então o 404 é tentado de novo enquanto habilitado.
    staleTime: (query) => (query.state.data ? Infinity : 0),
    refetchInterval: (query) => (query.state.data ? false : SOURCE_PEAKS_RETRY_MS),
  });
  return data?.peaks ?? null;
}

/**
 * Peaks dos stems já gravados (`stems_done`, na ordem de `STEMS`): cada um pinta a sua parte da
 * fita. As referências são as do TanStack, estáveis entre renders.
 */
export function useDoneStemPeaks(sessionId: string, stemsDone: number): StemPeaksMap | null {
  const stems = STEMS.slice(0, Math.max(0, Math.min(STEMS.length, stemsDone)));
  const results = useQueries({
    queries: STEMS.map((stem, i) => ({
      queryKey: queryKeys.peaks(sessionId, stem),
      queryFn: ({ signal }: { signal: AbortSignal }) => getPeaks(sessionId, stem, signal),
      enabled: i < stems.length,
      staleTime: Infinity,
      retry: false,
    })),
  });
  const [vocals, drums, bass, other] = results.map((result, i) =>
    i < stems.length ? result.data?.peaks : undefined,
  );
  return useMemo(() => {
    const out: StemPeaksMap = {};
    if (vocals) out.vocals = vocals;
    if (drums) out.drums = drums;
    if (bass) out.bass = bass;
    if (other) out.other = other;
    return Object.keys(out).length > 0 ? out : null;
  }, [vocals, drums, bass, other]);
}

/**
 * Abrir a música pronta no mixer (#175): renova o "último uso" e, se ela só está na nuvem, o
 * servidor enfileira o download. Roda uma vez por música aberta; a resposta é a sessão já com
 * `storage`/`fetch_progress`. `error` traz o 409 (`cloud_not_connected`) para a tela mostrar.
 */
export function useOpenSessionOnReady(id: string, ready: boolean) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: openSession,
    onSuccess: (session) => {
      queryClient.setQueryData(queryKeys.session(session.id), session);
    },
  });
  const { mutate } = mutation;
  useEffect(() => {
    if (ready) mutate(id);
  }, [id, ready, mutate]);
  return mutation;
}
