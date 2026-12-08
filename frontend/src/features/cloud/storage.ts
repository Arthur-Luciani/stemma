import type { CloudStatus, SessionStorage } from '../../api/types';
import { useCloud } from './hooks';

/** Ícone de cada estado (#174). Material Symbols Sharp, como o resto do app. */
export const STORAGE_ICONS: Record<SessionStorage, string> = {
  local: 'cloud_done',
  uploading: 'cloud_upload',
  local_only: 'cloud_off',
  cloud_only: 'cloud',
  downloading: 'cloud_download',
};

/** A marca só faz sentido com uma conta: sem ela, toda música estaria "Só no PC". */
export function hasCloudAccount(status: CloudStatus | undefined): boolean {
  if (!status?.available) return false;
  return (
    status.state === 'connected' || status.state === 'paused' || status.state === 'needs_reauth'
  );
}

export function useShowStorage(): boolean {
  const { data } = useCloud();
  return hasCloudAccount(data);
}
