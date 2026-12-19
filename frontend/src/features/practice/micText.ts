import type { EstadoMic } from '../../practice/ports/mic';
import { strings } from '../../strings';

const m = strings.practice.mic;

/**
 * A linha curta da entrada microfone na tela de praticar quando ele não está pronto para medir
 * (sem permissão, sem microfone ou sem calibrar).
 */
export function micShortStatus(estado: EstadoMic, calibrated: boolean): string | null {
  switch (estado.tipo) {
    case 'pronto':
      return calibrated ? null : m.short.uncalibrated;
    case 'sem-suporte':
      return m.short.noSupport;
    case 'fechado':
    case 'pedindo':
      return m.short.asking;
    case 'negado':
      return m.short.denied;
    case 'sem-microfone':
      return m.short.noMic;
    case 'erro':
      return m.short.error;
  }
}

/** O estado do microfone por extenso, nos Ajustes. */
export function micStatusText(estado: EstadoMic): string {
  switch (estado.tipo) {
    case 'pronto':
      return m.status.ready;
    case 'sem-suporte':
      return m.status.noSupport;
    case 'fechado':
    case 'pedindo':
      return m.status.asking;
    case 'negado':
      return m.status.denied;
    case 'sem-microfone':
      return m.status.noMic;
    case 'erro':
      return m.status.error;
  }
}

/** O microfone não está pronto por um motivo que pede ação (não só esperando). */
export function micNeedsAction(estado: EstadoMic, calibrated: boolean): boolean {
  return estado.tipo === 'pronto'
    ? !calibrated
    : estado.tipo !== 'fechado' && estado.tipo !== 'pedindo';
}
