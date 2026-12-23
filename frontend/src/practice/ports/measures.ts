/**
 * O que cada porta de entrada mede (ADR 0039, "Batida e portas de entrada"). Cada porta declara a
 * própria `measures`, e o comparativo dos Ajustes lê esta declaração em vez de ter texto fixo.
 *
 * A do MIDI está aqui (#294); a do microfone, com a porta dele (#298).
 */
import { MIC_MEASURES } from './mic';

export type PortId = 'midi' | 'microphone';

export interface Measures {
  time: 'measured';
  /** MIDI: pela força (velocity). Microfone: estimado pelo volume. */
  accent: 'measured' | 'estimated';
  /** Peça e zona (caixa, aro, tons): só o MIDI sabe. */
  whereHit: boolean;
  /** Nenhuma das duas sabe qual mão bateu. */
  hand: false;
}

/** O que o MIDI mede: qualquer bateria manda a hora, a força e a peça de cada toque. */
const MIDI_MEASURES: Measures = {
  time: 'measured',
  accent: 'measured',
  whereHit: true,
  hand: false,
};

/** A ordem em que as portas aparecem nos Ajustes. */
export const PORTS: readonly PortId[] = ['midi', 'microphone'];

export const MEASURES: Record<PortId, Measures> = {
  midi: MIDI_MEASURES,
  microphone: MIC_MEASURES,
};
