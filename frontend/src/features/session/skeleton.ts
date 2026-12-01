import { startEstimates, useJobs, useProcessingJobs } from '../processing/hooks';

/**
 * Descartar a música que falhou: o diálogo de excluir na URL, sem empilhar. Excluída, a tela volta
 * para a Biblioteca, e uma entrada empilhada levaria o back para a música que não existe mais.
 */
export const DISCARD_PARAM = 'descartar';

/** Os esqueletos do mixer (celular #92, PC #116): processando, falhou ou pronta carregando. */
export type SkeletonMode = 'active' | 'failed' | 'preparing';

/** O job de processamento ativo da música e o que vem depois dele na fila. */
export function useActiveJob(sessionId: string) {
  const jobs = useProcessingJobs();
  const job = jobs.find(
    (j) => j.session_id === sessionId && (j.state === 'running' || j.state === 'queued'),
  );
  const next =
    job?.state === 'running' ? jobs.find((j) => j.state === 'queued' && j !== job) : undefined;
  const startsIn = job ? (startEstimates(jobs).get(job.id) ?? null) : null;
  return { job, next, startsIn };
}

/**
 * Em que etapa a música falhou ou foi cancelada: a do último job de processamento encerrado dela
 * (o dispensado também). `undefined` enquanto a fila carrega, para não marcar a etapa errada.
 */
export function useFailedStage(sessionId: string): 'downloading' | 'separating' | undefined {
  const { data } = useJobs();
  if (!data) return undefined;
  const ended = data
    .filter(
      (j) =>
        j.kind === 'process' &&
        j.session_id === sessionId &&
        (j.state === 'failed' || j.state === 'cancelled'),
    )
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  return ended?.stage === 'separating' ? 'separating' : 'downloading';
}
