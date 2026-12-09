import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  backupCloud,
  bringAllCloud,
  connectCloud,
  disconnectCloud,
  dismissCloudRestoreError,
  getCloud,
  getCloudRestore,
  setCloudBudget,
  startCloudRestore,
  syncCloud,
} from '../../api/endpoints';
import type { CloudRestore, CloudStatus } from '../../api/types';
import { queryKeys } from '../../app/queryKeys';
import { useErrorToast } from '../../app/useErrorToast';

/** Enquanto espera a autorização ou o backup, confere também sem o `/ws` (rede do celular). */
export const CLOUD_POLL_MS = 5_000;

/** Estado da nuvem (ADR 0030). Ao vivo pelo `cloud.updated`. */
export function useCloud() {
  return useQuery({
    queryKey: queryKeys.cloud,
    queryFn: ({ signal }) => getCloud(signal),
    refetchInterval: (query) => {
      const data = query.state.data;
      return data && (data.state === 'connecting' || data.backup_active) ? CLOUD_POLL_MS : false;
    },
    refetchIntervalInBackground: false,
  });
}

function useCloudMutation(mutationFn: () => Promise<CloudStatus>) {
  const client = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn,
    onSuccess: (status) => {
      client.setQueryData(queryKeys.cloud, status);
    },
    onError: (error) => {
      onError(error);
      void client.invalidateQueries({ queryKey: queryKeys.cloud });
    },
  });
}

export function useConnectCloud() {
  return useCloudMutation(connectCloud);
}

export function useDisconnectCloud() {
  return useCloudMutation(disconnectCloud);
}

export function useCloudBackup() {
  return useCloudMutation(backupCloud);
}

export function useCloudSync() {
  return useCloudMutation(syncCloud);
}

/** "Trazer tudo para o PC": baixa o que só está na nuvem (e o servidor suspende o limite). */
export function useBringAllCloud() {
  const client = useQueryClient();
  const mutation = useCloudMutation(bringAllCloud);
  return {
    ...mutation,
    mutate: (options?: Parameters<typeof mutation.mutate>[1]) => {
      mutation.mutate(undefined, {
        ...options,
        onSuccess: (...args) => {
          void client.invalidateQueries({ queryKey: queryKeys.sessionLists });
          void client.invalidateQueries({ queryKey: queryKeys.diskUsage });
          options?.onSuccess?.(...args);
        },
      });
    },
  };
}

/** Novo limite do disco local, em bytes. */
export function useSetCloudBudget() {
  const client = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: (bytes: number) => setCloudBudget(bytes),
    onSuccess: (status) => {
      client.setQueryData(queryKeys.cloud, status);
      void client.invalidateQueries({ queryKey: queryKeys.diskUsage });
    },
    onError,
  });
}

/** Confere o andamento do restauro a cada tanto enquanto ele roda (o `cloud.updated` também avisa). */
export const RESTORE_POLL_MS = 1_500;

/**
 * Restaurar a biblioteca da nuvem (#176): a oferta e o andamento. `active` mantém a conferência
 * em dia (baixando, reiniciando, trazendo capas) e, se o servidor sair do ar, continua tentando:
 * sem `retry`, a primeira falha já chega à tela como "reiniciando".
 */
export function useCloudRestore(options: { enabled?: boolean; active?: boolean } = {}) {
  const { enabled = true, active = false } = options;
  return useQuery({
    queryKey: queryKeys.cloudRestore,
    queryFn: ({ signal }) => getCloudRestore(signal),
    enabled,
    retry: false,
    refetchInterval: (query) => {
      const state = query.state.data?.state;
      return active || state === 'downloading' || state === 'finishing' ? RESTORE_POLL_MS : false;
    },
    refetchIntervalInBackground: false,
  });
}

/** `POST /api/cloud/restore`: começa a baixar (o serviço reinicia sozinho no meio). */
export function useStartCloudRestore() {
  const client = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: startCloudRestore,
    onSuccess: (restore: CloudRestore) => {
      client.setQueryData(queryKeys.cloudRestore, restore);
    },
    onError: (error) => {
      onError(error);
      void client.invalidateQueries({ queryKey: queryKeys.cloudRestore });
    },
  });
}

export function useDismissRestoreError() {
  const client = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: dismissCloudRestoreError,
    onSuccess: (restore: CloudRestore) => {
      client.setQueryData(queryKeys.cloudRestore, restore);
    },
    onError,
  });
}
