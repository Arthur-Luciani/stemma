import type { Job, Session, Stem } from '../../api/types';
import { STEMS } from '../../audio/stems';
import { formatDuration, formatEta } from '../../lib/format';
import { strings } from '../../strings';
import { startEstimates, sortProcessingJobs } from '../processing/hooks';

/**
 * A tela de acompanhamento (ADR 0026, PR 3 da #129): do job e da sessão ao estado da tela. Puro;
 * a animação é da cena (`trackScene.ts`).
 */
export type TrackPhase =
  | 'queued'
  | 'connecting'
  | 'downloading'
  | 'cover'
  | 'separating'
  | 'ready'
  | 'failed'
  | 'cancelled';

/** Fases do download: os três momentos dos artboards ("conectando", "baixando", "capa"). */
export const DOWNLOAD_PHASES: readonly TrackPhase[] = ['connecting', 'downloading', 'cover'];

/**
 * A fatia do progresso que é a separação (`SEPARATION_SHARE` em `backend/app/pipeline/handlers.py`):
 * depois dela, o pipeline grava os stems um a um. A posição na música é `progress / 90`.
 */
export const SEPARATION_SHARE = 90;

export interface TrackState {
  phase: TrackPhase;
  /** Progresso da etapa (0–100): o atual, ou onde parou na falha e na cancelada. */
  progress: number;
  /** Stems já gravados (0–4, na ordem de `STEMS`). */
  stemsDone: number;
  /** Onde parou (falha e cancelada). */
  failAt: 'downloading' | 'separating' | null;
  /** Posição na fila (1 = a próxima). */
  position: number | null;
  /** Segundos até começar (fila) ou até terminar (rodando). */
  eta: number | null;
  /** O job de processamento ativo da música. */
  job: Job | undefined;
  /** Na fila: o que está separando agora. */
  ahead: Job | undefined;
  /** Rodando: o que vem depois desta. */
  next: Job | undefined;
}

const isProcess = (sessionId: string) => (job: Job) =>
  job.kind === 'process' && job.session_id === sessionId;

/** O último job de processamento encerrado (falhou ou cancelado) da música. */
export function endedJob(jobs: readonly Job[], sessionId: string): Job | undefined {
  return jobs
    .filter(isProcess(sessionId))
    .filter((job) => job.state === 'failed' || job.state === 'cancelled')
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
}

export function trackState(
  session: Pick<Session, 'id' | 'state' | 'progress' | 'error_code'>,
  jobs: readonly Job[],
): TrackState {
  const sorted = sortProcessingJobs(jobs);
  const job = jobs.find(
    (j) => isProcess(session.id)(j) && (j.state === 'running' || j.state === 'queued'),
  );
  const base: TrackState = {
    phase: 'queued',
    progress: job?.progress ?? session.progress,
    stemsDone: job?.stems_done ?? 0,
    failAt: null,
    position: job?.position ?? null,
    eta: job?.eta_s ?? null,
    job,
    ahead: undefined,
    next: undefined,
  };

  if (session.state === 'ready') return { ...base, phase: 'ready', progress: 100, stemsDone: 4 };
  if (session.state === 'failed') {
    const ended = endedJob(jobs, session.id);
    return {
      ...base,
      phase: session.error_code === 'cancelled' ? 'cancelled' : 'failed',
      // Sem o job encerrado (a lista ainda carregando, ou o card já dispensado), não se sabe onde
      // parou: texto neutro, nada de "o download parou" numa falha da separação.
      failAt: ended ? (ended.stage === 'separating' ? 'separating' : 'downloading') : null,
      progress: ended?.progress ?? session.progress,
      stemsDone: ended?.stems_done ?? 0,
      eta: null,
    };
  }
  // O estado do job manda (a sessão chega pelo mesmo evento, mas a fila pode estar à frente).
  const stage = job?.state === 'queued' ? 'queued' : (job?.stage ?? session.state);
  if (stage === 'queued' || stage === 'draft') {
    const running = sorted.find((j) => j.state === 'running');
    return {
      ...base,
      phase: 'queued',
      progress: 0,
      eta: job ? (startEstimates(sorted).get(job.id) ?? null) : null,
      ahead: running && running.session_id !== session.id ? running : undefined,
    };
  }
  const next =
    job?.state === 'running' ? sorted.find((j) => j.state === 'queued' && j !== job) : undefined;
  if (stage === 'downloading') {
    const phase =
      base.progress <= 0 ? 'connecting' : base.progress >= 100 ? 'cover' : 'downloading';
    return { ...base, phase, next };
  }
  return { ...base, phase: 'separating', next };
}

/** A posição (0–1) na música do trecho que está sendo separado. */
export function songPosition(progress: number): number {
  return Math.min(1, Math.max(0, progress / SEPARATION_SHARE));
}

/** Os stems já gravados, na ordem do pipeline. */
export function doneStems(stemsDone: number): Stem[] {
  return STEMS.slice(0, Math.max(0, Math.min(STEMS.length, stemsDone)));
}

export interface TrackTexts {
  /** "2ª na fila", "Baixando", "Separando", "Pronta", "Falhou", "Cancelada". */
  stage: string;
  /** A linha de baixo do estado. */
  detail: string;
  /** O meio da legenda da fita ("chegando", "agora em 2:01", "3 de 4 stems"…). */
  tape: string;
  /** Tom da palavra da etapa: só a falha é vermelha. */
  bad: boolean;
}

export function trackTexts(state: TrackState, duration: number | null): TrackTexts {
  const t = strings.session.track;
  const at = (fraction: number) =>
    duration && duration > 0 ? formatDuration(fraction * duration) : null;
  const eta = formatEta(state.eta);
  switch (state.phase) {
    case 'queued':
      return {
        stage: state.position ? t.queued(state.position) : t.queuedUnknown,
        detail:
          state.position === 1 ? (eta ? t.nextStarts(eta) : t.next) : eta ? t.startsInCap(eta) : '',
        tape: '',
        bad: false,
      };
    case 'connecting':
      return { stage: t.downloading, detail: t.connecting, tape: t.tapeWaiting, bad: false };
    case 'downloading':
      return { stage: t.downloading, detail: t.arriving, tape: t.tapeArriving, bad: false };
    case 'cover':
      return { stage: t.downloading, detail: t.findingCover, tape: t.tapeArriving, bad: false };
    case 'separating': {
      if (state.stemsDone > 0) {
        const names = doneStems(state.stemsDone).map((stem) => strings.stems[stem]);
        const recording = STEMS[state.stemsDone];
        return {
          stage: t.separating,
          detail: recording
            ? t.recording(names.join(', '), strings.stems[recording].toLowerCase())
            : names.join(', '),
          tape: t.stemsDone(state.stemsDone),
          bad: false,
        };
      }
      const now = at(songPosition(state.progress));
      return {
        stage: t.separating,
        detail: eta ? t.remainingCap(eta) : '',
        tape: now ? t.tapeNow(now) : '',
        bad: false,
      };
    }
    case 'ready':
      return { stage: t.ready, detail: t.readyDetail, tape: t.tapeReady, bad: false };
    case 'cancelled':
      return { stage: t.cancelled, detail: t.cancelledDetail, tape: '', bad: false };
    case 'failed': {
      if (state.failAt === null)
        return { stage: t.failed, detail: t.stoppedUnknown, tape: '', bad: true };
      if (state.failAt === 'downloading')
        return {
          stage: t.failed,
          detail: t.downloadStopped(Math.round(state.progress)),
          tape: t.tapeStopped,
          bad: true,
        };
      const where = at(songPosition(state.progress));
      return {
        stage: t.failed,
        detail: where ? t.separationStopped(where) : t.separationStoppedUnknown,
        tape: t.tapeStopped,
        bad: true,
      };
    }
  }
}

/** A tela ainda mostra trabalho em andamento (Cancelar, o hint "Pode sair…"). */
export const isWorking = (phase: TrackPhase) =>
  phase === 'queued' || phase === 'separating' || DOWNLOAD_PHASES.includes(phase);
