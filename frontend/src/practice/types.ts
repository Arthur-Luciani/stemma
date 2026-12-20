import type { PortaId } from './ports/mede';

/**
 * Uma batida (ADR 0039, "Batida e portas de entrada"): o instante é obrigatório, o resto é o que a
 * porta mede. Campo que a porta não mede fica ausente, nunca zero.
 */
export interface Batida {
  /** ms, no relógio do `AudioContext` da tentativa, já sem a latência da calibração. */
  t: number;
  /** 0–1: velocity/127 no MIDI, volume relativo no microfone. */
  forca?: number;
  /** 'caixa', 'tom1'… (só MIDI). */
  peca?: string;
  /** Só MIDI. */
  zona?: 'pele' | 'aro';
  origem: PortaId;
}

/**
 * Por onde sai o som da Prática (adendo de 19/12 da ADR 0039): o alto-falante do celular ou o
 * Bluetooth (um fone ligado na bateria, uma caixa), que atrasa mais de 100 ms e varia.
 */
export type AudioOutput = 'speaker' | 'bluetooth';

/** O que o app toca: o clique (com o tempo 1 forte) e o som do rudimento (toque, acento, enfeite). */
export type TipoDeSom = 'clique' | 'cliqueForte' | 'toque' | 'acento' | 'enfeite';

export interface SomAgendado {
  /** ms, no relógio do `AudioContext` da tentativa. */
  t: number;
  tipo: TipoDeSom;
  /** O som do rudimento no compasso da contagem (para entrar no ritmo): fora da tentativa. */
  preparo?: true;
}

/**
 * A agenda única de tudo o que o app toca na tentativa (o clique e o som do rudimento). A porta do
 * microfone (#298) lê dela o que descartar: o que o microfone ouvir perto de um som da agenda pode
 * ser o próprio app. Só entra o que foi de fato agendado; um clique cancelado (Clique desligado no
 * meio) sai.
 */
export interface AgendaDeSom {
  readonly sons: readonly SomAgendado[];
}

/**
 * A tentativa montada ao fim (ADR 0039, "O que vai para o PC ao fim"). O envio ao PC e a análise
 * entram com a #295.
 */
export interface Tentativa {
  /** Número do rudimento na lista da PAS. */
  rudimento: number;
  bpm: number;
  entrada: PortaId;
  /** A duração pedida, já em compassos (em minutos, fechada no compasso). */
  compassosPedidos: number;
  /** Os compassos começados até o fim (todos, se não parou antes). */
  compassosTocados: number;
  /** ms tocados, do primeiro tempo até o fim (ou até o Parar e ver). */
  tocadoMs: number;
  /** Instante do primeiro tempo depois da contagem, em ms no relógio do `AudioContext`. */
  t0: number;
  /** ms descontados das batidas, quando a porta mediu na calibração (#294, #298). */
  latencia?: number;
  /** Por onde o som saiu: com o Bluetooth, o PC mede o tempo em volta do atraso calculado. */
  saida: AudioOutput;
  /** O maior atraso de saída que o navegador declarou na tentativa (ms), se declarou. */
  saidaMs?: number;
  batidas: Batida[];
}
