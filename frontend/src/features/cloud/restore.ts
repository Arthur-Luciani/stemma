import type { CloudRestore } from '../../api/types';

/**
 * Até onde o andamento da restauração chegou **nesta tela** (#176): o servidor reinicia no meio,
 * e é isso que separa "não há o que restaurar" de "terminou" quando ele volta já sem a oferta.
 */
export type RestoreSeen = 'none' | 'running' | 'done';

/** O que a tela de restauração mostra. */
export type RestorePhase =
  | 'loading'
  | 'offer'
  | 'needs_update'
  | 'downloading'
  | 'restarting'
  | 'finishing'
  | 'done'
  | 'failed'
  | 'nothing';

interface PhaseInput {
  restore: CloudRestore | undefined;
  /** A última conferência falhou: sem rede ou o serviço reiniciando. */
  offline: boolean;
  seen: RestoreSeen;
}

/**
 * A fase da tela. Sem resposta do servidor depois de a restauração começar é "reiniciando";
 * sem oferta (a biblioteca já tem músicas) depois de ter começado é "terminou".
 */
export function restorePhase({ restore, offline, seen }: PhaseInput): RestorePhase {
  if (offline) return seen === 'none' ? 'loading' : 'restarting';
  if (!restore) return 'loading';
  switch (restore.state) {
    case 'downloading':
      return 'downloading';
    case 'finishing':
      return 'finishing';
    case 'failed':
      return 'failed';
    case 'offer':
      return 'offer';
    case 'needs_update':
      return 'needs_update';
    case 'none':
      return seen === 'none' ? 'nothing' : 'done';
  }
}

/** A conferência continua em dia enquanto a restauração está em andamento. */
export function isRestoreRunning(phase: RestorePhase): boolean {
  return phase === 'downloading' || phase === 'restarting' || phase === 'finishing';
}

/** `files_done` de `files_total` em 0–100 (sem arquivo nenhum, ainda não há o que mostrar). */
export function finishingPct(restore: CloudRestore | undefined): number {
  if (!restore || restore.files_total <= 0) return 0;
  return Math.min(100, (100 * restore.files_done) / restore.files_total);
}
