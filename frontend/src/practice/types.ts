import type { PortId } from './ports/measures';

/**
 * Uma batida (ADR 0039, "Batida e portas de entrada"): o instante é obrigatório, o resto é o que a
 * porta mede. Campo que a porta não mede fica ausente, nunca zero.
 */
export interface Hit {
  /** ms, no relógio do `AudioContext` da tentativa, já sem a latência da calibração. */
  t: number;
  /** 0–1: velocity/127 no MIDI, volume relativo no microfone. */
  force?: number;
  /** 'caixa', 'tom1'… (só MIDI). */
  piece?: string;
  /** Só MIDI. */
  zone?: 'head' | 'rim';
  source: PortId;
}

/**
 * Por onde sai o som da Prática (adendo de 19/12 da ADR 0039): o alto-falante do celular ou o
 * Bluetooth (um fone ligado na bateria, uma caixa), que atrasa mais de 100 ms e varia.
 */
export type AudioOutput = 'speaker' | 'bluetooth';

/** O que o app toca: o clique (com o tempo 1 forte) e o som do rudimento (toque, acento, enfeite). */
export type SoundKind = 'click' | 'strongClick' | 'tap' | 'accent' | 'grace';

export interface ScheduledSound {
  /** ms, no relógio do `AudioContext` da tentativa. */
  t: number;
  kind: SoundKind;
  /** O som do rudimento no compasso da contagem (para entrar no ritmo): fora da tentativa. */
  countIn?: true;
}

/**
 * A agenda única de tudo o que o app toca na tentativa (o clique e o som do rudimento). A porta do
 * microfone (#298) lê dela o que descartar: o que o microfone ouvir perto de um som da agenda pode
 * ser o próprio app. Só entra o que foi de fato agendado; um clique cancelado (Clique desligado no
 * meio) sai.
 */
export interface SoundSchedule {
  readonly sounds: readonly ScheduledSound[];
}

/**
 * A tentativa montada ao fim (ADR 0039, "O que vai para o PC ao fim"). O envio ao PC e a análise
 * entram com a #295.
 */
export interface Attempt {
  /** Número do rudimento na lista da PAS. */
  rudiment: number;
  bpm: number;
  input: PortId;
  /** A duração pedida, já em compassos (em minutos, fechada no compasso). */
  requestedBars: number;
  /** Os compassos começados até o fim (todos, se não parou antes). */
  playedBars: number;
  /** ms tocados, do primeiro tempo até o fim (ou até o Parar e ver). */
  playedMs: number;
  /** Instante do primeiro tempo depois da contagem, em ms no relógio do `AudioContext`. */
  t0: number;
  /** ms descontados das batidas, quando a porta mediu na calibração (#294, #298). */
  latency?: number;
  /** Por onde o som saiu: com o Bluetooth, o PC mede o tempo em volta do atraso calculado. */
  output: AudioOutput;
  /** O maior atraso de saída que o navegador declarou na tentativa (ms), se declarou. */
  outputMs?: number;
  hits: Hit[];
}
