import { firstBeatAfter, isDownbeat, type BeatGrid } from './beats';

/**
 * O clique do Treino (#214, ADR 0034): um som curto em cada batida real da música, agendado no
 * relógio do `AudioContext` (nunca num `setTimeout`). A posição da música vira instante de
 * relógio pela velocidade: `quando = agora + (batida − posição) / taxa`, então o clique
 * acompanha a velocidade de treino. Fica fora do mix dos stems (solo e mudo deles não o calam);
 * seu volume e mudo são os da faixa "Clique" da Mixagem.
 */

/** Quanto à frente (s de relógio) as batidas são agendadas. Curto: seek, pausa e troca de
 *  velocidade cancelam o que já foi agendado. */
export const CLICK_LOOKAHEAD_S = 0.5;
/**
 * Ajuste global fino do clique em relação à música (s; positivo atrasa). O clique sai do
 * relógio do contexto e os `<audio>` têm uma latência própria de saída: se, de ouvido, o clique
 * cair sempre antes ou depois da batida, é aqui que se acerta.
 */
export const CLICK_OFFSET_S = 0;
/** Folga para a contagem começar depois do gesto (s). */
export const COUNT_IN_LEAD_S = 0.06;
/** Um clique que já deveria ter saído há mais que isto é descartado em vez de tocar atrasado. */
const MAX_LATE_S = 0.03;

const BURST_S = 0.05;
const NORMAL_HZ = 1100;
const ACCENT_HZ = 1650;
const PEAK = 0.9;

export interface ClickLevel {
  volume: number;
  mute: boolean;
}

/** O gráfico de um estalo: um seno curto com decaimento rápido e ataque de 0,5 ms. */
function renderBurst(ctx: AudioContext, hz: number): AudioBuffer {
  const rate = ctx.sampleRate || 44100;
  const length = Math.max(1, Math.round(BURST_S * rate));
  const buffer = ctx.createBuffer(1, length, rate);
  const data = buffer.getChannelData(0);
  const attack = Math.max(1, Math.round(0.0005 * rate));
  for (let i = 0; i < length; i += 1) {
    const t = i / rate;
    const envelope = Math.exp(-t * 70) * Math.min(1, (i + 1) / attack);
    data[i] = Math.sin(2 * Math.PI * hz * t) * envelope * PEAK;
  }
  return buffer;
}

export class ClickTrack {
  private readonly out: GainNode;
  private readonly normal: AudioBuffer;
  private readonly accent: AudioBuffer;
  private grid_: BeatGrid | null = null;
  /** Os cliques agendados e a batida (s de música) de cada um; `null` na contagem. */
  private pending = new Map<AudioBufferSourceNode, number | null>();
  /** Até onde (s de música) as batidas já foram agendadas. */
  private upTo = 0;

  constructor(private readonly ctx: AudioContext) {
    this.out = ctx.createGain();
    this.out.connect(ctx.destination);
    this.normal = renderBurst(ctx, NORMAL_HZ);
    this.accent = renderBurst(ctx, ACCENT_HZ);
  }

  get grid(): BeatGrid | null {
    return this.grid_;
  }

  get ready(): boolean {
    return this.grid_ !== null && this.grid_.times.length > 0;
  }

  setBeats(grid: BeatGrid | null): void {
    this.cancel();
    this.grid_ = grid;
  }

  setLevel(level: ClickLevel): void {
    const gain = level.mute ? 0 : Math.min(Math.max(level.volume, 0), 100) / 100;
    this.out.gain.setTargetAtTime(gain, this.ctx.currentTime, 0.015);
  }

  /**
   * Recomeça de `position` (play, seek, troca de velocidade): descarta o que estava agendado.
   * `passed` (s de música) é até onde o relógio já tinha chegado antes: com o esticador (ADR 0035)
   * o clique de uma batida que o relógio já cruzou ainda não saiu (espera o atraso) e o áudio dela
   * ainda vai tocar, então esses cliques ficam; o resto é reagendado.
   */
  reset(position: number, passed?: number, keepCountIn = false): void {
    this.cancel(passed, keepCountIn);
    // Uma batida exatamente em `position` (o A do loop, um salto para o começo) ainda toca.
    this.upTo = position - 1e-6;
  }

  /**
   * Agenda as batidas que caem na janela à frente. `position` (s de música) é a de agora, `rate`
   * a velocidade; `limit` é o fim do loop (as batidas depois dele não tocam: a música volta).
   * `delay` (s) é o atraso do esticador (ADR 0035): a música sai dele `delay` depois do `<audio>`,
   * e o clique espera o mesmo para cair em cima da batida que se ouve.
   */
  schedule(position: number, rate: number, limit: number | null, delay = 0): void {
    const grid = this.grid_;
    if (!grid) return;
    const now = this.ctx.currentTime;
    const horizon = position + CLICK_LOOKAHEAD_S * rate;
    const stop = limit === null ? horizon : Math.min(horizon, limit);
    // Só as batidas ainda não agendadas (depois de `upTo`) e que não passaram faz tempo.
    const from = Math.max(this.upTo, position - MAX_LATE_S * rate);
    let index = firstBeatAfter(grid.times, from - 1e-9);
    for (; index < grid.times.length; index += 1) {
      const beat = grid.times[index] ?? Infinity;
      if (beat > stop) break;
      if (beat <= this.upTo) continue;
      const when = now + (beat - position) / rate + delay + CLICK_OFFSET_S;
      this.fire(isDownbeat(index, grid.phase, grid.offset), Math.max(when, now), beat);
    }
    this.upTo = Math.max(this.upTo, stop);
  }

  /**
   * A contagem (#251): um clique por item de `accents`, espaçados de `period` (s de relógio), o
   * primeiro em `first` (instante do contexto). O engine escolhe `first` para o último clique cair
   * um tempo antes da batida real em que a música entra.
   */
  countIn(first: number, period: number, accents: readonly boolean[]): void {
    accents.forEach((accent, i) => {
      this.fire(accent, first + i * period, null);
    });
  }

  /**
   * Para o que está agendado e ainda não tocou (e o que está tocando), menos as batidas até
   * `keepUpTo` e, com `keepCountIn`, os cliques da contagem (que atravessam o início da música).
   */
  cancel(keepUpTo?: number, keepCountIn = false): void {
    for (const [source, beat] of this.pending) {
      if (keepCountIn && beat === null) continue;
      if (keepUpTo !== undefined && beat !== null && beat <= keepUpTo) continue;
      this.pending.delete(source);
      source.onended = null;
      try {
        source.stop();
      } catch {
        // Já terminou.
      }
      source.disconnect();
    }
  }

  dispose(): void {
    this.cancel();
    this.out.disconnect();
  }

  private fire(accent: boolean, when: number, beat: number | null): void {
    const source = this.ctx.createBufferSource();
    source.buffer = accent ? this.accent : this.normal;
    source.connect(this.out);
    source.onended = () => {
      this.pending.delete(source);
      source.disconnect();
    };
    this.pending.set(source, beat);
    source.start(when);
  }
}
