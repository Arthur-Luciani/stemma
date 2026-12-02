import { DESKTOP_QUERY } from '../../ui/useMediaQuery';
import type { DoorRect } from './door';

/** Palco do painel grande e do título, como no painel (celular e PC). */
interface Stage {
  panel: DoorRect;
  names: { left: number; top: number; width: number };
}

export function stageFor(cols: number, rows: number, width: number, height: number): Stage {
  const ratio = rows / cols;
  const desktop = window.matchMedia(DESKTOP_QUERY).matches;
  if (desktop || width > height) {
    // PC: painel de 540px à esquerda do centro, título ao lado. Celular deitado: o mesmo
    // arranjo, com o painel na altura da tela.
    const w = Math.min(desktop ? 540 : height - 48, width / 2 - 48, (height - 48) / ratio);
    const h = w * ratio;
    const top = Math.max(24, (height - h) / 2);
    return {
      panel: { left: width / 2 - 24 - w, top, width: w, height: h },
      names: { left: width / 2 + 24, top: top + 24, width: width / 2 - 72 },
    };
  }
  // Celular em pé: o painel na largura da tela, abaixo do topo; título embaixo.
  const w = Math.min(width, 390, (height - 160) / ratio);
  const h = w * ratio;
  const left = (width - w) / 2;
  return {
    panel: { left, top: 56, width: w, height: h },
    names: { left: left + 16, top: 56 + h + 18, width: w - 32 },
  };
}

/**
 * Quanto o painel largo perde de cada lado para virar o quadrado do meio (0 no quadrado). É o
 * mesmo recorte central do ícone 16×16 (`build_cover`), por isso o quadrado casa com o ícone.
 */
export function cropOf(stage: DoorRect): number {
  return Math.max(0, (stage.width - stage.height) / 2);
}

/**
 * Transform que leva o quadrado do meio do painel (no palco) a cobrir o ícone quadrado: no
 * painel largo, as sobras dos lados ficam recortadas (`--crop`) e o quadrado pousa no ícone.
 */
export function placeOn(stage: DoorRect, icon: DoorRect) {
  const scale = icon.height / Math.min(stage.width, stage.height);
  return {
    x: icon.left - stage.left - cropOf(stage) * scale,
    y: icon.top - stage.top,
    scale,
  };
}
