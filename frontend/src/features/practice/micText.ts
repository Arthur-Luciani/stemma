import type { MicState } from '../../practice/ports/mic';
import { strings } from '../../strings';

const m = strings.practice.mic;

/**
 * A linha curta da entrada microfone na tela de praticar quando ele não está pronto para medir
 * (sem permissão, sem microfone ou sem calibrar).
 */
export function micShortStatus(portState: MicState, calibrated: boolean): string | null {
  switch (portState.kind) {
    case 'ready':
      return calibrated ? null : m.short.uncalibrated;
    case 'unsupported':
      return m.short.noSupport;
    case 'closed':
    case 'requesting':
      return m.short.asking;
    case 'denied':
      return m.short.denied;
    case 'no-microphone':
      return m.short.noMic;
    case 'error':
      return m.short.error;
  }
}

/** O estado do microfone por extenso, nos Ajustes. */
export function micStatusText(portState: MicState): string {
  switch (portState.kind) {
    case 'ready':
      return m.status.ready;
    case 'unsupported':
      return m.status.noSupport;
    case 'closed':
    case 'requesting':
      return m.status.asking;
    case 'denied':
      return m.status.denied;
    case 'no-microphone':
      return m.status.noMic;
    case 'error':
      return m.status.error;
  }
}

/** O microfone não está pronto por um motivo que pede ação (não só esperando). */
export function micNeedsAction(portState: MicState, calibrated: boolean): boolean {
  return portState.kind === 'ready'
    ? !calibrated
    : portState.kind !== 'closed' && portState.kind !== 'requesting';
}
