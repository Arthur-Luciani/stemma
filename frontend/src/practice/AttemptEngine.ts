import type { Rudiment } from '../api/types';
import type { PlaybackState } from '../audio/AudioEngine';
import type { PortId } from './ports/measures';
import { detectOutput } from './output';
import { outputDelayMs, heardTime } from './ports/clock';
import { portById } from './ports/registry';
import type { Latency, InputPort } from './ports/types';
import {
  BEATS_PER_BAR,
  barsPlayed,
  MIN_NOTES,
  notesPlayed,
  planAttempt,
  positionAt,
  type AttemptPlan,
  type AttemptPosition,
  type PlannedSound,
} from './schedule';
import { renderSounds, type SoundBank } from './sounds';
import type { SoundSchedule, AudioOutput, Hit, ScheduledSound, Attempt } from './types';

/**
 * O motor da tentativa (#293, ADR 0039): toca a contagem, o clique e o som do rudimento numa
 * agenda única no relógio de um `AudioContext` próprio, aberto só durante a tentativa, e diz a
 * cada casa da grade onde a tentativa está. Fica fora do React, como o `AudioEngine`: a tela só
 * escuta. O relógio anda por timers, nunca por `requestAnimationFrame` (que para com a tela
 * apagada); a tela fica acesa pelo wake lock, que segue o `state`.
 *
 * Os sons são agendados no relógio do contexto, mas saem do alto-falante depois (no celular,
 * 100 ms ou mais). A vista anda pelo que se ouve agora (`audibleTime`), o mesmo relógio em que a
 * porta MIDI põe as batidas: a casa acende junto com o som dela, não quando ele é agendado.
 */

/** Folga entre o toque em Tocar e o primeiro clique da contagem (s). */
export const START_LEAD_S = 0.12;
/** Quanto à frente os sons são agendados (s). Curto: desligar o Clique corta o que já foi. */
export const LOOKAHEAD_S = 0.2;
/** Intervalo máximo do laço (ms); perto da próxima casa ele acorda antes. */
const MAX_TICK_MS = 25;
const MIN_TICK_MS = 4;
/** Um som que já deveria ter saído há mais que isto não toca mais atrasado. */
const MAX_LATE_S = 0.03;
/** O contexto fecha um pouco depois do fim, para o último som não ser cortado. */
const CLOSE_DELAY_MS = 250;
/**
 * Som por Bluetooth (adendo de 19/12 da ADR 0039): a folha acende com o atraso calculado pelas
 * batidas, a mediana dos desvios nos últimos 2 compassos, a partir do 2º compasso; antes, só com a
 * latência da calibração. Precisa de 4 batidas no trecho.
 */
export const AUDIO_WINDOW_BARS = 2;
export const AUDIO_WINDOW_MIN = 4;
/**
 * Encaixe pelos acentos, como na análise do PC: quando os toques fortes caem claramente nas notas
 * sem acento, as batidas chegaram uma casa ou mais fora do previsto. Testa até 2 casas para cada
 * lado e troca quando o contraste de força sobe 0,1 ou mais.
 */
const SHIFT_MAX_SLOTS = 2;
const SHIFT_MIN_CONTRAST = 0.1;
/** O atraso da folha fica neste intervalo (ms): fora dele a conta está errada, não o som. */
export const AUDIO_SHIFT_MAX_MS = 600;

/**
 * `finishing`: a tentativa acabou e espera as últimas batidas da porta (o microfone ouve com
 * atraso); a tela continua como no fim do tocando até o resultado.
 */
export type AttemptPhase = 'idle' | 'counting' | 'playing' | 'finishing';

export interface AttemptRequest {
  rudiment: Rudiment;
  bpm: number;
  bars: number;
  input: PortId;
  click: boolean;
  /** Por onde sai o som; sem isto, o alto-falante. */
  audioOutput?: AudioOutput;
  /**
   * A calibração de cada saída do som, com o atraso de saída declarado nela: na contagem, a
   * tentativa fica com a saída cujo número está mais perto do de agora e usa a latência dela.
   */
  outputProfiles?: Partial<Record<AudioOutput, { outputMs: number; latency: Latency }>>;
}

export interface AttemptView extends AttemptPosition {
  /** A agenda da tentativa da vez (grade, compassos), para a tela desenhar. */
  plan: AttemptPlan | null;
}

/** O fim de uma tentativa: a tentativa montada, ou `null` com menos de 8 notas. */
export interface AttemptEnd {
  attempt: Attempt | null;
  /** Parou antes do último compasso (Parar e ver). */
  stopped: boolean;
  /** Notas principais que saíram até o fim. */
  notes: number;
  playedBars: number;
  requestedBars: number;
}

interface AttemptEvents {
  phase: AttemptPhase;
  view: AttemptView;
  end: AttemptEnd;
}

type Listener<T> = (payload: T) => void;

export interface AttemptEngineOptions {
  createContext?: () => AudioContext;
  /** A porta de cada entrada (#294); sem porta, a tentativa não tem batidas. */
  portFor?: (id: PortId) => InputPort | undefined;
  /** O relógio de `performance.now()` (ms), para saber o que se ouve agora. */
  now?: () => number;
}

const IDLE_VIEW: AttemptView = {
  phase: 'count',
  countBeat: -1,
  bar: -1,
  beat: -1,
  slot: -1,
  plan: null,
};

interface Running {
  req: AttemptRequest;
  plan: AttemptPlan;
  ctx: AudioContext;
  out: GainNode;
  sounds: SoundBank;
  /** Primeiro tempo depois da contagem, no relógio do contexto (s). */
  t0: number;
  /** Próximo som de cada fila a agendar. */
  next: { countIn: number; countInNotes: number; clicks: number; notes: number };
  /** O último instante ouvido (s, relógio do contexto): a vista nunca volta. */
  heard: number;
  /** Os cliques agendados que ainda podem ser cortados (desligar o Clique no meio). */
  pendingClicks: Map<AudioBufferSourceNode, ScheduledSound>;
  soundSchedule: ScheduledSound[];
  hits: Hit[];
  /** A porta que manda as batidas, e a função que para de ouvir. */
  port: InputPort | null;
  unlisten: () => void;
  /** O maior atraso de saída declarado pelo contexto na tentativa (ms). */
  outputMs: number;
  /** A saída do som da tentativa: a pedida, até a detecção no último tempo da contagem. */
  output: AudioOutput;
  outputDecided: boolean;
  /** As notas principais (sem enfeite), em ms desde o primeiro tempo, em ordem. */
  mainNotes: { t: number; accent: boolean }[];
  /** Som por Bluetooth: as batidas em ms desde o primeiro tempo, com a força. */
  liveHits: { t: number; force?: number }[];
}

export class AttemptEngine {
  private readonly createContext: () => AudioContext;
  private readonly portFor: (id: PortId) => InputPort | undefined;
  private readonly now: () => number;
  private readonly listeners: { [K in keyof AttemptEvents]: Set<Listener<AttemptEvents[K]>> } = {
    phase: new Set(),
    view: new Set(),
    end: new Set(),
  };
  private run: Running | null = null;
  /** A tentativa que acabou e espera as últimas batidas da porta. */
  private closing: Running | null = null;
  private _phase: AttemptPhase = 'idle';
  private _view: AttemptView = IDLE_VIEW;
  private _click = true;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly stateListeners = new Set<(state: PlaybackState) => void>();

  constructor(options: AttemptEngineOptions = {}) {
    this.createContext = options.createContext ?? (() => new AudioContext());
    this.portFor = options.portFor ?? portById;
    this.now = options.now ?? (() => performance.now());
  }

  get phase(): AttemptPhase {
    return this._phase;
  }

  get view(): AttemptView {
    return this._view;
  }

  get click(): boolean {
    return this._click;
  }

  /** A agenda de tudo o que o app tocou nesta tentativa (a porta do microfone vai ler). */
  get soundSchedule(): SoundSchedule {
    return { sounds: this.run ? [...this.run.soundSchedule] : [] };
  }

  /** Para o wake lock (`keepScreenOnWhilePlaying`): "tocando" da contagem ao fim. */
  get state(): PlaybackState {
    return this._phase === 'idle' ? 'idle' : 'playing';
  }

  on<K extends keyof AttemptEvents>(event: K, listener: Listener<AttemptEvents[K]>): () => void;
  on(event: 'state', listener: (state: PlaybackState) => void): () => void;
  on(event: string, listener: Listener<never>): () => void {
    if (event === 'state') {
      const l = listener as (state: PlaybackState) => void;
      this.stateListeners.add(l);
      return () => this.stateListeners.delete(l);
    }
    const set = this.listeners[event as keyof AttemptEvents] as Set<Listener<never>>;
    set.add(listener);
    return () => set.delete(listener);
  }

  /** Começa a tentativa (chamar a partir do toque em Tocar: o navegador exige o gesto). */
  start(req: AttemptRequest): void {
    this.cancel();
    const ctx = this.createContext();
    void ctx.resume();
    const out = ctx.createGain();
    out.connect(ctx.destination);
    const plan = planAttempt(req.rudiment, req.bpm, req.bars);
    this._click = req.click;
    this.run = {
      req,
      plan,
      ctx,
      out,
      sounds: renderSounds(ctx),
      t0: ctx.currentTime + START_LEAD_S + plan.countIn.length * plan.beatS,
      next: { countIn: 0, countInNotes: 0, clicks: 0, notes: 0 },
      heard: -Infinity,
      pendingClicks: new Map(),
      soundSchedule: [],
      hits: [],
      port: null,
      unlisten: () => undefined,
      outputMs: 0,
      output: req.audioOutput ?? 'speaker',
      outputDecided: false,
      mainNotes: plan.notes
        .filter((n) => n.kind !== 'grace')
        .map((n) => ({ t: n.t * 1000, accent: n.kind === 'accent' }))
        .sort((a, b) => a.t - b.t),
      liveHits: [],
    };
    this.listen(this.run);
    this.setPhase('counting');
    this.tick();
  }

  /** O botão Clique: liga e desliga o clique da tentativa (o som do rudimento continua). */
  setClick(enabled: boolean): void {
    if (enabled === this._click) return;
    this._click = enabled;
    const run = this.run;
    if (!run) return;
    if (!enabled) {
      for (const [source, sound] of run.pendingClicks) {
        this.stopSource(source);
        const i = run.soundSchedule.indexOf(sound);
        if (i >= 0) run.soundSchedule.splice(i, 1);
      }
      run.pendingClicks.clear();
    }
  }

  /**
   * Liga a porta da entrada à tentativa: ela converte as batidas para o relógio deste contexto e
   * recebe a agenda viva (o microfone, #298, descarta o que o próprio app tocou).
   */
  private listen(run: Running): void {
    const port = this.portFor(run.req.input);
    if (!port) return;
    run.port = port;
    run.unlisten = port.onHit((b) => {
      if (this.run === run || this.closing === run) {
        run.hits.push(b);
        this.noteDeviation(run, b);
      }
    });
    const soundSchedule: SoundSchedule = {
      get sounds() {
        return run.soundSchedule;
      },
    };
    void port.start(run.ctx, soundSchedule);
  }

  private unlisten(run: Running): void {
    run.unlisten();
    run.port?.stop();
  }

  /** Uma batida que chegou de uma porta (#294, #298), já no relógio do contexto. */
  record(hit: Hit): void {
    const run = this.run ?? this.closing;
    if (!run || this._phase === 'idle') return;
    run.hits.push(hit);
    this.noteDeviation(run, hit);
  }

  /**
   * Parar e ver: encerra antes. Na contagem só cancela (nada foi tocado) e devolve `null`.
   */
  stop(): AttemptEnd | null {
    // Esperando as últimas batidas: o fim já foi pedido.
    if (!this.run) return null;
    if (this._phase === 'counting') {
      this.cancel();
      return null;
    }
    return this.finish();
  }

  /** Cancela sem montar a tentativa (Cancelar na contagem, sair da tela). */
  cancel(): void {
    const closing = this.closing;
    if (closing) {
      this.closing = null;
      this.unlisten(closing);
      this.release(closing, 0);
      if (!this.run) this.setPhase('idle');
    }
    const run = this.run;
    if (!run) return;
    this.run = null;
    this.clearTimer();
    this.unlisten(run);
    this.release(run, 0);
    this.setView(IDLE_VIEW);
    this.setPhase('idle');
  }

  dispose(): void {
    this.cancel();
    for (const set of Object.values(this.listeners)) set.clear();
    this.stateListeners.clear();
  }

  // ---------------------------------------------------------------- laço

  private tick = (): void => {
    this.timer = null;
    const run = this.run;
    if (!run) return;
    const now = run.ctx.currentTime;
    this.schedule(run, now);
    const heard = this.audibleTime(run);

    const pos = positionAt(run.plan, heard - run.t0);
    if (pos.phase === 'end') {
      this.finish();
      return;
    }
    if (pos.phase === 'play' && this._phase === 'counting') this.setPhase('playing');
    this.setView({ ...pos, plan: run.plan });

    // Acorda na próxima casa da grade (ou antes, para agendar os sons à frente).
    const nextAt =
      pos.phase === 'count'
        ? run.t0 + (pos.countBeat + 1 - run.plan.countIn.length) * run.plan.beatS
        : run.t0 + (pos.slot + 1) * run.plan.slotS;
    const wait = Math.min(MAX_TICK_MS, Math.max(MIN_TICK_MS, (nextAt - heard) * 1000 + 1));
    this.timer = setTimeout(this.tick, wait);
  };

  /** O instante que sai no alto-falante agora (s); nunca anda para trás (a leitura oscila). */
  private audibleTime(run: Running): number {
    run.outputMs = Math.max(run.outputMs, outputDelayMs(run.ctx));
    const heard = heardTime(run.ctx, this.now());
    if (!run.outputDecided && heard >= run.t0 - run.plan.beatS) this.decideOutput(run);
    run.heard = Math.max(run.heard, heard - this.audioShiftMs(run, heard) / 1000);
    return run.heard;
  }

  /**
   * Detecta a saída do som pelo atraso de saída que o contexto declarou na contagem (adendo de
   * 19/12 da ADR 0039): fica a saída cuja calibração declarava o número mais perto, e a porta passa
   * a descontar a latência dela. Uma vez por tentativa, antes do primeiro tempo.
   */
  private decideOutput(run: Running): void {
    run.outputDecided = true;
    const profiles = run.req.outputProfiles;
    if (!profiles) return;
    const declared: Partial<Record<AudioOutput, number>> = {};
    for (const [o, p] of Object.entries(profiles) as [AudioOutput, { outputMs: number }][]) {
      declared[o] = p.outputMs;
    }
    const output = detectOutput(run.outputMs, run.output, declared);
    if (output === run.output) return;
    run.output = output;
    const calib = profiles[output];
    if (calib && run.port) run.port.latency = calib.latency;
  }

  /**
   * Som por Bluetooth: quanto o som chega depois do que o navegador declara (ms). O navegador não
   * vê parte do atraso do Bluetooth, e ele anda dentro da tentativa; as batidas mostram quanto é.
   * No alto-falante, 0.
   */
  private audioShiftMs(run: Running, heard: number): number {
    if (run.output !== 'bluetooth') return 0;
    const base = run.port?.latency?.ms ?? 0;
    const barMs = run.plan.beatS * BEATS_PER_BAR * 1000;
    const played = (heard - run.t0) * 1000;
    let rest = 0;
    if (played >= barMs) {
      const since = played - AUDIO_WINDOW_BARS * barMs;
      rest = this.liveDelay(
        run,
        run.liveHits.filter((x) => x.t >= since),
      );
    }
    return Math.max(0, Math.min(AUDIO_SHIFT_MAX_MS, base + rest));
  }

  /**
   * O atraso das batidas do trecho além da calibração (ms): a mediana dos desvios da nota mais
   * perto, no encaixe em que os toques fortes caem nas notas acentuadas (`SHIFT_MAX_SLOTS`). Sem
   * batidas bastante, 0.
   */
  private liveDelay(run: Running, recent: { t: number; force?: number }[]): number {
    const slotMs = run.plan.slotS * 1000;
    const fit = (slots: number) => {
      const deviations: number[] = [];
      const accents: number[] = [];
      const others: number[] = [];
      for (const h of recent) {
        const rel = h.t - slots * slotMs;
        const note = nearestNote(run.mainNotes, rel);
        if (!note || Math.abs(rel - note.t) > slotMs / 2) continue;
        deviations.push(rel - note.t);
        if (h.force !== undefined) (note.accent ? accents : others).push(h.force);
      }
      const contrast = accents.length && others.length ? mean(accents) - mean(others) : null;
      return { deviations, contrast };
    };
    const zero = fit(0);
    if (zero.deviations.length < AUDIO_WINDOW_MIN) return 0;
    let slots = 0;
    let best = zero;
    if (zero.contrast !== null && zero.contrast <= -SHIFT_MIN_CONTRAST) {
      for (const k of [1, -1, 2, -2].filter((x) => Math.abs(x) <= SHIFT_MAX_SLOTS)) {
        const e = fit(k);
        if (
          e.contrast !== null &&
          e.deviations.length >= AUDIO_WINDOW_MIN &&
          e.contrast >= zero.contrast + SHIFT_MIN_CONTRAST &&
          (best.contrast === null || e.contrast > best.contrast)
        ) {
          slots = k;
          best = e;
        }
      }
    }
    return slots * slotMs + median(best.deviations);
  }

  /** Som por Bluetooth: guarda a batida (ms desde o primeiro tempo) para o atraso da folha. */
  private noteDeviation(run: Running, b: Hit): void {
    if (run.output !== 'bluetooth') return;
    run.liveHits.push({
      t: b.t - run.t0 * 1000,
      ...(b.force !== undefined ? { force: b.force } : {}),
    });
  }

  private schedule(run: Running, now: number): void {
    const horizon = now + LOOKAHEAD_S;
    const queue = (
      list: PlannedSound[],
      key: keyof Running['next'],
      play: boolean,
      onFire?: (source: AudioBufferSourceNode, sound: ScheduledSound) => void,
      countIn = false,
    ) => {
      for (; run.next[key] < list.length; run.next[key]++) {
        const s = list[run.next[key]];
        if (!s) break;
        const at = run.t0 + s.t;
        if (at > horizon) break;
        if (!play || at < now - MAX_LATE_S) continue;
        const sound: ScheduledSound = {
          t: at * 1000,
          kind: s.kind,
          ...(countIn ? { countIn: true as const } : {}),
        };
        const source = this.fire(run, sound, Math.max(at, now));
        onFire?.(source, sound);
      }
    };
    queue(run.plan.countIn, 'countIn', this._click, (source, sound) => {
      run.pendingClicks.set(source, sound);
    });
    // O som do rudimento já no compasso da contagem, para entrar no ritmo (fica ligado sem o Clique).
    queue(run.plan.countInNotes, 'countInNotes', true, undefined, true);
    queue(run.plan.clicks, 'clicks', this._click, (source, sound) => {
      run.pendingClicks.set(source, sound);
    });
    queue(run.plan.notes, 'notes', true);
  }

  private fire(run: Running, sound: ScheduledSound, when: number): AudioBufferSourceNode {
    const source = run.ctx.createBufferSource();
    source.buffer = run.sounds[sound.kind];
    source.connect(run.out);
    source.onended = () => {
      run.pendingClicks.delete(source);
      source.disconnect();
    };
    source.start(when);
    run.soundSchedule.push(sound);
    return source;
  }

  private finish(): AttemptEnd | null {
    const run = this.run;
    if (!run) return null;
    this.run = null;
    this.clearTimer();
    const plan = run.plan;
    const raw = Math.max(0, run.ctx.currentTime - run.t0);
    const stopped = raw < plan.durationS - 1e-6;
    const elapsed = stopped ? raw : plan.durationS;
    const notes = notesPlayed(plan, elapsed);
    const port = run.port;
    if (port?.drain && notes >= MIN_NOTES) {
      // A porta ainda ouve as últimas batidas (o microfone, com o atraso do som): o contexto fica
      // aberto até ela entregar tudo, mas o que ainda ia soar para já em "Parar e ver".
      if (stopped) this.silence(run);
      this.closing = run;
      this.setView(IDLE_VIEW);
      this.setPhase('finishing');
      const endMs = (run.t0 + elapsed) * 1000 + (plan.slotS * 1000) / 2;
      void port.drain(endMs).then(() => {
        if (this.closing !== run) return;
        this.closing = null;
        this.complete(run, elapsed, stopped, 0);
      });
      return null;
    }
    return this.complete(run, elapsed, stopped, stopped ? 0 : CLOSE_DELAY_MS);
  }

  /** Monta a tentativa, fecha o contexto e avisa o fim. */
  private complete(
    run: Running,
    elapsed: number,
    stopped: boolean,
    closeDelayMs: number,
  ): AttemptEnd {
    this.unlisten(run);
    const plan = run.plan;
    const notes = notesPlayed(plan, elapsed);
    const playedBars = stopped ? barsPlayed(plan, elapsed) : plan.bars;
    const endMs = (run.t0 + elapsed) * 1000;
    const attempt: Attempt | null =
      notes < MIN_NOTES
        ? null
        : {
            rudiment: run.req.rudiment.n,
            bpm: run.req.bpm,
            input: run.req.input,
            requestedBars: plan.bars,
            playedBars,
            playedMs: elapsed * 1000,
            t0: run.t0 * 1000,
            ...(run.port?.latency ? { latency: run.port.latency.ms } : {}),
            output: run.output,
            ...(run.outputMs > 0 ? { outputMs: run.outputMs } : {}),
            hits: run.hits.filter((b) => b.t <= endMs + (plan.slotS * 1000) / 2),
          };
    // Parar e ver corta o que ainda ia soar; no fim natural o último som termina.
    this.release(run, closeDelayMs);
    const end: AttemptEnd = {
      attempt,
      stopped,
      notes,
      playedBars,
      requestedBars: plan.bars,
    };
    this.setView(IDLE_VIEW);
    this.setPhase('idle');
    for (const l of this.listeners.end) l(end);
    return end;
  }

  /** Para o que ainda ia soar, sem fechar o contexto. */
  private silence(run: Running): void {
    for (const source of run.pendingClicks.keys()) this.stopSource(source);
    run.pendingClicks.clear();
    run.out.gain.value = 0;
  }

  private release(run: Running, delayMs: number): void {
    const close = () => {
      run.out.disconnect();
      run.ctx.close().catch(() => undefined);
    };
    if (delayMs <= 0) {
      for (const source of run.pendingClicks.keys()) this.stopSource(source);
      close();
    } else {
      setTimeout(close, delayMs);
    }
  }

  private stopSource(source: AudioBufferSourceNode): void {
    source.onended = null;
    try {
      source.stop();
    } catch {
      // Já terminou.
    }
    source.disconnect();
  }

  private clearTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private setPhase(phase: AttemptPhase): void {
    if (phase === this._phase) return;
    const was = this.state;
    this._phase = phase;
    for (const l of this.listeners.phase) l(phase);
    const state = this.state;
    if (state !== was) for (const l of this.stateListeners) l(state);
  }

  private setView(view: AttemptView): void {
    const v = this._view;
    if (
      v.plan === view.plan &&
      v.phase === view.phase &&
      v.countBeat === view.countBeat &&
      v.slot === view.slot
    ) {
      return;
    }
    this._view = view;
    for (const l of this.listeners.view) l(view);
  }
}

function mean(v: number[]): number {
  return v.reduce((a, b) => a + b, 0) / v.length;
}

/** A nota principal mais perto de `t` (ms desde o primeiro tempo), numa lista em ordem. */
function nearestNote<T extends { t: number }>(notes: readonly T[], t: number): T | null {
  let lo = 0;
  let hi = notes.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((notes[mid]?.t ?? 0) < t) lo = mid + 1;
    else hi = mid;
  }
  let best: T | null = null;
  for (const i of [lo - 1, lo]) {
    const n = notes[i];
    if (n && (!best || Math.abs(t - n.t) < Math.abs(t - best.t))) best = n;
  }
  return best;
}

function median(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? (s[m] ?? 0) : ((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2;
}

/** O motor do app: um só, como o `player` (a tentativa é uma de cada vez). */
export const attemptEngine = new AttemptEngine();
