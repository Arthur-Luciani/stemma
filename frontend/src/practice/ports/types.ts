import type { AgendaDeSom, Batida, TipoDeSom } from '../types';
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
  /**
   * O atraso de saída que o navegador declarava na calibração (`outputLatency`, ms): muda quando
   * o som troca de saída (alto-falante ↔ Bluetooth), e aí a medida não vale mais.
   */
  saidaMs?: number;
}

/** As partes de uma calibração: contagem e medida (MIDI), silêncio e bater junto (microfone). */
export type FaseDeCalibracao = 'count' | 'measure' | 'listen' | 'tap';

export interface PassoDeCalibracao {
  /** Em tempos desde o primeiro clique (pode ser fracionário: o som no contratempo). */
  batida: number;
  tipo: TipoDeSom;
  fase: FaseDeCalibracao;
  /** Entra na agenda que a porta recebe para medir. */
  medir: boolean;
}

/** O que a calibração toca: cada porta pode ter o seu (a MIDI usa o padrão). */
export interface PlanoDeCalibracao {
  bpm: number;
  /** s entre o toque em Calibrar e o primeiro som (a porta pode precisar se preparar). */
  folgaS: number;
  /** s depois do último som até medir (o último som ou batida ainda chegando). */
  caudaS: number;
  passos: readonly PassoDeCalibracao[];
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
  /** O que tocar na calibração; sem isto, a contagem e os cliques do padrão. */
  planoDeCalibracao?(): PlanoDeCalibracao;
  /**
   * Espera as batidas que ainda estão a caminho até `fimMs` (relógio do contexto): o microfone
   * ouve o som com atraso e precisa de um pouco depois do fim para afirmar as últimas.
   */
  drenar?(fimMs: number): Promise<void>;
}
