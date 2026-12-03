import { LED_COUNT, LED_GRID, coverSeed, decodeCover, litCount, litRanks } from '../../ui/ledGrid';
import { STEMS } from '../../audio/stems';
import { chase } from '../../ui/chase';
import {
  DEFAULT_PALETTE,
  FAIL_FINAL,
  FAIL_PERIOD,
  FAIL_SETTLE,
  SEQ_TICKS,
  TICK_MS,
  blank,
  breakdownFrame,
  downloadDefect,
  downloadFrame,
  fade,
  readTrackPalette,
  scatter,
  separatingFrame,
  separationDefect,
  sequencerFrame,
  sequencerPattern,
  shutdownFrame,
  signalFrame,
  textSeed,
  type Frame,
  type Note,
  type TrackPalette,
} from '../../ui/panelFrames';
import { TAPE_OFF_TICKS, tapeFrame, type TapeInput } from '../../ui/tapeFrames';
import {
  ledLayout,
  ledRect,
  readPalette,
  rgbString,
  waveColumns,
  type LedLayout,
  type LedPalette,
  type StemPeaksMap,
  type WaveCell,
} from '../../ui/waveGrid';
import { DOWNLOAD_PHASES, songPosition, type TrackPhase } from './trackState';

/** O que a tela passa para a cena (dados do servidor, nunca estado de animação). */
export interface SceneData {
  phase: TrackPhase;
  /** Progresso da etapa (0–100), ou onde parou. */
  progress: number;
  failAt: 'downloading' | 'separating' | null;
  /** Posição na fila (1 = a próxima: o sequenciador ganha o baixo). */
  position: number | null;
  /** Id da sessão: semeia o padrão da fila. */
  seed: string;
  /** Ícone 16×16 (base64) da capa. */
  cover: string | null;
  /** Peaks do áudio baixado (a forma da fita). */
  energy: readonly number[] | null;
  /** Peaks dos stems já gravados (na pronta, os 4). */
  stems: StemPeaksMap | null;
}

/** Durações das passagens (ms), as do painel. */
export const ENTER_MS = 1500;
export const RESOLVE_MS = 1600;
export const REPAIR_MS = 600;
/** "Reduzir movimento": as passagens viram um fade de `--dur-fade`. */
export const FADE_MS = 120;

type Stage = 'queue' | 'download' | 'separation' | 'ready' | 'end';

const stageOf = (phase: TrackPhase): Stage =>
  phase === 'queued'
    ? 'queue'
    : DOWNLOAD_PHASES.includes(phase)
      ? 'download'
      : phase === 'separating'
        ? 'separation'
        : phase === 'ready'
          ? 'ready'
          : 'end';

interface Transition {
  kind: 'enter' | 'resolve' | 'repair' | 'fade';
  start: number;
  duration: number;
  from: Frame | null;
  fromTape: Frame | null;
}

interface TapeTarget {
  canvas: HTMLCanvasElement;
  rows: number;
  cell: number;
  layout: LedLayout | null;
  dpr: number;
  width: number;
  height: number;
  shape: WaveCell[][] | null;
  shapeKey: unknown[];
  colors: LedPalette;
  observer?: ResizeObserver;
}

export interface SceneOptions {
  now?: () => number;
  still?: boolean;
}

/**
 * A cena da tela de acompanhamento (ADR 0026, PR 3 da #129): anima a capa grande, a fita e a %
 * fora do React, como o `LedCover` e o `door`. O React só passa `update(dados)` quando o job
 * muda; a cena descobre a passagem comparando a fase anterior (só anima o que viu acontecer:
 * abrir uma música já com falha mostra o estado final, sem replay).
 *
 * O relógio é um `setTimeout` de 100 ms (200 ms no sequenciador e na separação) e **só roda
 * enquanto algo anima**: parado na pronta, com "reduzir movimento" e com a aba em segundo plano.
 * Ao voltar para a aba, tudo pula para o estado atual.
 */
export class TrackScene {
  private data: SceneData | null = null;
  private pattern: Note[] = [];
  private patternSeed = '';
  private pixels: Uint8Array | null = null;
  private ranks: Uint16Array = litRanks(0);
  private coverKey: string | null | undefined;
  /** O valor mostrado (0–1) da etapa: persegue o real sem pular. */
  private shown = 0;
  private last = 0;
  private readonly origin: number;
  private transition: Transition | null = null;
  /** Quando a falha ou o cancelamento aconteceu com a tela aberta; `null` = já estava assim. */
  private endStart: number | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private still: boolean;
  private hidden = typeof document !== 'undefined' && document.hidden;
  private readonly now: () => number;
  private palette: TrackPalette = DEFAULT_PALETTE;
  private panel: HTMLCanvasElement | null = null;
  private tape: TapeTarget | null = null;
  private pct: HTMLElement | null = null;
  private lastPanel: Frame | null = null;
  private lastTape: Frame | null = null;
  private active = false;

  constructor({ now = () => performance.now(), still = false }: SceneOptions = {}) {
    this.now = now;
    this.still = still;
    this.origin = now();
    this.last = this.origin;
  }

  /** Liga a cena (ao montar a tela): ouve a aba e retoma o relógio, se algo anima. */
  start(): void {
    if (this.active) return;
    this.active = true;
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibility);
      this.hidden = document.hidden;
    }
    this.snap();
    this.paint();
    this.schedule();
  }

  /** Desliga a cena (ao desmontar): para o relógio e solta os observadores. */
  stop(): void {
    this.active = false;
    this.clear();
    if (typeof document !== 'undefined')
      document.removeEventListener('visibilitychange', this.onVisibility);
  }

  // --- Ligações com o DOM ----------------------------------------------------------------

  setPanel(canvas: HTMLCanvasElement | null): void {
    this.panel = canvas;
    if (canvas) this.palette = readTrackPalette(getComputedStyle(canvas));
    this.paint();
  }

  setTape(canvas: HTMLCanvasElement | null, rows: number, cell: number): void {
    this.tape?.observer?.disconnect();
    this.tape = null;
    if (!canvas) return;
    const style = getComputedStyle(canvas);
    this.palette = readTrackPalette(style);
    const target: TapeTarget = {
      canvas,
      rows,
      cell,
      layout: null,
      dpr: 1,
      width: 0,
      height: 0,
      shape: null,
      shapeKey: [],
      colors: readPalette(style),
    };
    if (typeof ResizeObserver !== 'undefined') {
      target.observer = new ResizeObserver(() => {
        const rect = canvas.getBoundingClientRect();
        if (rect.width === target.width && rect.height === target.height) return;
        target.layout = null;
        this.paint();
      });
      target.observer.observe(canvas);
    }
    this.tape = target;
    this.paint();
  }

  setPercent(el: HTMLElement | null): void {
    this.pct = el;
    this.paint();
  }

  setStill(still: boolean): void {
    if (still === this.still) return;
    this.still = still;
    if (still) this.snap();
    this.paint();
    this.schedule();
  }

  /** O relógio está ligado (para os testes e para conferir que a cena para quando nada anima). */
  get running(): boolean {
    return this.timer !== null;
  }

  // --- Dados -----------------------------------------------------------------------------

  update(data: SceneData): void {
    const before = this.data;
    this.data = data;
    if (data.seed !== this.patternSeed) {
      this.patternSeed = data.seed;
      this.pattern = sequencerPattern(textSeed(data.seed));
    }
    if (data.cover !== this.coverKey) {
      this.coverKey = data.cover;
      this.pixels = decodeCover(data.cover);
      this.ranks = litRanks(data.cover ? coverSeed(data.cover) : 0);
    }
    const now = this.now();
    if (!before) {
      // Abrir a tela: tudo já no estado atual, sem replay.
      this.shown = this.target();
      this.last = now;
    } else if (before.phase !== data.phase) {
      this.onPhase(before.phase, data.phase, now);
    }
    this.paint(now);
    this.schedule();
  }

  private onPhase(from: TrackPhase, to: TrackPhase, now: number): void {
    const a = stageOf(from);
    const b = stageOf(to);
    if (b !== 'end') this.endStart = null;
    if (b === 'end') {
      // A falha mostra onde parou (o valor real); a cancelada conta até 0 a partir do mostrado.
      if (to === 'failed') this.shown = this.target();
      this.endStart = this.still ? null : now;
      this.transition = null;
      return;
    }
    if (a === b) return;
    if (b !== 'ready') this.shown = 0;
    if (this.still) {
      this.transition = {
        kind: 'fade',
        start: now,
        duration: FADE_MS,
        from: this.lastPanel,
        fromTape: this.lastTape,
      };
      return;
    }
    const kind: Transition['kind'] | null =
      a === 'queue' && b === 'download'
        ? 'enter'
        : a === 'download' && b === 'separation'
          ? 'resolve'
          : b === 'ready'
            ? null
            : 'repair';
    this.transition = kind
      ? {
          kind,
          start: now,
          duration: kind === 'enter' ? ENTER_MS : kind === 'resolve' ? RESOLVE_MS : REPAIR_MS,
          from: this.lastPanel,
          fromTape: this.lastTape,
        }
      : null;
  }

  /** O valor real (0–1) que o mostrado persegue. */
  private target(): number {
    const data = this.data;
    if (!data) return 0;
    switch (data.phase) {
      case 'queued':
      case 'connecting':
        return 0;
      case 'cover':
      case 'ready':
        return 1;
      case 'cancelled':
        return 0;
      default:
        return Math.min(1, Math.max(0, data.progress / 100));
    }
  }

  // --- Relógio ---------------------------------------------------------------------------

  private onVisibility = () => {
    this.hidden = document.hidden;
    if (this.hidden) {
      this.clear();
      return;
    }
    // Volta para a aba: o estado atual, sem replay do que passou.
    this.snap();
    this.paint();
    this.schedule();
  };

  /** Pula as passagens e a suavização para o estado atual. */
  private snap(): void {
    this.transition = null;
    this.shown = this.target();
    this.last = this.now();
    if (this.endStart !== null) this.endStart = -Infinity;
  }

  private clear(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  /** Daqui a quanto (ms) o quadro muda; `null` = parado. */
  private nextDelay(now: number): number | null {
    const data = this.data;
    if (!data || this.hidden || !this.active) return null;
    if (this.transition) return this.still ? FADE_MS / 4 : TICK_MS;
    if (Math.abs(this.shown - this.target()) > 1e-6 && !this.holding()) return TICK_MS;
    if (this.still) return null;
    switch (data.phase) {
      case 'queued':
        return TICK_MS * SEQ_TICKS;
      case 'separating':
        return TICK_MS * 2;
      case 'connecting':
      case 'downloading':
      case 'cover':
        return TICK_MS;
      case 'ready':
        return null;
      case 'cancelled':
        return this.endTicks(now) < TAPE_OFF_TICKS ? TICK_MS : null;
      case 'failed': {
        const f = this.endTicks(now);
        if (f <= FAIL_SETTLE + 1) return TICK_MS;
        // Assentada: só acorda nas bordas da piscada da rachadura (a cada ~3 s).
        const phase = f % FAIL_PERIOD;
        const ticks = phase < 2 ? 2 - phase : FAIL_PERIOD - phase;
        return Math.max(TICK_MS, ticks * TICK_MS);
      }
    }
  }

  private schedule(): void {
    this.clear();
    const delay = this.nextDelay(this.now());
    if (delay === null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.paint();
      this.schedule();
    }, delay);
  }

  /** A suavização espera a passagem para a separação acabar ("só depois o % anda"). */
  private holding(): boolean {
    return this.transition?.kind === 'resolve';
  }

  // --- Quadros ---------------------------------------------------------------------------

  /** Tiques desde a falha ou o cancelamento (o estado final, se já estava assim). */
  private endTicks(now: number): number {
    if (this.still) return this.data?.phase === 'failed' ? FAIL_FINAL : 99;
    if (this.endStart === null || this.endStart === -Infinity) {
      // Já estava assim (ou voltou da aba): o final, com a piscada da rachadura no tempo da tela.
      return this.data?.phase === 'failed' ? FAIL_FINAL + (now - this.origin) / TICK_MS : 99;
    }
    return (now - this.endStart) / TICK_MS;
  }

  private advance(now: number): void {
    const dt = now - this.last;
    this.last = now;
    if (this.transition && now - this.transition.start >= this.transition.duration)
      this.transition = null;
    // Com "reduzir movimento", a % e as linhas trocam direto (como o `LedCover`).
    if (this.still) this.shown = this.target();
    else if (!this.holding()) this.shown = chase(this.shown, this.target(), dt);
  }

  private amp(tick: number): number {
    const energy = this.data?.energy;
    if (!energy?.length) return 0.5;
    const max = Math.max(0, ...energy);
    if (max <= 0) return 0.5;
    const pos = songPosition(this.shown * 100);
    const value = (energy[Math.min(energy.length - 1, Math.floor(pos * energy.length))] ?? 0) / max;
    const tremor = this.still ? 1 : 0.85 + 0.3 * Math.abs(Math.sin(tick * 1.7));
    return Math.min(1, value * tremor);
  }

  /** O quadro do painel na fase atual (sem a passagem). */
  private phaseFrame(tick: number, now: number): Frame {
    const data = this.data;
    const palette = this.palette;
    if (!data) return blank(palette);
    const { pixels, ranks, still } = this;
    const stop = Math.min(1, Math.max(0, data.progress / 100));
    switch (data.phase) {
      case 'queued':
        return sequencerFrame({
          pattern: this.pattern,
          tick,
          next: (data.position ?? 2) <= 1,
          still,
          palette,
        });
      case 'connecting':
        return downloadFrame({ moment: 'connecting', rows: 0, tick, still, palette });
      case 'downloading':
      case 'cover':
        return downloadFrame({
          moment: data.phase === 'cover' ? 'cover' : 'arriving',
          rows: this.shown * LED_GRID,
          tick,
          still,
          palette,
        });
      case 'separating':
        return separatingFrame({
          pixels,
          ranks,
          lit: litCount(this.shown),
          amp: this.amp(tick),
          glow: !still,
          palette,
        });
      case 'ready':
        return separatingFrame({ pixels, ranks, lit: LED_COUNT, amp: 0, glow: false, palette });
      case 'failed':
      case 'cancelled': {
        // Onde parou desconhecido (`null`): a capa cinza, sem o sinal do download.
        const separating = data.failAt !== 'downloading';
        const rowsLit = Math.max(1, Math.ceil(stop * LED_GRID));
        const lit = data.failAt === null ? 0 : litCount(stop);
        const base = separating
          ? separatingFrame({ pixels, ranks, lit, amp: 0, glow: false, palette })
          : downloadFrame({
              moment: 'arriving',
              rows: rowsLit,
              tick: 0,
              still: true,
              plain: true,
              palette,
            });
        const f = this.endTicks(now);
        if (data.phase === 'cancelled')
          return shutdownFrame({ base, pixels: separating ? pixels : null, f, palette });
        const defect = separating ? separationDefect(ranks, lit) : downloadDefect(rowsLit);
        return breakdownFrame({ base, defect, f, palette });
      }
    }
  }

  /** O quadro do painel agora (com a passagem, se houver). */
  panelFrame(now = this.now()): Frame {
    const tick = (now - this.origin) / TICK_MS;
    const to = this.phaseFrame(tick, now);
    const tr = this.transition;
    if (!tr) return to;
    const t = Math.min(1, (now - tr.start) / tr.duration);
    const palette = this.palette;
    switch (tr.kind) {
      case 'fade':
        return tr.from ? fade(tr.from, to, t) : to;
      case 'enter': {
        const seq = sequencerFrame({
          pattern: this.pattern,
          tick,
          next: true,
          fade: t,
          palette,
        });
        return scatter({ from: seq, to, t, flash: 18, amount: 0.35, palette });
      }
      case 'resolve':
        return scatter({ from: signalFrame(), to, t, flash: 22, amount: 0.45, palette });
      case 'repair':
        return tr.from ? scatter({ from: tr.from, to, t, flash: 6, amount: 0.3, palette }) : to;
    }
  }

  /** A fita agora, para um tamanho (colunas × linhas) e a forma da música. */
  tapeFrame(cols: number, rows: number, shape: WaveCell[][] | null, now = this.now()): Frame {
    const data = this.data;
    const tick = (now - this.origin) / TICK_MS;
    const palette = this.palette;
    const stems = this.tape?.colors.stems ?? readPalette({ getPropertyValue: () => '' }).stems;
    const base: Omit<TapeInput, 'stage'> = {
      cols,
      rows,
      shape,
      down: 0,
      sep: 0,
      resolve: 1,
      tick,
      amp: 0.5,
      still: this.still,
      palette,
      stems,
    };
    if (!data) return tapeFrame({ ...base, stage: 'queued' });
    const stop = Math.min(1, Math.max(0, data.progress / 100));
    const tr = this.transition;
    let frame: Frame;
    switch (data.phase) {
      case 'queued':
        frame = tapeFrame({ ...base, stage: 'queued' });
        break;
      case 'connecting':
      case 'downloading':
      case 'cover':
        frame = tapeFrame({
          ...base,
          stage: 'download',
          moment:
            data.phase === 'connecting'
              ? 'connecting'
              : data.phase === 'cover'
                ? 'cover'
                : 'arriving',
          down: data.phase === 'cover' ? 1 : this.shown,
        });
        break;
      case 'separating':
        frame = tapeFrame({
          ...base,
          stage: 'separation',
          sep: songPosition(this.shown * 100),
          resolve: tr?.kind === 'resolve' ? Math.min(1, (now - tr.start) / tr.duration) : 1,
          amp: this.amp(tick),
        });
        break;
      case 'ready':
        frame = tapeFrame({ ...base, stage: 'ready' });
        break;
      case 'failed':
      case 'cancelled': {
        const f = this.endTicks(now);
        const separating = data.failAt !== 'downloading';
        frame = tapeFrame({
          ...base,
          stage: separating ? 'separation' : 'download',
          moment: 'arriving',
          down: separating ? 1 : stop,
          sep: data.failAt === 'separating' ? songPosition(data.progress) : 0,
          failed: data.phase === 'failed' ? f : null,
          cancelled: data.phase === 'cancelled' ? f : null,
        });
        break;
      }
    }
    if (tr?.kind === 'fade' && tr.fromTape && tr.fromTape.length === frame.length)
      return fade(tr.fromTape, frame, Math.min(1, (now - tr.start) / tr.duration));
    return frame;
  }

  /** A % na tela: segue o valor mostrado (nada pula); vazia na fila, conectando e pronta. */
  percent(): string {
    const phase = this.data?.phase;
    if (!phase || phase === 'queued' || phase === 'connecting' || phase === 'ready') return '';
    return `${String(Math.round(this.shown * 100))}%`;
  }

  // --- Desenho ---------------------------------------------------------------------------

  private paint(now = this.now()): void {
    this.advance(now);
    if (this.pct) {
      const text = this.percent();
      if (this.pct.textContent !== text) this.pct.textContent = text;
    }
    const panelContext = this.panel?.getContext('2d');
    if (panelContext) {
      const frame = this.panelFrame(now);
      this.lastPanel = frame;
      frame.forEach((color, cell) => {
        panelContext.fillStyle = rgbString(color);
        panelContext.fillRect(cell % LED_GRID, Math.floor(cell / LED_GRID), 1, 1);
      });
    } else {
      this.lastPanel = this.panelFrame(now);
    }
    this.paintTape(now);
  }

  private paintTape(now: number): void {
    const tape = this.tape;
    const ctx = tape?.canvas.getContext('2d');
    if (!tape || !ctx) return;
    const { canvas } = tape;
    if (!tape.layout) {
      const { width, height } = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      tape.width = width;
      tape.height = height;
      tape.dpr = dpr;
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      tape.layout = ledLayout(width, height, { cell: tape.cell, rows: tape.rows });
      tape.shapeKey = [];
    }
    const layout = tape.layout;
    const key = [layout.cols, layout.rows, this.data?.energy, this.data?.stems, this.data?.phase];
    if (key.some((value, i) => value !== tape.shapeKey[i])) {
      tape.shapeKey = key;
      tape.shape = shapeFor(this.data, layout.cols, layout.rows);
    }
    const frame = this.tapeFrame(layout.cols, layout.rows, tape.shape, now);
    this.lastTape = frame;
    ctx.fillStyle = rgbString(tape.colors.back);
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (let row = 0; row < layout.rows; row++)
      for (let c = 0; c < layout.cols; c++) {
        const { x, y, size } = ledRect(layout, c, row, tape.dpr);
        ctx.fillStyle = rgbString(frame[row * layout.cols + c] ?? this.palette.off);
        ctx.fillRect(x, y, size, size);
      }
  }
}

/**
 * A forma da fita: a do `LedWave` em pilha (a energia de origem e os stems já gravados). Na pronta,
 * só os stems, como a onda do visor do mixer: a passagem Pronta → mixer troca uma pela outra
 * e as duas têm que ter o mesmo desenho (sem a energia, a altura é a soma dos stems).
 */
export function shapeFor(
  data: (Pick<SceneData, 'energy' | 'stems'> & { phase?: SceneData['phase'] }) | null,
  cols: number,
  rows: number,
): WaveCell[][] | null {
  const stems = data?.stems ?? null;
  const hasStems = !!stems && Object.values(stems).some((peaks) => peaks.length > 0);
  // Só com os 4: com parte deles, a forma da pilha parcial mudaria quando o resto chegasse.
  const ready =
    data?.phase === 'ready' && !!stems && STEMS.every((s) => (stems[s]?.length ?? 0) > 0);
  const energy = !ready && data?.energy?.length ? data.energy : null;
  if (!energy && !hasStems) return null;
  return waveColumns({ mode: 'stack', peaks: stems, energy }, cols, rows);
}
