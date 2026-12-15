import type { Stem } from '../api/types';
import { BEATS_PER_BAR, beatSlotAt, countInPlan, type BeatGrid } from './beats';
import { ClickTrack, CLICK_OFFSET_S, COUNT_IN_LEAD_S, type ClickLevel } from './click';
import { MasterClock } from './clock';
import {
  DEFAULT_RESYNC,
  effectiveGains,
  LOOP_LOCK_STEP,
  normalizeLoop,
  resyncAction,
  shouldWrapLoop,
  type Loop,
  type ResyncConfig,
  type StemControl,
} from './mixLogic';
import { nextRampPct, type Ramp } from './ramp';
import { pctToRate } from './speed';
import { STEMS } from './stems';
import {
  FALLBACK_LATENCY_S,
  loadStretchNode,
  pitchCompensation,
  STRETCH_ONSET_DELAY_S,
  type StretchFactory,
  type StretchNode,
} from './stretch';

/**
 * Toca os 4 stems sincronizados, fora do React (ADR 0006 e 0012).
 *
 * Cada stem é um `<audio>` em streaming → `MediaElementSource → Gain → StereoPanner → destino`
 * (as mesmas leis do mixdown do backend, ADR 0010). O relógio mestre é o `AudioContext`; a cada
 * ~1 s o engine mede o desvio de cada stem em relação à mediana dos quatro e corrige quem passar
 * do limiar (velocidade levemente diferente para desvios pequenos, seek para os grandes).
 */

export type PlaybackState = 'idle' | 'loading' | 'paused' | 'playing' | 'buffering';

export interface EngineStats {
  /** Desvio de cada stem em relação à mediana dos quatro (s). */
  drift: Record<Stem, number>;
  /** Maior diferença entre dois stems (s). */
  spread: number;
  /** Relógio mestre − mediana dos stems (s). */
  clockOffset: number;
  /** Correções feitas desde o `load` (início de ajuste por velocidade e seeks). */
  rateCorrections: number;
  seekCorrections: number;
  /** Quantas vezes algum stem parou para carregar. */
  stalls: number;
}

export interface EngineEvents {
  state: PlaybackState;
  timeupdate: number;
  ended: undefined;
  error: { stem: Stem; message: string };
  stats: EngineStats;
  /** Velocidade de treino (taxa: 1 = original). */
  speed: number;
  /** O loop A–B ligado ou desligado (`null`). */
  loop: Loop | null;
  /** "Subir aos poucos" ligado (com a configuração) ou desligado (`null`) (#213). */
  ramp: Ramp | null;
  /** O clique do Treino ligou, desligou, mudou a contagem ou ganhou/perdeu as batidas (#214). */
  click: ClickSettings;
  /** A contagem de 1 compasso antes de tocar começou (`true`) ou terminou (`false`). */
  countin: boolean;
}

/** O que a tela precisa saber do clique (o volume e o mudo vivem no mix da Mixagem). */
export interface ClickSettings {
  enabled: boolean;
  /** 1 compasso de contagem antes de começar a tocar. */
  countIn: boolean;
  /** As batidas da música chegaram: sem elas o clique não toca. */
  ready: boolean;
}

type Listener<T> = (payload: T) => void;
type Listeners = { [K in keyof EngineEvents]: Set<Listener<EngineEvents[K]>> };

export interface EngineOptions {
  createContext?: () => AudioContext;
  createAudio?: () => HTMLAudioElement;
  /** Fábrica do esticador (ADR 0035); `null` = sem esticador (fica o `playbackRate` nativo). */
  createStretch?: StretchFactory;
  resync?: ResyncConfig;
  /** Intervalo do laço de controle (loop A–B, fim, `timeupdate`). */
  tickMs?: number;
  resyncMs?: number;
  timeupdateMs?: number;
}

interface Channel {
  stem: Stem;
  el: HTMLAudioElement;
  source: MediaElementAudioSourceNode;
  gain: GainNode;
  pan: StereoPannerNode;
  control: StemControl;
  /** O esticador deste stem (ADR 0035), depois que a velocidade saiu de 100% pela primeira vez. */
  stretch: StretchNode | null;
  /** Caminho nativo que some em um fade quando o esticador entra. */
  dry: GainNode | null;
  correcting: boolean;
  /** O próximo evento `pause` foi pedido pelo engine (os eventos de mídia chegam depois). */
  pausing: boolean;
  unlisten: () => void;
}

const HAVE_METADATA = 1;
const HAVE_FUTURE_DATA = 3;
/** Constante de tempo das rampas de ganho/pan (s): evita cliques ao mexer nos controles. */
const RAMP = 0.015;
/** Ao alinhar os stems depois de carregar, só faz seek em quem estiver mais longe que isso (s). */
const ALIGN_TOLERANCE = 0.03;
/** Menor folga (s) entre o gesto e o play da música na contagem. */
const COUNT_IN_MIN_FIRE_S = 0.005;
/** Quanto antes (s) o timer grosso acorda; dali até o instante certo ele confere a cada 1 ms. */
const COUNT_IN_SPIN_S = 0.02;
/** Tolerância (s) para considerar que o instante do play chegou. */
const COUNT_IN_EPSILON_S = 0.0005;
/** Fade do caminho nativo para o esticador (s). */
const STRETCH_FADE = 0.015;
/** O relógio mestre é reancorado na mediana dos stems se se afastar mais que isso (s). */
const CLOCK_TOLERANCE = 0.05;

const defaultControl = (): StemControl => ({ volume: 100, pan: 0, mute: false, solo: false });

/** `preservesPitch` com os prefixos antigos (Safari, Firefox); o padrão já é `true`. */
function setPreservesPitch(el: HTMLAudioElement, preserve = true): void {
  const media = el as HTMLAudioElement & {
    webkitPreservesPitch?: boolean;
    mozPreservesPitch?: boolean;
  };
  media.preservesPitch = preserve;
  if ('webkitPreservesPitch' in media) media.webkitPreservesPitch = preserve;
  if ('mozPreservesPitch' in media) media.mozPreservesPitch = preserve;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? (sorted[mid] ?? 0) : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

const emptyDrift = (): Record<Stem, number> => ({ vocals: 0, drums: 0, bass: 0, other: 0 });

export class AudioEngine {
  private readonly ctx: AudioContext;
  private readonly channels: Channel[];
  private readonly clock: MasterClock;
  private readonly cfg: ResyncConfig;
  private readonly tickMs: number;
  private readonly resyncMs: number;
  private readonly timeupdateMs: number;
  private readonly listeners: Listeners = {
    state: new Set(),
    timeupdate: new Set(),
    ended: new Set(),
    error: new Set(),
    stats: new Set(),
    speed: new Set(),
    click: new Set(),
    countin: new Set(),
    loop: new Set(),
    ramp: new Set(),
  };

  private _state: PlaybackState = 'idle';
  private _duration = 0;
  /** Velocidade de treino (#212): a taxa-base de todos os `<audio>`; a correção de deriva multiplica. */
  private _speed = 1;
  private _click: ClickSettings = { enabled: false, countIn: false, ready: false };
  private readonly click: ClickTrack;
  /**
   * Esticador Signalsmith (ADR 0035): `off` até a velocidade sair de 100% pela primeira vez,
   * `loading` enquanto o módulo carrega, `on` (fica até o `dispose`) ou `failed` (segue o nativo).
   */
  private stretchState: 'off' | 'loading' | 'on' | 'failed' = 'off';
  private readonly createStretch: StretchFactory;
  /** Atraso do esticador (s) que o pacote informa: o tom é agendado para essa hora na saída. */
  private stretchLatency = 0;
  /** Timer da contagem: não nulo = contando (a música ainda não começou). */
  private countTimer: ReturnType<typeof setTimeout> | null = null;
  private loop: Loop | null = null;
  /** "Subir aos poucos" (#213): a cada volta do loop a velocidade sobe um passo até o alvo. */
  private _ramp: Ramp | null = null;
  /** A última posição vista (tick, seek, play): o loop só volta ao A ao cruzar o B a partir dela. */
  private lastPosition = 0;
  private ticker: ReturnType<typeof setInterval> | null = null;
  private lastResync = 0;
  private lastTimeupdate = 0;
  private disposed = false;
  private _stats: EngineStats = {
    drift: emptyDrift(),
    spread: 0,
    clockOffset: 0,
    rateCorrections: 0,
    seekCorrections: 0,
    stalls: 0,
  };

  constructor(options: EngineOptions = {}) {
    this.ctx = (options.createContext ?? (() => new AudioContext()))();
    this.clock = new MasterClock(() => this.ctx.currentTime);
    this.createStretch = options.createStretch ?? loadStretchNode;
    this.cfg = options.resync ?? DEFAULT_RESYNC;
    this.tickMs = options.tickMs ?? 25;
    this.resyncMs = options.resyncMs ?? 1000;
    this.timeupdateMs = options.timeupdateMs ?? 250;

    // iOS: tocar mesmo com a chave de silencioso e continuar com a tela bloqueada.
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    if (nav.audioSession) nav.audioSession.type = 'playback';

    const createAudio = options.createAudio ?? (() => new Audio());
    this.channels = STEMS.map((stem) => this.createChannel(stem, createAudio()));
    this.click = new ClickTrack(this.ctx);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  // ---------------------------------------------------------------- leitura

  get state(): PlaybackState {
    return this._state;
  }

  get duration(): number {
    return this._duration;
  }

  /** Taxa de reprodução (1 = original), com o tom preservado. */
  get speed(): number {
    return this._speed;
  }

  /** O esticador está no caminho do áudio (a velocidade já saiu de 100% nesta música). */
  get stretching(): boolean {
    return this.stretchState === 'on';
  }

  /** O clique do Treino: ligado, com contagem, e se já tem as batidas (#214). */
  get clickSettings(): ClickSettings {
    return this._click;
  }

  /** Contando o compasso antes de tocar (a música ainda não começou). */
  get countingIn(): boolean {
    return this.countTimer !== null;
  }

  get stats(): EngineStats {
    return this._stats;
  }

  get contextState(): string {
    return this.ctx.state;
  }

  get baseLatency(): number {
    return this.ctx.baseLatency;
  }

  /** Posição atual (s), barata o bastante para ler a cada quadro. */
  getPosition(): number {
    return Math.min(Math.max(this.clock.position, 0), this._duration || Infinity);
  }

  getLoop(): Loop | null {
    return this.loop;
  }

  /** A rampa "subir aos poucos" ligada, ou `null`. */
  get ramp(): Ramp | null {
    return this._ramp;
  }

  on<K extends keyof EngineEvents>(event: K, listener: Listener<EngineEvents[K]>): () => void {
    const set = this.listeners[event] as Set<Listener<EngineEvents[K]>>;
    set.add(listener);
    return () => set.delete(listener);
  }

  // ---------------------------------------------------------------- carga

  /**
   * Aponta os `<audio>` para as URLs dos stems. Resolve quando todos têm metadados.
   * `duration` (dos peaks) vale até os metadados chegarem.
   */
  load(urls: Readonly<Record<Stem, string>>, duration = 0): Promise<void> {
    this.pauseElements();
    this.clock.stop();
    this.clock.seek(0);
    this.lastPosition = 0;
    this._duration = duration;
    this._stats = { ...this._stats, rateCorrections: 0, seekCorrections: 0, stalls: 0 };
    this.setState('loading');
    for (const ch of this.channels) {
      ch.el.preload = 'auto';
      ch.el.src = urls[ch.stem];
      ch.el.load();
    }
    return new Promise((resolve, reject) => {
      const check = () => {
        if (this.disposed) return;
        if (!this.channels.every((ch) => ch.el.readyState >= HAVE_METADATA)) return;
        cleanup();
        const durations = this.channels.map((ch) => ch.el.duration).filter(Number.isFinite);
        if (durations.length) this._duration = Math.max(...durations);
        if (this._state === 'loading') this.setState('paused');
        resolve();
      };
      const fail = (event: Event) => {
        cleanup();
        const ch = this.channels.find((c) => c.el === event.target);
        reject(new Error(`Não foi possível carregar o stem ${ch?.stem ?? ''}.`.trim()));
      };
      const cleanup = () => {
        for (const ch of this.channels) {
          ch.el.removeEventListener('loadedmetadata', check);
          ch.el.removeEventListener('error', fail);
        }
      };
      for (const ch of this.channels) {
        ch.el.addEventListener('loadedmetadata', check);
        ch.el.addEventListener('error', fail);
      }
      check();
    });
  }

  // ---------------------------------------------------------------- transporte

  /** Tem que ser chamado no gesto do usuário: o `resume()` e os `play()` saem daqui, síncronos. */
  play(): void {
    if (this.disposed || this._state === 'playing' || this._state === 'buffering') return;
    if (this._state === 'idle' || this._state === 'loading' || this.countingIn) return;
    void this.ctx.resume();
    if (this._click.enabled && this._click.countIn && this.click.ready) {
      this.beginCountIn();
      return;
    }
    this.startPlayback();
  }

  /** De onde a música começa: a posição atual, ou o A (ou 0) se ela já está no fim. */
  private startPosition(): number {
    const position = this.clock.position;
    return this._duration && position >= this._duration - 0.05 ? (this.loop?.a ?? 0) : position;
  }

  private startPlayback(position = this.startPosition()): void {
    this.lastPosition = position;
    this.alignTo(position, 0.01);
    this.clock.start(position);
    // Os cliques da contagem (um deles pode soar depois do play) seguem; o resto recomeça daqui.
    this.click.reset(position, undefined, true);
    this.setState('playing');
    this.playElements();
    this.startTicker();
    this.scheduleClicks(position);
  }

  pause(): void {
    if (this.countingIn) {
      this.cancelCountIn();
      return;
    }
    if (this._state !== 'playing' && this._state !== 'buffering') return;
    this.click.cancel();
    this.setState('paused');
    this.stopTicker();
    this.pauseElements();
    this.clock.stop();
    this.emit('timeupdate', this.getPosition());
  }

  toggle(): void {
    if (this.countingIn || this._state === 'playing' || this._state === 'buffering') this.pause();
    else this.play();
  }

  seek(seconds: number): void {
    if (this.disposed) return;
    const max = this._duration || Infinity;
    const position = Math.min(Math.max(seconds, 0), max);
    this.lastPosition = position;
    const passed = this.clock.position;
    this.clock.seek(position);
    this.click.reset(position, this.keepPassedClicks(passed));
    this.alignTo(position, 0);
    this.emit('timeupdate', position);
    if (this.countingIn) this.startCountIn();
  }

  /**
   * Velocidade de treino (#212, ADR 0033), em taxa (0,5–1,5): os quatro `<audio>` tocam na
   * mesma taxa com o tom preservado (time-stretch do navegador, ou o Signalsmith Stretch depois
   * que ele carrega, ADR 0035) e o relógio mestre acompanha.
   * Tocando, mede o desvio logo depois: as quatro escritas não são atômicas.
   */
  setSpeed(rate: number): void {
    if (this.disposed) return;
    const next = pctToRate(rate * 100);
    if (next === this._speed) return;
    this._speed = next;
    this.clock.setRate(next);
    // As batidas já agendadas foram contadas na velocidade de antes.
    this.click.reset(this.clock.position, this.keepPassedClicks(this.clock.position));
    for (const ch of this.channels) {
      ch.correcting = false;
      this.applyRate(ch, next);
    }
    if (next !== 1) this.engageStretch();
    if (this.countingIn) this.startCountIn();
    this.emit('speed', next);
    if (this._state === 'playing') this.resync();
  }

  // ---------------------------------------------------------------- clique (#214)

  /** As batidas reais da música (`null` tira): sem elas o clique não toca. */
  setBeats(grid: BeatGrid | null): void {
    this.click.setBeats(grid);
    if (this._state === 'playing') {
      this.click.reset(this.clock.position);
      // Já agenda a janela: um ajuste do Tempo 1 (#228) se ouve na hora, sem pausar.
      this.scheduleClicks(this.clock.position);
    }
    this.setClick({ ready: this.click.ready });
  }

  /**
   * A batida do compasso (0–3, da fase medida) que está soando, para as teclas do Treino acenderem
   * (#249); `null` parado, sem batidas ou fora delas. Barata o bastante para ler a cada quadro.
   */
  beatSlot(): number | null {
    const grid = this.click.grid;
    if (!grid || this._state !== 'playing') return null;
    return beatSlotAt(grid, this.getPosition());
  }

  setClickEnabled(enabled: boolean): void {
    if (this.disposed) return;
    if (!enabled) this.click.cancel();
    else if (this._state === 'playing') this.click.reset(this.clock.position);
    this.setClick({ enabled });
    if (enabled) this.scheduleClicks(this.clock.position);
  }

  setCountIn(countIn: boolean): void {
    this.setClick({ countIn });
  }

  /** Volume e mudo do clique (os da faixa "Clique" da Mixagem). */
  setClickLevel(level: ClickLevel): void {
    this.click.setLevel(level);
  }

  private setClick(patch: Partial<ClickSettings>): void {
    const next = { ...this._click, ...patch };
    if (
      next.enabled === this._click.enabled &&
      next.countIn === this._click.countIn &&
      next.ready === this._click.ready
    )
      return;
    this._click = next;
    this.emit('click', next);
  }

  private scheduleClicks(position: number): void {
    if (!this._click.enabled || this._state !== 'playing') return;
    this.click.schedule(position, this._speed, this.loop ? this.loop.b : null, this.audibleDelay);
  }

  private beginCountIn(): void {
    this.startCountIn();
    this.emit('countin', true);
  }

  /**
   * A contagem de 1 compasso como continuação exata do pulso (#251): 4 cliques nas batidas
   * virtuais que antecedem a próxima batida real `k` (período local, velocidade e acentos da
   * grade), e a música entra para a batida `k` cair um tempo depois do último clique. Tudo sai de
   * um instante do relógio do contexto: o clique de `k` é o mesmo que `scheduleClicks` agenda
   * depois do play (`agora + lead / taxa + atraso + CLICK_OFFSET_S`), sem vão nem clique repetido.
   * Reentrante: seek e troca de velocidade na contagem a refazem.
   */
  private startCountIn(): void {
    const grid = this.click.grid;
    if (!grid) return;
    if (this.countTimer !== null) clearTimeout(this.countTimer);
    this.click.cancel();
    let start = this.startPosition();
    let plan = countInPlan(grid, start);
    const loop = this.loop;
    if (loop && (start >= loop.b || start + plan.lead >= loop.b)) {
      // A batida seguinte já é depois do B: a música dá a volta e entra no A.
      start = loop.a;
      plan = countInPlan(grid, start);
    }
    const rate = this._speed;
    const delay = this.audibleDelay;
    const lead = plan.lead / rate;
    const period = plan.period / rate;
    const now = this.ctx.currentTime;
    // `fireAt`: quando o play sai. A música (já com o atraso do esticador) chega à posição
    // `start` em `fireAt + delay`; a batida `k` em `+ lead`; o último clique um período antes.
    const beatK = (fireAt: number) => fireAt + delay + lead + CLICK_OFFSET_S;
    const fireAt = Math.max(
      now + COUNT_IN_MIN_FIRE_S,
      now + COUNT_IN_LEAD_S + BEATS_PER_BAR * period - delay - lead - CLICK_OFFSET_S,
    );
    this.click.countIn(beatK(fireAt) - BEATS_PER_BAR * period, period, plan.accents);
    const wait = () => {
      const remaining = fireAt - this.ctx.currentTime;
      if (remaining > COUNT_IN_SPIN_S) {
        // Longe: dorme até perto (pelo relógio do contexto, que não deriva como o do timer).
        this.countTimer = setTimeout(wait, (remaining - COUNT_IN_SPIN_S) * 1000);
      } else if (remaining > COUNT_IN_EPSILON_S) {
        this.countTimer = setTimeout(wait, 1);
      } else {
        this.countTimer = null;
        this.startPlayback(start);
        this.emit('countin', false);
      }
    };
    this.countTimer = setTimeout(wait, 0);
  }

  private cancelCountIn(): void {
    if (this.countTimer === null) return;
    clearTimeout(this.countTimer);
    this.countTimer = null;
    this.click.cancel();
    this.emit('countin', false);
  }

  // ---------------------------------------------------------------- mix

  setControl(stem: Stem, patch: Partial<StemControl>): void {
    const ch = this.channel(stem);
    ch.control = { ...ch.control, ...patch };
    this.applyMix();
  }

  setMix(stems: Readonly<Record<Stem, StemControl>>): void {
    for (const ch of this.channels) ch.control = { ...stems[ch.stem] };
    this.applyMix();
  }

  getControl(stem: Stem): StemControl {
    return { ...this.channel(stem).control };
  }

  /**
   * Loop A–B; `null` em qualquer ponto (ou um intervalo inválido) desliga. Um B gravado no cursor
   * é arredondado a 0,1 s e pode cair logo atrás dele: conta como cruzar o B, e o loop volta ao A
   * no próximo tick em vez de seguir até o fim da música.
   */
  setLoop(a: number | null, b: number | null): Loop | null {
    const before = this.loop;
    this.loop = normalizeLoop(a, b, this._duration || Infinity);
    const loop = this.loop;
    if (loop && this.lastPosition >= loop.b && this.lastPosition < loop.b + LOOP_LOCK_STEP) {
      this.lastPosition = loop.b - LOOP_LOCK_STEP;
    }
    // Fora do loop não há rampa: desligar o loop desliga a rampa e mantém a velocidade de agora.
    if (!loop) this.setRamp(null);
    if (loop?.a !== before?.a || loop?.b !== before?.b) this.emit('loop', loop);
    return this.loop;
  }

  /**
   * Liga ("subir aos poucos") ou desliga a rampa (#213). Só vale com um loop ligado; sem ele
   * fica desligada. Quem liga também põe a velocidade no começo (`setSpeed`): mudar só o passo
   * ou o alvo com a rampa rodando não mexe na velocidade de agora.
   */
  setRamp(ramp: Ramp | null): void {
    const next = this.loop ? ramp : null;
    if (next === this._ramp) return;
    this._ramp = next;
    this.emit('ramp', next);
  }

  // ---------------------------------------------------------------- fim

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.countTimer !== null) clearTimeout(this.countTimer);
    this.countTimer = null;
    this.click.dispose();
    this.stopTicker();
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    for (const ch of this.channels) {
      ch.unlisten();
      ch.el.pause();
      ch.el.removeAttribute('src');
      ch.el.load();
      ch.source.disconnect();
      ch.dry?.disconnect();
      ch.stretch?.disconnect();
      ch.gain.disconnect();
      ch.pan.disconnect();
    }
    for (const set of Object.values(this.listeners)) set.clear();
    void this.ctx.close().catch(() => undefined);
  }

  /** Mede e corrige o desvio agora (o laço faz isso sozinho a cada `resyncMs`). */
  resync(): EngineStats {
    const live = this.channels.filter((ch) => !ch.el.seeking);
    if (live.length === 0) return this._stats;
    const positions = live.map((ch) => ch.el.currentTime);
    const reference = median(positions);
    const drift = emptyDrift();
    let { rateCorrections, seekCorrections } = this._stats;

    for (const ch of live) {
      const d = ch.el.currentTime - reference;
      drift[ch.stem] = d;
      if (this._state !== 'playing') continue;
      const action = resyncAction(d, ch.correcting, this.cfg);
      if (action.kind === 'rate') {
        if (!ch.correcting && action.rate !== 1) rateCorrections += 1;
        this.applyRate(ch, this._speed * action.rate);
        ch.correcting = action.rate !== 1;
      } else if (action.kind === 'seek') {
        seekCorrections += 1;
        this.applyRate(ch, this._speed);
        ch.correcting = false;
        ch.el.currentTime = reference;
      }
    }

    const clockOffset = this.clock.position - reference;
    if (this._state === 'playing' && Math.abs(clockOffset) > CLOCK_TOLERANCE) {
      this.clock.seek(reference);
      this.click.reset(reference);
    }

    this._stats = {
      ...this._stats,
      drift,
      spread: Math.max(...positions) - Math.min(...positions),
      clockOffset,
      rateCorrections,
      seekCorrections,
    };
    this.emit('stats', this._stats);
    return this._stats;
  }

  // ---------------------------------------------------------------- interno

  private createChannel(stem: Stem, el: HTMLAudioElement): Channel {
    // O tom não muda com a velocidade (o padrão dos navegadores atuais; explícito por segurança).
    setPreservesPitch(el);
    el.playbackRate = this._speed;
    const source = this.ctx.createMediaElementSource(el);
    const gain = this.ctx.createGain();
    const pan = this.ctx.createStereoPanner();
    source.connect(gain);
    gain.connect(pan);
    pan.connect(this.ctx.destination);
    const ch: Channel = {
      stem,
      el,
      source,
      gain,
      pan,
      control: defaultControl(),
      stretch: null,
      dry: null,
      correcting: false,
      pausing: false,
      unlisten: () => undefined,
    };

    const onWaiting = () => {
      // Um seek também dispara `waiting`: pausa igual, mas só conta como travada se não for seek.
      this.onStall(!el.seeking);
    };
    const onReady = () => {
      this.onElementReady();
    };
    const onEnded = () => {
      this.onElementEnded();
    };
    const onPause = () => {
      if (ch.pausing) {
        ch.pausing = false;
        return;
      }
      // Pausa que não veio do engine (perda de foco de áudio, fone desconectado).
      if (this._state === 'playing' && !el.ended) this.pause();
    };
    const onError = () => {
      this.emit('error', { stem, message: el.error?.message || 'Falha ao tocar o stem.' });
    };
    // O `timeupdate` do `<audio>` continua com a aba em segundo plano, onde os timers são
    // estrangulados: garante o loop A–B e o fim com a tela bloqueada.
    const onTime = () => {
      if (this._state === 'playing') this.tick();
    };
    const events: [string, () => void][] = [
      ['waiting', onWaiting],
      ['canplay', onReady],
      ['canplaythrough', onReady],
      ['ended', onEnded],
      ['pause', onPause],
      ['error', onError],
    ];
    if (stem === STEMS[0]) events.push(['timeupdate', onTime]);
    for (const [name, fn] of events) el.addEventListener(name, fn);
    ch.unlisten = () => {
      for (const [name, fn] of events) el.removeEventListener(name, fn);
    };
    return ch;
  }

  private channel(stem: Stem): Channel {
    const ch = this.channels.find((c) => c.stem === stem);
    if (!ch) throw new Error(`Stem desconhecido: ${stem}`);
    return ch;
  }

  private applyMix(): void {
    const controls = Object.fromEntries(this.channels.map((ch) => [ch.stem, ch.control])) as Record<
      Stem,
      StemControl
    >;
    const gains = effectiveGains(controls);
    const now = this.ctx.currentTime;
    for (const ch of this.channels) {
      ch.gain.gain.setTargetAtTime(gains[ch.stem], now, RAMP);
      ch.pan.pan.setTargetAtTime(Math.min(Math.max(ch.control.pan, -1), 1), now, RAMP);
    }
  }

  /**
   * Único lugar que escreve a taxa do `<audio>`. Com o esticador no caminho o elemento toca sem
   * preservar o tom (a taxa sobe o tom) e o esticador desfaz isso em semitons, na hora em que
   * essa taxa chega à saída (`+ stretchLatency`): os ajustes de deriva (±2%) e cada degrau da
   * rampa não mexem no tom de ninguém (ADR 0035).
   */
  private applyRate(ch: Channel, rate: number): void {
    ch.el.playbackRate = rate;
    ch.stretch?.schedule({
      active: true,
      semitones: pitchCompensation(rate),
      output: this.ctx.currentTime + this.stretchLatency,
    });
  }

  /** Primeira vez fora de 100%: carrega o esticador (um por stem). Falhou? Fica o nativo. */
  private engageStretch(): void {
    if (this.stretchState !== 'off') return;
    this.stretchState = 'loading';
    const make = this.createStretch;
    void (async () => {
      const nodes: (StretchNode | null)[] = [];
      try {
        for (let i = 0; i < this.channels.length; i += 1) {
          const node = await make(this.ctx);
          nodes.push(node);
          if (!node) break; // sem AudioWorklet (ou falhou): nenhum dos outros adianta
        }
        const ready = nodes.filter((n): n is StretchNode => n !== null);
        if (this.disposed || ready.length !== this.channels.length) {
          for (const node of ready) node.disconnect();
          if (!this.disposed) this.stretchState = 'failed';
          return;
        }
        const latency = await ready[0]?.latency().catch(() => FALLBACK_LATENCY_S);
        if (this.isDisposed()) {
          for (const node of ready) node.disconnect();
          return;
        }
        this.attachStretch(ready, latency ?? FALLBACK_LATENCY_S);
      } catch {
        for (const node of nodes) node?.disconnect();
        if (!this.disposed) this.stretchState = 'failed';
      }
    })();
  }

  /** Atraso (s) entre o `<audio>` e o ataque que se ouve: 0 no caminho nativo. */
  private get audibleDelay(): number {
    return this.stretchState === 'on' ? STRETCH_ONSET_DELAY_S : 0;
  }

  /**
   * Com o esticador, o clique de uma batida que o relógio já cruzou sai `audibleDelay` depois:
   * um seek (a volta do loop) ou uma troca de velocidade não pode matar esses cliques.
   */
  private keepPassedClicks(passed: number): number | undefined {
    return this.stretchState === 'on' ? passed : undefined;
  }

  /** Lido depois de `await`s: o TS não sabe que o `dispose` pode ter rodado no meio. */
  private isDisposed(): boolean {
    return this.disposed;
  }

  /** Troca o caminho nativo pelo esticador num passo só (síncrono, sem grafo pela metade). */
  private attachStretch(nodes: StretchNode[], latency: number): void {
    this.stretchLatency = latency;
    this.stretchState = 'on';
    const now = this.ctx.currentTime;
    this.channels.forEach((ch, i) => {
      const node = nodes[i];
      if (!node) return;
      const dry = this.ctx.createGain();
      ch.source.disconnect();
      ch.source.connect(dry);
      dry.connect(ch.gain);
      ch.source.connect(node);
      node.connect(ch.gain);
      // O caminho nativo some em um fade curto; o esticador só fala `latency` depois.
      dry.gain.setValueAtTime(1, now);
      dry.gain.linearRampToValueAtTime(0, now + STRETCH_FADE);
      setTimeout(() => {
        dry.disconnect();
      }, 250);
      ch.stretch = node;
      ch.dry = dry;
      setPreservesPitch(ch.el, false);
      this.applyRate(ch, ch.el.playbackRate);
    });
    // As batidas já agendadas não levavam o atraso do esticador em conta.
    if (this._state === 'playing') {
      this.click.reset(this.clock.position, this.keepPassedClicks(this.clock.position));
      this.scheduleClicks(this.clock.position);
    }
  }

  private alignTo(position: number, tolerance: number): void {
    for (const ch of this.channels) {
      this.applyRate(ch, this._speed);
      ch.correcting = false;
      if (Math.abs(ch.el.currentTime - position) > tolerance) ch.el.currentTime = position;
    }
  }

  private playElements(): void {
    for (const ch of this.channels) {
      ch.el.play().catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        this.pause();
        const message =
          error instanceof DOMException && error.name === 'NotAllowedError'
            ? 'O navegador bloqueou o áudio. Toque em play de novo.'
            : 'Falha ao tocar o stem.';
        this.emit('error', { stem: ch.stem, message });
      });
    }
  }

  private pauseElements(): void {
    for (const ch of this.channels) {
      this.applyRate(ch, this._speed);
      ch.correcting = false;
      if (!ch.el.paused) {
        ch.pausing = true;
        ch.el.pause();
      }
    }
  }

  /** Algum stem parou para carregar: pausa todos até todos terem dados. */
  private onStall(network: boolean): void {
    if (this._state !== 'playing') return;
    this.click.cancel();
    if (network) this._stats = { ...this._stats, stalls: this._stats.stalls + 1 };
    this.setState('buffering');
    this.pauseElements();
    this.clock.stop();
  }

  private onElementReady(): void {
    if (this._state !== 'buffering') return;
    if (!this.channels.every((ch) => ch.el.readyState >= HAVE_FUTURE_DATA)) return;
    // Recomeça de onde o mais atrasado parou: voltar os outros usa dados já baixados.
    const position = Math.min(...this.channels.map((ch) => ch.el.currentTime));
    this.alignTo(position, ALIGN_TOLERANCE);
    this.clock.start(position);
    this.click.reset(position);
    this.setState('playing');
    this.playElements();
  }

  private onElementEnded(): void {
    if (this._state !== 'playing') return;
    if (!this.channels.some((ch) => ch.el.ended)) return;
    // Um stem um pouco mais curto (ou o relógio um pouco atrás) chega ao fim antes do B.
    if (this.loop) {
      this.seek(this.loop.a);
      this.playElements();
      return;
    }
    this.finish();
  }

  private finish(): void {
    this.click.cancel();
    this.setState('paused');
    this.stopTicker();
    this.pauseElements();
    this.clock.stop();
    if (this._duration) this.clock.seek(this._duration);
    this.emit('timeupdate', this.getPosition());
    this.emit('ended', undefined);
  }

  private readonly onVisibilityChange = () => {
    if (document.visibilityState !== 'visible') return;
    if (this._state !== 'playing' && this._state !== 'buffering') return;
    // iOS/Android podem suspender o contexto com a tela bloqueada.
    if (this.ctx.state !== 'running') void this.ctx.resume();
    if (this._state === 'playing' && this.channels.every((ch) => ch.el.paused)) {
      this.pause();
      return;
    }
    this.resync();
  };

  /**
   * Uma volta do loop terminou: sobe um passo da rampa (#213). Depois do seek, para a troca de
   * taxa acontecer já no A: o relógio reancora na posição nova e nada pula. Chegando ao alvo
   * (o original, #249), a rampa acaba e o loop segue na velocidade de chegada.
   */
  private climb(): void {
    const ramp = this._ramp;
    if (!ramp) return;
    const next = nextRampPct(this._speed * 100, ramp);
    if (next === null) return;
    this.setSpeed(next / 100);
    if (nextRampPct(this._speed * 100, ramp) === null) this.setRamp(null);
  }

  private startTicker(): void {
    this.stopTicker();
    this.lastResync = performance.now();
    this.ticker = setInterval(() => {
      this.tick();
    }, this.tickMs);
  }

  private stopTicker(): void {
    if (this.ticker !== null) clearInterval(this.ticker);
    this.ticker = null;
  }

  private tick(): void {
    if (this._state !== 'playing') return;
    const position = this.clock.position;
    const previous = this.lastPosition;
    this.lastPosition = position;
    if (shouldWrapLoop(previous, position, this.loop) && this.loop) {
      this.seek(this.loop.a);
      this.climb();
      return;
    }
    if (this._duration && position >= this._duration) {
      // Com o loop ligado e o cursor depois do B, o fim da música dá a volta e entra no trecho.
      if (this.loop) {
        this.seek(this.loop.a);
        this.playElements();
      } else this.finish();
      return;
    }
    this.scheduleClicks(position);
    const now = performance.now();
    if (now - this.lastTimeupdate >= this.timeupdateMs) {
      this.lastTimeupdate = now;
      this.emit('timeupdate', position);
    }
    if (now - this.lastResync >= this.resyncMs) {
      this.lastResync = now;
      this.resync();
    }
  }

  private setState(state: PlaybackState): void {
    if (state === this._state) return;
    this._state = state;
    this.emit('state', state);
  }

  private emit<K extends keyof EngineEvents>(event: K, payload: EngineEvents[K]): void {
    for (const listener of this.listeners[event] as Set<Listener<EngineEvents[K]>>)
      listener(payload);
  }
}
