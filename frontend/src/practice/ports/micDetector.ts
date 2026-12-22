import { CLICK_TONES_HZ, soundSamples } from '../sounds';
import type { ScheduledSound, SoundKind } from '../types';
import {
  samplesPerMs,
  db,
  stdDev,
  hitFilter,
  ClickFilter,
  onsetBefore,
  median,
  peakAt,
  type SampleReader,
} from './micDsp';
import type { Latency } from './types';

/**
 * O ouvido da porta do microfone (#298): acha as batidas no pad no áudio do microfone, descarta o
 * que o próprio app tocou e mede quanto o som leva do alto-falante ao microfone. A detecção vem da
 * página de teste do microfone (#281): faixa das batidas abaixo do clique, energia em dB por
 * milissegundo, pico acima do piso com subida desde o vale e início do som voltando do pico.
 *
 * Tudo no relógio do `AudioContext` da tentativa: o microfone grava no mesmo relógio em que o
 * clique é agendado. O som que o app toca no instante `t` chega ao microfone em `t + delay`; uma
 * batida no tempo, tocada quando o clique é ouvido, chega no mesmo `t + delay`. Por isso a batida
 * vale o instante gravado menos o atraso.
 */

/** O que a calibração do microfone guarda neste aparelho. */
export interface MicProfile {
  /** ms do alto-falante ao microfone (o atraso da saída e da entrada de áudio, somados). */
  latency: number;
  spread: number;
  /** dB do clique ouvido, na faixa do clique: a régua do volume de mídia. */
  click: number;
  /**
   * Quanto cada som do app aparece na faixa das batidas, quadro a quadro (1 ms), de 10 ms antes
   * do som chegar ao microfone até 80 ms depois, em dB relativos a `click`.
   */
  leak: Record<SoundKind, number[]>;
  /** dB de uma batida normal (toque) na faixa das batidas; `null` sem essa medida. */
  tap: number | null;
}

/** Uma batida ouvida: instante no relógio do contexto, já sem o atraso, e o volume. */
export interface MicHit {
  t: number;
  db: number;
}

const SOUND_KINDS: readonly SoundKind[] = ['click', 'strongClick', 'tap', 'accent', 'grace'];
const isClick = (kind: SoundKind) => kind === 'click' || kind === 'strongClick';

/** dB acima do piso para valer como batida (página de teste: 12). */
export const SENSITIVITY_DB = 12;
/** dB de subida desde o vale (desde a batida anterior, no máximo 30 ms antes). */
const RISE_DB = 6;
const VALLEY_MS = 30;
/** O pico vale se for o maior a 4 ms para cada lado. */
const NEIGHBOR_MS = 4;
/**
 * O rabo de uma batida: até 60 ms depois dela, outra só vale se passar do nível dela caindo 0,5 dB
 * por ms, mais 3 dB. A pancada no pad some bem mais rápido; um segundo toque igual (o segundo
 * enfeite do drag, 15 ms depois) passa.
 */
const TAIL_MS = 60;
const TAIL_DECAY_DB_MS = 0.5;
const TAIL_SLACK_DB = 3;
/**
 * Duas batidas a menos que isto viram uma. Curto de propósito: o enfeite do flam cai 15 a 30 ms
 * antes da principal (a página de teste usava 40 ms e engoliria a principal).
 */
const MIN_GAP_MS = 6;
/**
 * Filtro do que o app toca: o que os sons da agenda deixariam na faixa das batidas (pelo perfil
 * medido na calibração, somado em potência) sai da energia ouvida antes de procurar as batidas,
 * com `MARGIN_DB` a mais para sobrar nada do próprio app. Uma batida em cima do clique fica com o
 * que ela tem a mais que o clique.
 */
export const MARGIN_DB = 2;
export const PROFILE_BEFORE_MS = 10;
export const PROFILE_AFTER_MS = 80;
/** O atraso do alto-falante ao microfone fica abaixo disto (no teste, ~550 ms no celular). */
export const MAX_DELAY_MS = 1200;
/** Um clique da contagem casa com o ataque que cair a até 4 ms do atraso escolhido. */
const MATCH_MS = 4;
/** No empate de cliques casados, um atraso cujos ataques ficam este tanto (dB) abaixo perde. */
const TIE_DB = 6;
/** Quanto de áudio a fita guarda (s): cobre a espera pelo atraso e a volta até o início do som. */
const TAPE_S = 6;
/** O piso sai de no máximo 1,5 s de áudio antes do primeiro som do app. */
const MAX_FLOOR_MS = 1500;

/** Amostras guardadas pelo índice absoluto, só as últimas `cap`. */
class Tape {
  private buf: Float32Array;
  private base = 0;
  private len = 0;

  constructor(private readonly cap: number) {
    this.buf = new Float32Array(Math.max(16, cap));
  }

  get end(): number {
    return this.base + this.len;
  }

  get start(): number {
    return this.base;
  }

  private reserve(n: number): void {
    if (this.len + n <= this.buf.length) return;
    const keep = Math.min(this.len, Math.max(0, this.cap - n));
    this.buf.copyWithin(0, this.len - keep, this.len);
    this.base += this.len - keep;
    this.len = keep;
    if (this.len + n > this.buf.length) {
      const larger = new Float32Array(this.len + n);
      larger.set(this.buf.subarray(0, this.len));
      this.buf = larger;
    }
  }

  push(x: Float32Array): void {
    this.reserve(x.length);
    this.buf.set(x, this.len);
    this.len += x.length;
  }

  /** Começa do índice `i` (o que vinha antes saiu da fita de origem). */
  skipTo(i: number): void {
    this.base = i;
    this.len = 0;
  }

  push1(v: number): void {
    this.reserve(1);
    this.buf[this.len++] = v;
  }

  get(i: number): number {
    const j = i - this.base;
    return j >= 0 && j < this.len ? (this.buf[j] ?? 0) : 0;
  }

  reader: SampleReader = (i) => this.get(i);
}

/** Uma faixa filtrada: as amostras e a energia em dB por quadro de 1 ms (janela de 2 ms). */
class Band {
  readonly samples: Tape;
  readonly env: Tape;
  private readonly blocks: Tape;
  private sum = 0;
  private count = 0;

  constructor(
    rate: number,
    readonly H: number,
    private readonly filter: { process(x: Float32Array): Float32Array },
    seconds = TAPE_S,
  ) {
    this.samples = new Tape(Math.round(seconds * rate));
    this.env = new Tape(Math.round(seconds * 1000));
    this.blocks = new Tape(Math.round(seconds * 1000));
  }

  push(x: Float32Array): void {
    const y = this.filter.process(x);
    this.samples.push(y);
    for (const v of y) {
      this.sum += v * v;
      if (++this.count >= this.H) {
        this.blocks.push1(this.sum);
        this.sum = 0;
        this.count = 0;
        const k = this.env.end;
        if (k + 1 < this.blocks.end) {
          this.env.push1(db(this.blocks.get(k) + this.blocks.get(k + 1), 2 * this.H));
        }
      }
    }
  }
}

/** Ataques na faixa do clique: picos acima do piso, com o início do som (amostra) e o nível. */
function clickAttacks(f: Band, rate: number): { n: number; db: number }[] {
  const H = f.H;
  const out: { n: number; db: number }[] = [];
  // O clique ocupa uns 30 ms por tempo: a mediana da faixa toda é o ruído.
  const all: number[] = [];
  for (let k = f.env.start; k < f.env.end; k++) all.push(f.env.get(k));
  const threshold = median(all) + 5 + SENSITIVITY_DB;
  let last = -Infinity;
  for (let k = Math.max(f.env.start, 1); k + 3 < f.env.end; k++) {
    const v = f.env.get(k);
    if (v < threshold) continue;
    let max = true;
    for (let j = k - 3; j <= k + 3 && max; j++) {
      if (j !== k && (f.env.get(j) > v || (f.env.get(j) === v && j < k))) max = false;
    }
    if (!max) continue;
    let valley = Infinity;
    for (let j = Math.max(last + 1, k - VALLEY_MS, f.env.start); j < k; j++) {
      valley = Math.min(valley, f.env.get(j));
    }
    if (!(v - valley >= RISE_DB)) continue;
    last = k;
    const p = peakAt(f.samples.reader, k * H - H, k * H + 3 * H);
    const n = onsetBefore(
      f.samples.reader,
      p,
      0.5,
      Math.max(1, Math.round(0.0005 * rate)),
      Math.round(0.02 * rate),
    );
    out.push({ n, db: v });
  }
  return out;
}

const ownDelay = new Map<string, number>();

/**
 * Quanto o próprio filtro atrasa o início achado (amostras): o mesmo som, limpo, passado pela
 * mesma faixa (a página de teste fazia isso com o clique).
 */
function filterDelay(rate: number, which: 'hit' | 'click' | 'strongClick'): number {
  const key = `${String(rate)}:${which}`;
  const cached = ownDelay.get(key);
  if (cached !== undefined) return cached;
  const pre = Math.round(0.005 * rate);
  let signal: Float32Array;
  let x: Float32Array;
  if (which === 'hit') {
    signal = syntheticHit(rate, 1);
    x = new Float32Array(pre + signal.length + Math.round(0.02 * rate));
    x.set(signal, pre);
    const y = hitFilter(rate).process(x);
    const read: SampleReader = (i) => y[i] ?? 0;
    const p = peakAt(read, 0, y.length);
    const d = onsetBefore(read, p, 0.25, Math.round(0.002 * rate), Math.round(0.025 * rate)) - pre;
    ownDelay.set(key, d);
    return d;
  }
  signal = soundSamples(rate, which);
  x = new Float32Array(pre + signal.length + Math.round(0.01 * rate));
  x.set(signal, pre);
  const y = new ClickFilter(rate, CLICK_TONES_HZ).process(x);
  const read: SampleReader = (i) => y[i] ?? 0;
  const p = peakAt(read, 0, y.length);
  const d =
    onsetBefore(read, p, 0.5, Math.max(1, Math.round(0.0005 * rate)), Math.round(0.02 * rate)) -
    pre;
  ownDelay.set(key, d);
  return d;
}

/**
 * Uma pancada de baqueta num pad, sintética: um baque amortecido (380 e 950 Hz, caindo em 4 a 6 ms)
 * com um pouco de ruído no ataque, subida de 0,3 ms. Serve para medir o atraso do filtro e para os
 * testes.
 */
export function syntheticHit(rate: number, amplitude: number, seed = 11): Float32Array {
  const n = Math.round(0.04 * rate);
  const out = new Float32Array(n);
  let a = seed >>> 0;
  const rnd = () => {
    a = (a * 1664525 + 1013904223) >>> 0;
    return a / 2 ** 31 - 1;
  };
  const rise = Math.max(1, Math.round(0.0003 * rate));
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const thud =
      0.8 * Math.sin(2 * Math.PI * 380 * t) * Math.exp(-t / 0.006) +
      0.5 * Math.sin(2 * Math.PI * 950 * t) * Math.exp(-t / 0.004) +
      0.3 * rnd() * Math.exp(-t / 0.003);
    out[i] = thud * Math.min(1, (i + 1) / rise) * amplitude;
  }
  return out;
}

export interface DelayConsensus {
  /** ms. */
  delay: number;
  spread: number;
  matched: number;
  /** Nível médio (mediana) do clique ouvido, em dB na faixa do clique. */
  level: number;
}

/**
 * O atraso do alto-falante ao microfone pelos cliques: cada par (clique, ataque ouvido depois dele)
 * propõe um atraso, e fica o que casa com mais cliques (no empate, o de ataques mais fortes e, entre
 * os de volume parecido, o menor). Com a contagem mais rápida que o atraso, o eco de um clique cai
 * depois do clique seguinte; o consenso não confunde. O som do rudimento no preparo (o enfeite antes
 * do clique) casa tão bem quanto o clique, mas bem mais fraco na faixa dele.
 */
export function delayConsensus(
  clicks: readonly ScheduledSound[],
  attacks: readonly { ms: number; db: number }[],
  filterDelayMs: (kind: SoundKind) => number,
): DelayConsensus | null {
  const heard = (a: { ms: number }, c: ScheduledSound) => a.ms - filterDelayMs(c.kind) - c.t;
  const candidates: number[] = [];
  for (const c of clicks) {
    for (const a of attacks) {
      const d = heard(a, c);
      if (d > 5 && d < MAX_DELAY_MS) candidates.push(d);
    }
  }
  const scored = candidates.map((L) => {
    const levels: number[] = [];
    for (const c of clicks) {
      let match: { d: number; db: number } | null = null;
      for (const a of attacks) {
        const d = Math.abs(heard(a, c) - L);
        if (d <= MATCH_MS && (!match || d < match.d)) match = { d, db: a.db };
      }
      if (match) levels.push(match.db);
    }
    return { L, matched: levels.length, level: levels.length ? median(levels) : -Infinity };
  });
  const maxMatched = Math.max(0, ...scored.map((a) => a.matched));
  const tied = scored.filter((a) => a.matched === maxMatched);
  // O som do rudimento no preparo também passa pela faixa do clique, mais fraco: o enfeite antes do
  // clique casaria tão bem quanto ele, um pouco antes. Entre os empatados, só os de volume perto do
  // mais alto; deles, o menor atraso (o eco de um clique depois do seguinte tem o mesmo volume).
  const loudest = Math.max(-Infinity, ...tied.map((a) => a.level));
  let best: { L: number; matched: number } | null = null;
  for (const a of tied) {
    if (a.level < loudest - TIE_DB) continue;
    if (!best || a.L < best.L) best = a;
  }
  if (!best) return null;
  const deviations: number[] = [];
  const levels: number[] = [];
  for (const c of clicks) {
    let match: { d: number; db: number } | null = null;
    for (const a of attacks) {
      const d = heard(a, c);
      if (
        Math.abs(d - best.L) <= MATCH_MS &&
        (!match || Math.abs(d - best.L) < Math.abs(match.d - best.L))
      ) {
        match = { d, db: a.db };
      }
    }
    if (match) {
      deviations.push(match.d);
      levels.push(match.db);
    }
  }
  return {
    delay: median(deviations),
    spread: Math.round(stdDev(deviations) * 10) / 10,
    matched: deviations.length,
    level: median(levels),
  };
}

export interface DetectorOptions {
  rate: number;
  /** A agenda viva do que o app toca (cresce durante a tentativa). */
  sounds: () => readonly ScheduledSound[];
  profile: MicProfile;
  /**
   * Sem medir o atraso pelos cliques da contagem: usa o da calibração (o clique desligado, ou a
   * própria calibração).
   */
  fixedDelay?: boolean;
}

/**
 * O detector em fluxo: recebe o áudio em pedaços (o quadro de cada pedaço no relógio do contexto)
 * e devolve as batidas que já dá para afirmar. Fica uns milissegundos atrás do áudio, e mais no
 * começo: as batidas só saem depois que o atraso foi medido nos cliques da contagem.
 */
export class MicDetector {
  /** O atraso usado (medido na contagem ou o da calibração); `null` enquanto não decidiu. */
  latency: Latency | null = null;
  /** O clique ouvido nesta tentativa, em dB (`null` se não ouviu ou não mediu). */
  clickLevel: number | null = null;

  private readonly rate: number;
  private readonly H: number;
  private readonly hit: Band;
  private click: Band | null;
  private F0: number | null = null;
  private received = 0;
  private k = 0;
  private floor: number | null = null;
  private lastPeak = -Infinity;
  private lastLevel = -Infinity;
  private lastStart = -Infinity;
  private sorted: ScheduledSound[] = [];
  private seen = 0;
  private readonly hitDelay: number;
  private readonly cleaned = new Tape(TAPE_S * 1000);
  private readonly thresholds = new Tape(TAPE_S * 1000);

  constructor(private readonly opts: DetectorOptions) {
    this.rate = opts.rate;
    this.H = samplesPerMs(opts.rate);
    this.hit = new Band(opts.rate, this.H, hitFilter(opts.rate));
    this.click = opts.fixedDelay
      ? null
      : new Band(opts.rate, this.H, new ClickFilter(opts.rate, CLICK_TONES_HZ));
    this.hitDelay = filterDelay(opts.rate, 'hit');
    if (opts.fixedDelay) this.fixDelay();
  }

  /** ms no relógio do contexto da amostra `n` (contada desde a primeira recebida). */
  private ms(n: number): number {
    return (((this.F0 ?? 0) + n) / this.rate) * 1000;
  }

  /** Até onde o áudio já foi examinado, em ms no relógio do contexto (ainda com o atraso). */
  get examinedUntilMs(): number {
    return this.F0 === null ? -Infinity : this.ms(this.k * this.H);
  }

  feed(frame0: number, data: Float32Array): MicHit[] {
    this.F0 ??= frame0;
    const expected = this.F0 + this.received;
    let x = data;
    if (frame0 > expected) {
      // Um buraco (o áudio engasgou): completa com silêncio para o relógio não escorregar.
      const gap = Math.min(frame0 - expected, Math.round(2 * this.rate));
      this.ingest(new Float32Array(gap));
    } else if (frame0 < expected) {
      x = data.subarray(Math.min(data.length, expected - frame0));
    }
    if (x.length) this.ingest(x);
    if (!this.latency) this.decideDelay();
    return this.latency ? this.detect() : [];
  }

  private ingest(x: Float32Array): void {
    this.hit.push(x);
    this.click?.push(x);
    this.received += x.length;
  }

  // ------------------------------------------------------------------ atraso

  private fixDelay(): void {
    const p = this.opts.profile;
    this.latency = { ms: p.latency, spread: p.spread };
    this.click = null;
  }

  private filterDelayMs = (kind: SoundKind): number =>
    (filterDelay(this.rate, kind === 'strongClick' ? 'strongClick' : 'click') / this.rate) * 1000;

  private decideDelay(): void {
    const sounds = this.opts.sounds();
    // O som do rudimento no preparo (o compasso da contagem) não encerra a contagem.
    const firstOther = sounds.reduce(
      (min, s) => (isClick(s.kind) || s.countIn ? min : Math.min(min, s.t)),
      Infinity,
    );
    const countInClicks = sounds
      .filter((s) => isClick(s.kind) && s.t < firstOther - 100)
      .sort((a, b) => a.t - b.t);
    const now = this.ms(this.received);
    if (countInClicks.length === 0) {
      // Sem clique na contagem (o Clique desligado): o atraso da calibração, antes de o primeiro
      // som do rudimento chegar.
      if (Number.isFinite(firstOther)) this.fixDelay();
      return;
    }
    const last = countInClicks.at(-1)?.t ?? 0;
    if (now < last + 60 || !this.click) return;
    const band = this.click;
    const attacks = clickAttacks(band, this.rate).map((a) => ({ ms: this.ms(a.n), db: a.db }));
    const c = delayConsensus(countInClicks, attacks, this.filterDelayMs);
    const all = c !== null && c.matched === countInClicks.length;
    if (c && all && now >= last + c.delay + 40) {
      this.acceptConsensus(c, countInClicks.length);
      return;
    }
    if (now >= last + MAX_DELAY_MS) {
      if (c && c.matched >= Math.max(2, Math.ceil(0.6 * countInClicks.length))) {
        this.acceptConsensus(c, countInClicks.length);
      } else this.fixDelay();
    }
  }

  private acceptConsensus(c: DelayConsensus, clicks: number): void {
    this.latency = {
      ms: Math.round(c.delay),
      spread: c.spread,
      hits: c.matched,
      clicks,
    };
    this.clickLevel = c.level;
    this.click = null;
  }

  // ------------------------------------------------------------------ batidas

  /** A agenda em ordem de tempo; a agenda só cresce, salvo um clique cortado (Clique desligado). */
  private sortedSounds(): ScheduledSound[] {
    const sounds = this.opts.sounds();
    if (sounds.length < this.seen) {
      this.sorted = [...sounds].sort((a, b) => a.t - b.t);
    } else if (sounds.length > this.seen) {
      for (let i = this.seen; i < sounds.length; i++) {
        const s = sounds[i];
        if (!s) continue;
        let lo = 0;
        let hi = this.sorted.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if ((this.sorted[mid]?.t ?? 0) <= s.t) lo = mid + 1;
          else hi = mid;
        }
        this.sorted.splice(lo, 0, s);
      }
    }
    this.seen = sounds.length;
    return this.sorted;
  }

  /**
   * A potência que os sons da agenda deixariam no instante gravado `tm` na faixa das batidas
   * (somados), já com a margem.
   */
  private leakAt(tm: number, sounds: readonly ScheduledSound[], delay: number): number {
    const p = this.opts.profile;
    const ref = this.clickLevel ?? p.click;
    // Os sons cujo eco cobre `tm`: s.t entre tm − atraso − DEPOIS e tm − atraso + ANTES.
    const from = tm - delay - PROFILE_AFTER_MS - 1;
    let lo = 0;
    let hi = sounds.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((sounds[mid]?.t ?? 0) < from) lo = mid + 1;
      else hi = mid;
    }
    let power = 0;
    for (let i = lo; i < sounds.length; i++) {
      const s = sounds[i];
      if (!s) continue;
      const dt = Math.round(tm - (s.t + delay));
      if (dt < -PROFILE_BEFORE_MS - 1) break;
      const profile = p.leak[s.kind];
      // Folga de 1 ms para cada lado: o pico do vazamento pode cair num quadro vizinho.
      let level = -Infinity;
      for (let d = dt - 1; d <= dt + 1; d++) {
        const v = profile[d + PROFILE_BEFORE_MS];
        if (v !== undefined) level = Math.max(level, v);
      }
      if (Number.isFinite(level)) power += 10 ** ((ref + level) / 10);
    }
    return power * 10 ** (MARGIN_DB / 10);
  }

  /**
   * O piso de ruído da faixa das batidas: a mediana do trecho antes do primeiro som do app chegar
   * (a contagem, com o clique quase sumido nessa faixa), mais 5 dB (a energia em 2 ms abaixo de
   * 700 Hz varia bastante de um quadro para outro). `null` enquanto esse trecho não foi gravado.
   */
  private measureFloor(sounds: readonly ScheduledSound[], delay: number): number | null {
    const env = this.hit.env;
    const frame = (ms: number) => Math.floor(((ms / 1000) * this.rate - (this.F0 ?? 0)) / this.H);
    const firstOther = sounds.find((s) => !isClick(s.kind) && !s.countIn);
    const until = firstOther ? frame(firstOther.t + delay - 20) : Infinity;
    const end = Math.min(env.end, until);
    if (end < env.end || env.end - env.start >= MAX_FLOOR_MS) {
      // O som do rudimento no preparo (e quem toca junto com ele) fica de fora: o piso é o que
      // sobra entre um som e outro, como era a contagem só com o clique.
      const excluded: [number, number][] = sounds
        .filter((s) => s.countIn)
        .map((s) => [
          frame(s.t + delay - PROFILE_BEFORE_MS - 10),
          frame(s.t + delay + PROFILE_AFTER_MS + 20),
        ]);
      const all: number[] = [];
      const free: number[] = [];
      for (let k = Math.max(env.start, end - MAX_FLOOR_MS); k < end; k++) {
        const e = env.get(k);
        all.push(e);
        if (!excluded.some(([from, until]) => k >= from && k <= until)) free.push(e);
      }
      const v = free.length >= 50 ? free : all;
      if (v.length >= 50) return median(v) + 5;
      if (end < env.end) return v.length ? median(v) + 5 : null;
    }
    return null;
  }

  private detect(): MicHit[] {
    const lat = this.latency;
    if (!lat) return [];
    const env = this.hit.env;
    const samples = this.hit.samples;
    const H = this.H;
    const out: MicHit[] = [];
    const sounds = this.sortedSounds();
    if (this.floor === null) {
      this.floor = this.measureFloor(sounds, lat.ms);
      if (this.floor === null) return [];
    }
    const floor = this.floor;
    const threshold = floor + SENSITIVITY_DB;
    // A energia sem o que o app tocou, quadro a quadro (no mínimo o piso).
    const cleaned = this.cleaned;
    if (cleaned.end < env.start) {
      cleaned.skipTo(env.start);
      this.thresholds.skipTo(env.start);
    }
    for (let k = cleaned.end; k < env.end; k++) {
      const leaked = this.leakAt(this.ms(k * H + H), sounds, lat.ms);
      const rest = 10 ** (env.get(k) / 10) - leaked;
      cleaned.push1(Math.max(floor, rest > 0 ? 10 * Math.log10(rest) : -Infinity));
      // E o que sobra tem de passar do próprio som do app: uma batida em cima do clique só vale
      // se for mais forte que ele.
      this.thresholds.push1(Math.max(threshold, leaked > 0 ? 10 * Math.log10(leaked) : -Infinity));
    }
    if (this.k < env.start + 1) this.k = env.start + 1;
    for (; this.k + NEIGHBOR_MS < cleaned.end; this.k++) {
      const k = this.k;
      const v = cleaned.get(k);
      if (v < this.thresholds.get(k)) continue;
      let max = true;
      for (let j = k - NEIGHBOR_MS; j <= k + NEIGHBOR_MS && max; j++) {
        if (j !== k && (cleaned.get(j) > v || (cleaned.get(j) === v && j < k))) max = false;
      }
      if (!max) continue;
      let valley = Infinity;
      let kv = k - 1;
      for (let j = Math.max(this.lastPeak + 1, k - VALLEY_MS, cleaned.start); j < k; j++) {
        const e = cleaned.get(j);
        if (e < valley) {
          valley = e;
          kv = j;
        }
      }
      if (!(v - valley >= RISE_DB)) continue;
      // Logo depois de uma batida, só vale outra que passe do rabo dela (o que o som da batida
      // ainda tem ali, caindo devagar); o enfeite antes da principal é mais fraco e não sofre.
      const since = k - this.lastPeak;
      if (since <= TAIL_MS && v < this.lastLevel - TAIL_DECAY_DB_MS * since + TAIL_SLACK_DB) {
        continue;
      }
      const p = peakAt(samples.reader, k * H - H, k * H + 3 * H);
      const start = onsetBefore(
        samples.reader,
        p,
        0.25,
        Math.round(0.002 * this.rate),
        Math.round(0.025 * this.rate),
        kv * H,
      );
      if (start - this.lastStart < MIN_GAP_MS * H) continue;
      this.lastPeak = k;
      this.lastLevel = v;
      this.lastStart = start;
      out.push({ t: this.ms(start - this.hitDelay) - lat.ms, db: v });
    }
    return out;
  }
}

// ---------------------------------------------------------------------- calibração

export class MicCalibrationError extends Error {
  constructor(
    /** `click`: não ouviu o próprio clique; `hits`: não ouviu as batidas no pad. */
    readonly reason: 'click' | 'hits',
    readonly found: number,
    readonly total: number,
  ) {
    super(
      reason === 'click'
        ? `O microfone ouviu ${String(found)} de ${String(total)} cliques.`
        : `O microfone ouviu ${String(found)} de ${String(total)} batidas.`,
    );
    this.name = 'MicCalibrationError';
  }
}

export interface MicCalibrationResult {
  profile: MicProfile;
  latency: Latency;
  /** Batidas ouvidas junto com os cliques do fim. */
  taps: number;
}

/** Batidas que a calibração precisa ouvir na parte de bater junto (de 8). */
export const MIN_TAPS = 5;

/**
 * A calibração do microfone, sobre a gravação inteira: primeiro o app toca o clique e o som do
 * rudimento com a pessoa em silêncio (o atraso e quanto cada som aparece na faixa das batidas),
 * depois só o clique, com a pessoa batendo junto como uma nota normal (o volume de um toque, que é
 * a régua da força). Os cliques depois do último som do rudimento são os de bater junto.
 *
 * @param x a gravação, a partir do quadro `frame0` do contexto
 * @param sounds tudo o que foi tocado, em ms no relógio do contexto
 */
export function analyzeCalibration(
  x: Float32Array,
  frame0: number,
  rate: number,
  sounds: readonly ScheduledSound[],
): MicCalibrationResult {
  const sorted = [...sounds].sort((a, b) => a.t - b.t);
  let lastOther = -1;
  sorted.forEach((s, i) => {
    if (!isClick(s.kind)) lastOther = i;
  });
  const listening = sorted.slice(0, lastOther + 1);
  const taps = sorted.slice(lastOther + 1).filter((s) => isClick(s.kind));
  const clicks = listening.filter((s) => isClick(s.kind));

  const H = samplesPerMs(rate);
  const ms = (n: number) => ((frame0 + n) / rate) * 1000;
  const seconds = x.length / rate + 1;
  const clickBand = new Band(rate, H, new ClickFilter(rate, CLICK_TONES_HZ), seconds);
  const hitBand = new Band(rate, H, hitFilter(rate), seconds);
  clickBand.push(x);
  hitBand.push(x);

  const filterMs = (kind: SoundKind) =>
    (filterDelay(rate, kind === 'strongClick' ? 'strongClick' : 'click') / rate) * 1000;
  const attacks = clickAttacks(clickBand, rate).map((a) => ({ ms: ms(a.n), db: a.db }));
  const c = delayConsensus(clicks, attacks, filterMs);
  if (!c || c.matched < Math.max(3, Math.ceil(0.6 * clicks.length))) {
    throw new MicCalibrationError('click', c?.matched ?? 0, clicks.length);
  }

  // Quanto cada som aparece na faixa das batidas, quadro a quadro em volta do eco (mediana das
  // vezes que tocou). O quadro k é a janela de 2 ms que começa na amostra kH: centro em kH + H.
  const frame = (t: number) => Math.round(((t / 1000) * rate - frame0 - H) / H);
  const width = PROFILE_BEFORE_MS + PROFILE_AFTER_MS + 1;
  const leak = {} as Record<SoundKind, number[]>;
  const samplesOf: Record<SoundKind, number[][]> = {
    click: [],
    strongClick: [],
    tap: [],
    accent: [],
    grace: [],
  };
  for (const s of listening) {
    const e = s.t + c.delay;
    const row: number[] = [];
    for (let d = 0; d < width; d++) {
      row.push(hitBand.env.get(frame(e + d - PROFILE_BEFORE_MS)) - c.level);
    }
    samplesOf[s.kind].push(row);
  }
  const measured = SOUND_KINDS.filter((t) => samplesOf[t].length > 0);
  for (const t of SOUND_KINDS) {
    // Um som que não tocou na calibração fica com o pior perfil dos que tocaram.
    const sources = samplesOf[t].length ? [t] : measured;
    leak[t] = Array.from({ length: width }, (_, d) => {
      const v = Math.max(...sources.map((f) => median(samplesOf[f].map((row) => row[d] ?? -120))));
      return Number.isFinite(v) ? Math.round(v * 10) / 10 : -120;
    });
  }
  const profile: MicProfile = {
    latency: Math.round(c.delay),
    spread: c.spread,
    click: Math.round(c.level * 10) / 10,
    leak,
    tap: null,
  };

  // As batidas junto com os cliques do fim, com o filtro do que o app toca já calibrado.
  const detector = new MicDetector({ rate, sounds: () => sorted, profile, fixedDelay: true });
  const hits: MicHit[] = [];
  const CHUNK = 1024;
  for (let i = 0; i < x.length; i += CHUNK) {
    hits.push(...detector.feed(frame0 + i, x.subarray(i, Math.min(x.length, i + CHUNK))));
  }
  const interval =
    taps.length > 1 ? ((taps.at(-1)?.t ?? 0) - (taps[0]?.t ?? 0)) / (taps.length - 1) : 600;
  const used = new Set<MicHit>();
  const levels: number[] = [];
  for (const k of taps) {
    let found: MicHit | null = null;
    for (const b of hits) {
      if (used.has(b) || Math.abs(b.t - k.t) > interval * 0.4) continue;
      if (!found || Math.abs(b.t - k.t) < Math.abs(found.t - k.t)) found = b;
    }
    if (found) {
      used.add(found);
      levels.push(found.db);
    }
  }
  if (levels.length < Math.min(MIN_TAPS, taps.length)) {
    throw new MicCalibrationError('hits', levels.length, taps.length);
  }
  profile.tap = Math.round(median(levels) * 10) / 10;
  return {
    profile,
    latency: {
      ms: profile.latency,
      spread: profile.spread,
      hits: c.matched,
      clicks: clicks.length,
    },
    taps: levels.length,
  };
}

// ---------------------------------------------------------------------- força

/** A força de um toque normal na escala de 0 a 1 (60 de 127, o toque do protótipo). */
export const TAP_FORCE = 0.47;
/** Quanto a força sobe por dB acima do toque: 5 dB a mais passam do limiar do forte (0,66). */
export const FORCE_PER_DB = 0.04;

/** A força estimada pelo volume, normalizada pelo toque da calibração. */
export function estimatedForce(hitDb: number, tap: number): number {
  const f = TAP_FORCE + (hitDb - tap) * FORCE_PER_DB;
  return Math.round(Math.max(0.01, Math.min(1, f)) * 100) / 100;
}
