/**
 * O que cada porta de entrada mede (ADR 0039, "Batida e portas de entrada"). Cada porta declara a
 * própria `mede`, e o comparativo dos Ajustes lê esta declaração em vez de ter texto fixo.
 *
 * Enquanto as portas não existem (MIDI na #294, microfone na #298), a declaração fica aqui, numa
 * constante única; a porta de verdade passa a exportar a dela com o mesmo tipo.
 */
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
  midi: { tempo: 'medido', acento: 'medido', ondeBateu: true, mao: false },
  microfone: { tempo: 'medido', acento: 'estimado', ondeBateu: false, mao: false },
};
