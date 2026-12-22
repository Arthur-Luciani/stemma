import type { SoundSchedule, Hit, SoundKind } from '../types';
import type { Measures, PortId } from './measures';

/**
 * O que a calibração mede (ADR 0039): quanto as batidas chegam depois do clique que se ouve, e
 * quanto isso varia. A porta desconta `ms` de cada batida.
 */
export interface Latency {
  /** Atraso típico (mediana), em ms. */
  ms: number;
  /** Desvio padrão dos atrasos, em ms: quanto o atraso varia de uma batida para outra. */
  spread: number;
  /** Batidas que casaram com um clique (ausente na medida guardada de antes). */
  hits?: number;
  /** Cliques da calibração. */
  clicks?: number;
  /**
   * O atraso de saída que o navegador declarava na calibração (`outputLatency`, ms): muda quando
   * o som troca de saída (alto-falante ↔ Bluetooth), e aí a medida não vale mais.
   */
  outputMs?: number;
}

/** As partes de uma calibração: contagem e medida (MIDI), silêncio e bater junto (microfone). */
export type CalibrationPhase = 'count' | 'measure' | 'listen' | 'tap';

export interface CalibrationStep {
  /** Em tempos desde o primeiro clique (pode ser fracionário: o som no contratempo). */
  beat: number;
  kind: SoundKind;
  phase: CalibrationPhase;
  /** Entra na agenda que a porta recebe para medir. */
  measure: boolean;
}

/** O que a calibração toca: cada porta pode ter o seu (a MIDI usa o padrão). */
export interface CalibrationPlan {
  bpm: number;
  /** s entre o toque em Calibrar e o primeiro som (a porta pode precisar se preparar). */
  leadS: number;
  /** s depois do último som até medir (o último som ou batida ainda chegando). */
  tailS: number;
  steps: readonly CalibrationStep[];
}

/**
 * Uma porta de entrada (ADR 0039, "Batida e portas de entrada"): cada uma declara o que mede,
 * converte o instante das batidas para o relógio do `AudioContext` da tentativa e desconta a
 * latência medida na calibração.
 */
export interface InputPort {
  readonly id: PortId;
  readonly measures: Measures;
  /** A latência descontada das batidas (`null` enquanto não foi medida). */
  latency: Latency | null;
  /**
   * Mede a latência com as batidas que chegaram desde o `start`, comparadas com os cliques da
   * agenda. Guarda a medida na porta e devolve; rejeita com `CalibrationError` se poucas batidas
   * casaram com os cliques.
   */
  calibrate(soundSchedule: SoundSchedule): Promise<Latency>;
  /** Começa a mandar batidas no relógio do contexto. */
  start(clock: AudioContext, soundSchedule: SoundSchedule): Promise<void>;
  stop(): void;
  /** Escuta as batidas; devolve a função que para de escutar. */
  onHit(cb: (b: Hit) => void): () => void;
  /** O que tocar na calibração; sem isto, a contagem e os cliques do padrão. */
  calibrationPlan?(): CalibrationPlan;
  /**
   * Espera as batidas que ainda estão a caminho até `endMs` (relógio do contexto): o microfone
   * ouve o som com atraso e precisa de um pouco depois do fim para afirmar as últimas.
   */
  drain?(endMs: number): Promise<void>;
}
