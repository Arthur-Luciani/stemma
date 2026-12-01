import type { Job, Session, SessionState } from '../api/types';
import { strings } from '../strings';

/** Estados com job ativo (o chip "Em andamento" da biblioteca soma os três). */
export const ACTIVE_STATES = [
  'queued',
  'downloading',
  'separating',
] as const satisfies readonly SessionState[];

export function isActiveState(state: SessionState): boolean {
  return (ACTIVE_STATES as readonly SessionState[]).includes(state);
}

export function statusLabel(state: SessionState, progress = 0, position?: number | null): string {
  if (state === 'queued' && position) return strings.chip.queuedAt(position);
  if (state === 'downloading' || state === 'separating')
    return strings.chip.progress(strings.states[state], progress);
  return strings.states[state];
}

/** `Artista — Título`, como no dock e no sheet de processamento. */
export function displayName(session: { artist: string; title: string }): string {
  return session.artist ? `${session.artist} — ${session.title}` : session.title;
}

/** A tela da música (#92): processando, falhou, rascunho ou o mixer, na mesma URL. */
export const sessionPath = (id: string) => `/sessions/${id}`;

/** Parâmetro do Adicionar que troca o vídeo de uma música que falhou (#82). */
export const REPLACE_PARAM = 'troca';

/** "Escolher outro vídeo" (#82): o Adicionar já buscando artista e título, em modo troca. */
export function replacePath(session: Pick<Session, 'id' | 'artist' | 'title'>): string {
  const q = [session.artist, session.title].filter(Boolean).join(' ');
  return `/add?${new URLSearchParams({ q, [REPLACE_PARAM]: session.id }).toString()}`;
}

/** Posição na fila por sessão, a partir dos jobs de processamento ativos. */
export function queuePositions(jobs: readonly Job[] | undefined): Map<string, number> {
  const map = new Map<string, number>();
  for (const job of jobs ?? []) {
    if (job.kind === 'process' && job.state === 'queued' && job.position !== null)
      map.set(job.session_id, job.position);
  }
  return map;
}

/**
 * Como a capa em LED aparece para o estado da sessão (ADR 0021): em cor quando pronta; em
 * cinza no resto. Só a separação acende LEDs, na proporção do progresso dela.
 */
export function coverProps(session: Pick<Session, 'state' | 'progress'>): {
  mode: 'color' | 'gray';
  lit: number | null;
} {
  if (session.state === 'ready') return { mode: 'color', lit: null };
  if (session.state === 'separating') return { mode: 'gray', lit: session.progress / 100 };
  return { mode: 'gray', lit: null };
}
