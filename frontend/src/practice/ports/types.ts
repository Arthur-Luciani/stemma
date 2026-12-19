import type { AgendaDeSom, Batida } from '../types';
import type { Mede, PortaId } from './mede';

/**
 * O que a calibração mede (ADR 0039): quanto as batidas chegam depois do clique que se ouve, e
 * quanto isso varia. A porta desconta `ms` de cada batida.
 */
export interface Latencia {
  /** Atraso típico (mediana), em ms. */
  ms: number;
  /** Desvio padrão dos atrasos, em ms: quanto o atraso varia de uma batida para outra. */
  variacao: number;
  /** Batidas que casaram com um clique (ausente na medida guardada de antes). */
  batidas?: number;
  /** Cliques da calibração. */
  cliques?: number;
}

/**
 * Uma porta de entrada (ADR 0039, "Batida e portas de entrada"): cada uma declara o que mede,
 * converte o instante das batidas para o relógio do `AudioContext` da tentativa e desconta a
 * latência medida na calibração.
 */
export interface PortaDeEntrada {
  readonly id: PortaId;
  readonly mede: Mede;
  /** A latência descontada das batidas (`null` enquanto não foi medida). */
  latencia: Latencia | null;
  /**
   * Mede a latência com as batidas que chegaram desde o `iniciar`, comparadas com os cliques da
   * agenda. Guarda a medida na porta e devolve; rejeita com `ErroCalibracao` se poucas batidas
   * casaram com os cliques.
   */
  calibrar(agenda: AgendaDeSom): Promise<Latencia>;
  /** Começa a mandar batidas no relógio do contexto. */
  iniciar(relogio: AudioContext, agenda: AgendaDeSom): Promise<void>;
  parar(): void;
  /** Escuta as batidas; devolve a função que para de escutar. */
  aoBater(cb: (b: Batida) => void): () => void;
}
