import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { isApiError } from '../../api/client';
import {
  deleteSession,
  getSession,
  patchSession,
  processSession,
  replaceSessionSource,
  reprocessSession,
} from '../../api/endpoints';
import type { Job, Session, SessionPatch, SessionSourceReplace } from '../../api/types';
import { queryKeys } from '../../app/queryKeys';
import { useErrorToast } from '../../app/useErrorToast';

export function useSession(id: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.session(id),
    queryFn: ({ signal }) => getSession(id, signal),
    enabled,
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

/** Depois de criar/enfileirar um job: a sessão e a fila mudaram. */
export function applyNewJob(queryClient: ReturnType<typeof useQueryClient>, job: Job): void {
  queryClient.setQueryData(queryKeys.session(job.session_id), job.session);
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
    mutationFn: (session: Session) => deleteSession(session.id),
    onSuccess: (_, session) => {
      queryClient.removeQueries({ queryKey: queryKeys.session(session.id), exact: true });
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessionLists });
      void queryClient.invalidateQueries({ queryKey: queryKeys.jobs });
    },
    onError,
  });
}
