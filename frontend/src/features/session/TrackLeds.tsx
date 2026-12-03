import { useCallback } from 'react';

import { cx } from '../../ui/cx';
import { LedFrame } from '../../ui/LedCover';
import { PANEL_GRID } from '../../ui/ledGrid';
import { ledHeight } from '../../ui/waveGrid';
import type { TrackScene } from './trackScene';
import styles from './TrackLeds.module.css';

/** A capa grande 48×48 (272 px no celular, 480 no PC), desenhada pela cena. Decorativa. */
export function TrackPanel({
  scene,
  size,
  className,
}: {
  scene: TrackScene;
  /** Lado em px; sem ele, o `--led-size` vem do CSS de quem usa. */
  size?: number;
  className?: string;
}) {
  const ref = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      scene.setPanel(canvas);
    },
    [scene],
  );
  // De onde a capa parte na passagem para o mixer (`openMixer.ts`).
  return (
    <LedFrame
      size={size}
      large
      grid={PANEL_GRID}
      canvasRef={ref}
      className={className}
      data={{ 'data-passage-from': 'cover', 'data-grid': PANEL_GRID }}
    />
  );
}

/** A fita (a linha do tempo em LED), desenhada pela cena. Decorativa: o estado vai em texto. */
export function TrackTape({
  scene,
  rows,
  cell,
  className,
}: {
  scene: TrackScene;
  rows: number;
  cell: number;
  className?: string;
}) {
  const ref = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      scene.setTape(canvas, rows, cell);
    },
    [scene, rows, cell],
  );
  return (
    <span
      className={cx(styles.tape, className)}
      style={{ height: `${String(ledHeight(rows, cell))}px` }}
      aria-hidden="true"
      data-led-tape
      data-passage-from="tape"
    >
      <canvas ref={ref} className={styles.canvas} />
    </span>
  );
}

/** A % que segue o valor suavizado: escrita pela cena, fora do React (nada re-renderiza a 10 fps). */
export function TrackPercent({ scene, className }: { scene: TrackScene; className?: string }) {
  const ref = useCallback(
    (el: HTMLSpanElement | null) => {
      scene.setPercent(el);
    },
    [scene],
  );
  return <span ref={ref} className={className} aria-hidden="true" data-track-percent />;
}
