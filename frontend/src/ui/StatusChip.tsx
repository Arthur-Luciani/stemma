import type { SessionState } from '../api/types';
import { statusLabel } from '../lib/session';
import { strings } from '../strings';
import { cx } from './cx';
import styles from './StatusChip.module.css';

interface StatusChipProps {
  state: SessionState;
  /** Progresso da etapa (0–100), para Baixando/Separando. */
  progress?: number;
  /** Posição na fila (a partir de 1), para Na fila. */
  position?: number | null;
  size?: 'md' | 'sm';
  /** Pronta e na barrinha: "Tocando", com a marca laranja (Biblioteca do PC, #114). */
  playing?: boolean;
  className?: string;
}

const tone: Record<SessionState, string | undefined> = {
  draft: styles.neutral,
  queued: styles.neutral,
  downloading: styles.warn,
  separating: styles.warn,
  ready: styles.good,
  failed: styles.bad,
};

/** Forma da marca: cheia (pronta, falhou), vazia (rascunho, na fila), meia (processando). */
const mark: Record<SessionState, 'hollow' | 'half' | null> = {
  draft: 'hollow',
  queued: 'hollow',
  downloading: 'half',
  separating: 'half',
  ready: null,
  failed: null,
};

function markClass(state: SessionState): string | undefined {
  const shape = mark[state];
  return shape ? styles[shape] : undefined;
}

/** Estado da sessão: marca quadrada + texto na cor do estado. */
export function StatusChip({
  state,
  progress,
  position,
  size = 'md',
  playing = false,
  className,
}: StatusChipProps) {
  const isPlaying = playing && state === 'ready';
  return (
    <span
      className={cx(styles.chip, isPlaying ? styles.playing : tone[state], styles[size], className)}
    >
      <span className={cx(styles.dot, markClass(state))} aria-hidden="true" />
      {isPlaying ? strings.chip.playing : statusLabel(state, progress, position)}
    </span>
  );
}
