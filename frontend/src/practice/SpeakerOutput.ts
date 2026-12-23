import type { ClockReading, PlannedSound, RawPlayedSound } from '../api/types';
import { heardTime, readClock } from './ports/clock';
import { renderSounds, type SoundBank } from './sounds';
import type { DueSound, SoundOutput } from './SoundScheduler';
import type { PlayedSounds, ScheduledSound, SoundKind } from './types';

/** A cada quanto os dois relógios são lidos juntos (ms). */
const CLOCK_READING_MS = 200;

interface Playing {
  source: AudioBufferSourceNode;
  sound: ScheduledSound;
  record: RawPlayedSound;
}

/** O som do app para um som do plano. */
export function soundKind({ kind, strong }: Pick<PlannedSound, 'kind' | 'strong'>): SoundKind {
  if (kind === 'grace') return 'grace';
  if (kind === 'click') return strong ? 'strongClick' : 'click';
  return strong ? 'accent' : 'tap';
}

/**
 * O alto-falante do celular (#333, ADR 0040), com o pad e o microfone: agenda os sons no
 * `AudioContext` e registra cada um. O relógio é o do contexto, o mesmo em que o microfone grava.
 */
export class SpeakerOutput implements SoundOutput {
  // Curto: desligar o Clique ainda corta os que não soaram.
  readonly lookaheadMs = 200;
  readonly maxLateMs = 30;
  readonly ctx: AudioContext;
  /** O que foi agendado e os relógios, como o bruto leva. */
  readonly played: RawPlayedSound[] = [];
  readonly clock: ClockReading[] = [];
  private readonly sounds: ScheduledSound[] = [];
  private readonly perfNow: () => number;
  private readonly out: GainNode;
  private readonly bank: SoundBank;
  private readonly playing = new Set<Playing>();
  private clockTimer: ReturnType<typeof setInterval> | undefined;

  /** `ctx` tem de ter sido criado no toque em Tocar: sem o gesto, o navegador não o deixa soar. */
  constructor(ctx: AudioContext, now: () => number) {
    this.ctx = ctx;
    this.perfNow = now;
    this.out = ctx.createGain();
    this.out.connect(ctx.destination);
    this.bank = renderSounds(ctx);
  }

  /** A lista viva do que toca, para o microfone descontar. */
  get playedSounds(): PlayedSounds {
    return { sounds: this.sounds };
  }

  now(): number {
    return this.ctx.currentTime * 1000;
  }

  /** No celular o som sai uns 100 a 400 ms depois de entregue: a folha acende com ele (PR #310). */
  heard(): number {
    return heardTime(this.ctx, this.perfNow()) * 1000;
  }

  /** Passa a guardar as leituras dos dois relógios. */
  recordClock(): void {
    const read = () => {
      this.clock.push(readClock(this.ctx, this.perfNow()));
    };
    read();
    this.clockTimer = setInterval(read, CLOCK_READING_MS);
  }

  play(due: readonly DueSound[]): undefined {
    for (const { i, at, sound } of due) {
      const when = Math.max(at / 1000, this.ctx.currentTime);
      const kind = soundKind(sound);
      const source = this.ctx.createBufferSource();
      source.buffer = this.bank[kind];
      source.connect(this.out);
      const playing: Playing = {
        source,
        // Só o rudimento da contagem é marcado: os cliques dela são os que medem o atraso.
        sound: {
          t: when * 1000,
          kind,
          ...(sound.count_in && sound.kind !== 'click' ? { countIn: true as const } : {}),
        },
        record: { i, scheduled_ctx_s: when },
      };
      source.onended = () => {
        this.playing.delete(playing);
        source.disconnect();
      };
      source.start(when);
      this.playing.add(playing);
      this.sounds.push(playing.sound);
      this.played.push(playing.record);
    }
  }

  cutClicks(): void {
    this.cut((p) => p.sound.kind === 'click' || p.sound.kind === 'strongClick');
  }

  /** Corta tudo o que ainda ia soar (Parar e ver). */
  silence(): void {
    this.cut(() => true);
  }

  /** Um som cortado antes de soar sai também dos registros. */
  private cut(which: (p: Playing) => boolean): void {
    for (const p of this.playing) {
      if (p.record.scheduled_ctx_s <= this.ctx.currentTime || !which(p)) continue;
      this.playing.delete(p);
      p.source.onended = null;
      p.source.stop();
      p.source.disconnect();
      remove(this.sounds, p.sound);
      remove(this.played, p.record);
    }
  }

  /** Fecha o contexto daqui a `delayMs`, para o último som não ser cortado. */
  close(delayMs: number): void {
    clearInterval(this.clockTimer);
    const close = () => {
      this.out.disconnect();
      this.ctx.close().catch(() => undefined);
    };
    if (delayMs > 0) setTimeout(close, delayMs);
    else close();
  }
}

/** Tem de ser chamado no toque da pessoa: sem o gesto, o navegador não deixa o áudio soar. */
export function openContext(): AudioContext {
  const ctx = new AudioContext();
  void ctx.resume();
  return ctx;
}

function remove<T>(list: T[], item: T): void {
  const i = list.lastIndexOf(item);
  if (i >= 0) list.splice(i, 1);
}
