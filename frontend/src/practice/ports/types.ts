import type { PlayedSounds, SoundKind } from '../types';
import type { Measures, PortId } from './measures';

/**
 * O que a calibração mede (ADR 0039): quanto as batidas chegam depois do clique que se ouve, e
 * quanto isso varia.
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
}

/** As partes de uma calibração: contagem e medida (MIDI), silêncio e bater junto (microfone). */
export type CalibrationPhase = 'count' | 'measure' | 'listen' | 'tap';

export interface CalibrationStep {
  /** Em tempos desde o primeiro clique (pode ser fracionário: o som no contratempo). */
  beat: number;
  kind: SoundKind;
  phase: CalibrationPhase;
  /** Entra na lista que a porta recebe para medir. */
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
 * Uma entrada na calibração de hoje, com a conta no celular. As batidas da tentativa vão por outro
 * caminho, cruas (#333); com a rodada do PC (#334), isto sai.
 */
export interface InputPort {
  readonly id: PortId;
  readonly measures: Measures;
  /**
   * Mede a latência com as batidas que chegaram desde o `start`, comparadas com os cliques tocados.
   * Rejeita com `CalibrationError` se poucas batidas casaram com eles.
   */
  calibrate(played: PlayedSounds): Promise<Latency>;
  /** Começa a ouvir. */
  start(clock: AudioContext, played: PlayedSounds): Promise<void>;
  stop(): void;
  /** O que tocar na calibração; sem isto, a contagem e os cliques do padrão. */
  calibrationPlan?(): CalibrationPlan;
}
