/**
 * O que cada porta de entrada mede (ADR 0039, "Batida e portas de entrada"). Cada porta declara a
 * própria `mede`, e o comparativo dos Ajustes lê esta declaração em vez de ter texto fixo.
 *
 * A porta MIDI (#294) exporta a dela (`MEDE_MIDI`); a do microfone fica aqui até a porta existir
 * (#298).
 */
import { MEDE_MIDI } from './midi';

export type PortaId = 'midi' | 'microfone';

export interface Mede {
  tempo: 'medido';
  /** MIDI: pela força (velocity). Microfone: estimado pelo volume. */
  acento: 'medido' | 'estimado';
  /** Peça e zona (caixa, aro, tons): só o MIDI sabe. */
  ondeBateu: boolean;
  /** Nenhuma das duas sabe qual mão bateu. */
  mao: false;
}

/** A ordem em que as portas aparecem nos Ajustes. */
export const PORTAS: readonly PortaId[] = ['midi', 'microfone'];

export const MEDE: Record<PortaId, Mede> = {
  midi: MEDE_MIDI,
  microfone: { tempo: 'medido', acento: 'estimado', ondeBateu: false, mao: false },
};
