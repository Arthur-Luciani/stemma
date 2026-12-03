import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

import type { Stem } from '../../api/types';
import { STEMS } from '../../audio/stems';
import { durationMs } from '../../ui/motion';
import { REDUCED_MOTION_QUERY } from '../../ui/useMediaQuery';
import target from '../door/DoorTarget.module.css';

/**
 * A passagem Pronta → mixer (#129 PR 4, painéis R17-Abrir-Mixer e R18-Abrir-Mixer-PC). O React
 * só monta as duas telas e a camada; aqui, fora dele, o pouso é medido no DOM até parar, as
 * posições viram variáveis CSS e `data-run` liga as animações (`OpenMixer.module.css`, em fração
 * de `--dur-open-mixer`). Ao fim, `onLand` desmonta o acompanhamento.
 */

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** `phone`: capa → ícone 44, fita → onda do visor. `pc`: capa → ícone 72, 4 camadas → faixas. */
export type PassageMode = 'phone' | 'pc' | 'fade';

export interface PassageRects {
  cover: [Rect, Rect];
  tape: Rect;
  /** Celular: a onda do visor. */
  wave?: Rect;
  /** PC: a onda de cada faixa. */
  lanes?: Record<Stem, Rect>;
}

/** Quadros com o pouso parado no mesmo lugar para a passagem partir (como na porta). */
export const STABLE_FRAMES = 3;

/** Com o mixer na tela, quanto o pouso pode demorar a aparecer antes de virar um fade. */
export const TARGET_WAIT_MS = 500;

/** Marcas no acompanhamento (de onde) e no mixer (para onde). */
export const FROM_COVER = '[data-passage-from="cover"]';
export const FROM_TAPE = '[data-passage-from="tape"]';
const TO_WAVE = '[data-passage="wave"] [data-led-wave]';
const toLane = (stem: Stem) => `[data-passage="lane-${stem}"] [data-led-wave]`;
const LANDING = `.${target.landing ?? ''}`;

/** O canvas da capa grande dentro de um elemento com a marca de origem. */
const FROM_COVER_CANVAS = `${FROM_COVER} canvas`;

/** O ícone de pouso fica escondido até a capa chegar nele. */
export const HIDE_ATTR = 'data-passage-hide';

function rectOf(element: Element | null): Rect | null {
  if (!element) return null;
  const { left, top, width, height } = element.getBoundingClientRect();
  return { left, top, width, height };
}

/** Translação e escala (origem no canto) que levam `from` até `to`. */
export function moveTo(from: Rect, to: Rect) {
  return {
    dx: to.left - from.left,
    dy: to.top - from.top,
    sx: from.width ? to.width / from.width : 1,
    sy: from.height ? to.height / from.height : 1,
  };
}

export function sameRects(a: PassageRects, b: PassageRects): boolean {
  const flat = (r: PassageRects) => [
    ...r.cover,
    r.tape,
    ...(r.wave ? [r.wave] : []),
    ...(r.lanes ? STEMS.map((s) => r.lanes?.[s]) : []),
  ];
  const x = flat(a);
  const y = flat(b);
  return (
    x.length === y.length &&
    x.every((rect, i) => {
      const other = y[i];
      return (
        !!rect &&
        !!other &&
        Math.abs(rect.left - other.left) < 0.5 &&
        Math.abs(rect.top - other.top) < 0.5 &&
        Math.abs(rect.width - other.width) < 0.5 &&
        Math.abs(rect.height - other.height) < 0.5
      );
    })
  );
}

/** As origens no acompanhamento e os pousos no mixer; `null` se falta algum (ex.: deitado). */
export function measure(track: Element, mixer: Element, desktop: boolean): PassageRects | null {
  const fromCover = rectOf(track.querySelector(FROM_COVER));
  const tape = rectOf(track.querySelector(FROM_TAPE));
  const toCover = rectOf(mixer.querySelector(LANDING));
  if (!fromCover || !tape || !toCover) return null;
  if (!desktop) {
    const wave = rectOf(mixer.querySelector(TO_WAVE));
    return wave ? { cover: [fromCover, toCover], tape, wave } : null;
  }
  const lanes: Partial<Record<Stem, Rect>> = {};
  for (const stem of STEMS) {
    const lane = rectOf(mixer.querySelector(toLane(stem)));
    if (!lane) return null;
    lanes[stem] = lane;
  }
  return { cover: [fromCover, toCover], tape, lanes: lanes as Record<Stem, Rect> };
}

const px = (n: number) => `${String(n)}px`;

/**
 * As variáveis de cada peça (`OpenMixer.module.css`): onde está (x, y, w, h) e o caminho até o
 * pouso (dx, dy, sx, sy). Escritas por extenso para o guarda dos tokens achar cada uma.
 */
const PIECE_VARS = {
  cover: [
    '--cover-x',
    '--cover-y',
    '--cover-w',
    '--cover-h',
    '--cover-dx',
    '--cover-dy',
    '--cover-sx',
    '--cover-sy',
  ],
  tape: [
    '--tape-x',
    '--tape-y',
    '--tape-w',
    '--tape-h',
    '--tape-dx',
    '--tape-dy',
    '--tape-sx',
    '--tape-sy',
  ],
  'lane-vocals': [
    '--lane-vocals-x',
    '--lane-vocals-y',
    '--lane-vocals-w',
    '--lane-vocals-h',
    '--lane-vocals-dx',
    '--lane-vocals-dy',
    '--lane-vocals-sx',
    '--lane-vocals-sy',
  ],
  'lane-drums': [
    '--lane-drums-x',
    '--lane-drums-y',
    '--lane-drums-w',
    '--lane-drums-h',
    '--lane-drums-dx',
    '--lane-drums-dy',
    '--lane-drums-sx',
    '--lane-drums-sy',
  ],
  'lane-bass': [
    '--lane-bass-x',
    '--lane-bass-y',
    '--lane-bass-w',
    '--lane-bass-h',
    '--lane-bass-dx',
    '--lane-bass-dy',
    '--lane-bass-sx',
    '--lane-bass-sy',
  ],
  'lane-other': [
    '--lane-other-x',
    '--lane-other-y',
    '--lane-other-w',
    '--lane-other-h',
    '--lane-other-dx',
    '--lane-other-dy',
    '--lane-other-sx',
    '--lane-other-sy',
  ],
} as const;

type Piece = keyof typeof PIECE_VARS;

/** As variáveis que a camada lê: onde cada peça está e para onde vai. */
export function passageVars(rects: PassageRects): Record<string, string> {
  const vars: Record<string, string> = {};
  const place = (piece: Piece, rect: Rect, to: Rect) => {
    const move = moveTo(rect, to);
    const values = [
      px(rect.left),
      px(rect.top),
      px(rect.width),
      px(rect.height),
      px(move.dx),
      px(move.dy),
      String(move.sx),
      String(move.sy),
    ];
    PIECE_VARS[piece].forEach((name, i) => {
      vars[name] = values[i] ?? '';
    });
  };
  place('cover', rects.cover[0], rects.cover[1]);
  place('tape', rects.tape, rects.wave ?? rects.tape);
  if (rects.lanes) for (const stem of STEMS) place(`lane-${stem}`, rects.tape, rects.lanes[stem]);
  return vars;
}

/** Com menos movimento, ou sem onde pousar, a troca é um fade curto. */
export function passageMode(
  rects: PassageRects | null,
  desktop: boolean,
  reduced: boolean,
): PassageMode {
  if (reduced || !rects) return 'fade';
  return desktop ? 'pc' : 'phone';
}

interface OpenMixerOptions {
  /** A passagem está pedida (o mixer montou por baixo). */
  active: boolean;
  /** Raiz com o acompanhamento (`[data-open-mixer="track"]`), o mixer e a camada. */
  root: RefObject<HTMLElement | null>;
  desktop: boolean;
  onLand: () => void;
}

/**
 * Roda a passagem quando `active`: espera o mixer ter conteúdo, mede até o pouso parar (ou
 * desiste em `TARGET_WAIT_MS` e faz o fade), liga `data-run` e pousa ao fim da duração.
 */
export function useOpenMixer({ active, root, desktop, onLand }: OpenMixerOptions) {
  const land = useRef(onLand);
  useEffect(() => {
    land.current = onLand;
  }, [onLand]);

  useEffect(() => {
    const el = root.current;
    if (!active || !el) return;
    let frame = 0;
    let timer = 0;
    let shown: number | null = null;
    let last: PassageRects | null = null;
    let stable = 0;
    let hidden: Element | null = null;

    const run = (rects: PassageRects | null) => {
      const reduced = window.matchMedia(REDUCED_MOTION_QUERY).matches;
      const mode = passageMode(rects, desktop, reduced);
      if (mode !== 'fade' && rects) {
        for (const [name, value] of Object.entries(passageVars(rects)))
          el.style.setProperty(name, value);
        hidden = el.querySelector(`[data-open-mixer="mixer"] ${LANDING}`);
        hidden?.setAttribute(HIDE_ATTR, '');
      }
      el.dataset.run = mode;
      timer = window.setTimeout(() => {
        land.current();
      }, durationMs('--dur-open-mixer'));
    };

    const tick = () => {
      const track = el.querySelector('[data-open-mixer="track"]');
      const mixer = el.querySelector('[data-open-mixer="mixer"]');
      // O mixer ainda carrega (o `fallback` é vazio): espera, sem prazo.
      if (!track || !mixer?.firstElementChild) {
        frame = requestAnimationFrame(tick);
        return;
      }
      const now = performance.now();
      shown ??= now;
      const rects = measure(track, mixer, desktop);
      if (rects && last && sameRects(rects, last)) stable += 1;
      else stable = 0;
      last = rects;
      if (rects && stable >= STABLE_FRAMES) run(rects);
      else if (now - shown > TARGET_WAIT_MS) run(null);
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      hidden?.removeAttribute(HIDE_ATTR);
      delete el.dataset.run;
    };
  }, [active, root, desktop]);
}

/**
 * O canvas de 48×48 da capa que viaja na passagem: copia (no mount, uma vez) o que o painel do
 * acompanhamento está mostrando, o mesmo quadro e a mesma capa. A troca para o ícone de 16×16 é
 * feita pelo CSS durante a viagem (`OpenMixer.module.css`).
 */
export function useCopyCover(root: RefObject<HTMLElement | null>) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const source = root.current?.querySelector<HTMLCanvasElement>(FROM_COVER_CANVAS);
    const target = canvas.current;
    const context = target?.getContext('2d');
    if (source && target && context) context.drawImage(source, 0, 0, target.width, target.height);
  }, [root]);
  return canvas;
}
