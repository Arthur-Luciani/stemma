/**
 * O que cada porta de entrada mede (ADR 0039, "Batida e portas de entrada"). Cada porta declara a
 * própria `measures`, e o comparativo dos Ajustes lê esta declaração em vez de ter texto fixo.
 *
 * Cada porta exporta a dela: `MIDI_MEASURES` (#294) e `MIC_MEASURES` (#298).
 */
import { MIC_MEASURES } from './mic';
import { MIDI_MEASURES } from './midi';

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

/** A ordem em que as portas aparecem nos Ajustes. */
export const PORTS: readonly PortId[] = ['midi', 'microphone'];

export const MEASURES: Record<PortId, Measures> = {
  midi: MIDI_MEASURES,
  microphone: MIC_MEASURES,
};
