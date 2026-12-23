/** Os sons do app no alto-falante: o clique (com o tempo 1 forte) e o rudimento (toque, acento, enfeite). */
export type SoundKind = 'click' | 'strongClick' | 'tap' | 'accent' | 'grace';

export interface ScheduledSound {
  /** ms, no relógio do `AudioContext` da tentativa. */
  t: number;
  kind: SoundKind;
  /** O som do rudimento no compasso da contagem (para entrar no ritmo): fora da tentativa. */
  countIn?: true;
}

/**
 * Tudo o que o app tocou pelo alto-falante, numa lista que cresce enquanto toca. O microfone (#298)
 * lê dela o que descartar: o que ele ouvir perto de um destes sons pode ser o próprio app. Um clique
 * cortado antes de soar (o Clique desligado no meio) sai.
 */
export interface PlayedSounds {
  readonly sounds: readonly ScheduledSound[];
}
