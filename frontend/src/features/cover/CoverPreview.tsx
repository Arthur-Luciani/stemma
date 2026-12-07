import { useEffect, useMemo, useRef } from 'react';

import { PANEL_COUNT, PANEL_GRID } from '../../ui/ledGrid';
import {
  AREA,
  DEFAULT_PALETTE,
  TICK_MS,
  blank,
  fade,
  readTrackPalette,
  scatter,
  type Frame,
  type TrackPalette,
} from '../../ui/panelFrames';
import { cx } from '../../ui/cx';
import { REDUCED_MOTION_QUERY, useMediaQuery } from '../../ui/useMediaQuery';
import { parseColor } from '../../ui/waveGrid';
import styles from './CoverPreview.module.css';
import {
  DEFAULT_STEMS,
  STEM_TOKENS,
  coverFrame,
  rollFrame,
  searchFrame,
  type StemColors,
} from './previewFrames';

/** Cada LED vira um quadrado de 7px com 1px de folga no canvas (como o `LedPanel`). */
const CELL = 8;
/** A troca LED a LED de uma capa pela outra (e o acender ao abrir). */
export const SWAP_MS = 560;
/** Com "reduzir movimento": um fade curto (`--dur-fade`). */
export const SWAP_REDUCED_MS = 120;

export type PreviewBusy = 'search' | 'roll' | null;

interface Scene {
  shown: Frame | null;
  from: Frame | null;
  to: Frame | null;
  start: number;
  busy: PreviewBusy;
  reduced: boolean;
  palette: TrackPalette;
  stems: StemColors;
  frame: number;
  origin: number;
}

/**
 * A prévia grande do Trocar capa: painel de LED 48×48 que **acende** ao abrir, **troca LED a LED**
 * quando a escolha muda (o `scatter` do acompanhamento), **varre** enquanto as opções chegam e
 * **rola os stems** enquanto o sorteio novo chega. Desenha fora do React, num
 * `requestAnimationFrame` que só roda enquanto algo anima; com "reduzir movimento", fade curto e
 * nada em loop. Decorativa: o nome da capa vai em texto ao lado.
 */
export function CoverPreview({
  panel,
  icon,
  busy,
  className,
}: {
  panel: { cols: number; rows: number; rgb: string } | null | undefined;
  icon: string | null;
  busy: PreviewBusy;
  className?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<Scene | null>(null);
  const reduced = useMediaQuery(REDUCED_MOTION_QUERY);
  const target = useMemo(() => coverFrame(panel, icon), [panel, icon]);

  // Liga a cena uma vez (paleta dos tokens) e desliga ao desmontar.
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const style = getComputedStyle(element);
    const stems = STEM_TOKENS.map((token, i) => {
      return parseColor(style.getPropertyValue(token)) ?? DEFAULT_STEMS[i] ?? DEFAULT_STEMS[0];
    }) as unknown as StemColors;
    scene.current = {
      shown: null,
      from: null,
      to: null,
      start: 0,
      busy: null,
      reduced: false,
      palette: readTrackPalette(style),
      stems,
      frame: 0,
      origin: performance.now(),
    };
    return () => {
      if (scene.current) cancelAnimationFrame(scene.current.frame);
      scene.current = null;
    };
  }, []);

  useEffect(() => {
    const s = scene.current;
    const context = canvas.current?.getContext('2d');
    if (!s || !context) return;
    const now = performance.now();
    s.reduced = reduced;
    // O dado parou: a capa sorteada entra LED a LED, mesmo que seja a mesma de antes.
    const rolled = s.busy === 'roll' && busy !== 'roll';
    s.busy = busy;
    if (target !== s.to || rolled) {
      // Troca a partir do que está na tela (no meio de outra troca, da varredura ou do dado).
      s.from = s.shown ?? blank(s.palette);
      s.to = target;
      s.start = now;
    }
    cancelAnimationFrame(s.frame);
    const step = (time: number) => {
      const frame = compose(s, time);
      paint(context, frame);
      s.shown = frame;
      if (animating(s, time)) s.frame = requestAnimationFrame(step);
    };
    step(now);
  }, [target, busy, reduced]);

  return (
    <span className={cx(styles.panel, className)} aria-hidden="true" data-busy={busy ?? undefined}>
      <canvas
        ref={canvas}
        width={PANEL_GRID * CELL}
        height={PANEL_GRID * CELL}
        className={styles.canvas}
      />
    </span>
  );
}

function swapMs(s: Scene): number {
  return s.reduced ? SWAP_REDUCED_MS : SWAP_MS;
}

function animating(s: Scene, time: number): boolean {
  if (time - s.start < swapMs(s)) return true;
  return s.busy !== null && !s.reduced;
}

/** O quadro do instante: a troca em andamento e, por cima, a varredura ou o dado. */
function compose(s: Scene, time: number): Frame {
  const { palette } = s;
  const tick = (time - s.origin) / TICK_MS;
  // Rolando o dado, o painel é o dado; a troca para a capa nova começa quando ela chega.
  if (s.busy === 'roll' && !s.reduced) return rollFrame(tick, s.stems, palette);
  const to = s.to ?? blank(palette);
  const t = Math.min(1, (time - s.start) / swapMs(s));
  let frame: Frame;
  if (t >= 1 || !s.from) frame = to;
  else if (s.reduced) frame = fade(s.from, to, t);
  else frame = scatter({ from: s.from, to, t, flash: 6 * AREA, amount: 0.4, palette });
  if (s.busy === 'search' && !s.reduced) frame = searchFrame(frame, tick, palette);
  return frame;
}

function paint(context: CanvasRenderingContext2D, frame: Frame): void {
  for (let i = 0; i < PANEL_COUNT; i++) {
    const [r, g, b] = frame[i] ?? DEFAULT_PALETTE.off;
    context.fillStyle = `rgb(${String(Math.round(r))},${String(Math.round(g))},${String(Math.round(b))})`;
    context.fillRect(
      (i % PANEL_GRID) * CELL,
      Math.floor(i / PANEL_GRID) * CELL,
      CELL - 1,
      CELL - 1,
    );
  }
}
