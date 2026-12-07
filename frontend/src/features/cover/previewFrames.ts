/**
 * A prévia grande do Trocar capa em LED: quadros de 48×48 para a cena de `CoverPreview`. Funções
 * puras (de um instante para as cores de cada LED), no mesmo vocabulário do acompanhamento
 * (`ui/panelFrames.ts`):
 * - **buscando** (as opções ainda não chegaram): a capa atual um pouco apagada, com a linha clara
 *   varrendo de cima para baixo, como o "procurando a capa" do download;
 * - **sorteando** (a capa gerada nova ainda não chegou): blocos de 3×3 nas cores dos stems
 *   trocando a cada tique, como um dado rolando;
 * - a troca de uma capa pela outra é o `scatter` do acompanhamento (LED a LED, espalhada).
 */
import {
  BLOCK,
  LED_GRID,
  PANEL_COUNT,
  PANEL_GRID,
  PANEL_LED,
  coverSquare,
  decodeCover,
  decodePanel,
  iconToPanel,
  ledColor,
  noise,
  type Rgb,
} from '../../ui/ledGrid';
import { mix, type Frame, type TrackPalette } from '../../ui/panelFrames';

/** As cores dos stems no LED (`--led-vocals` etc.), as mesmas nos dois temas. */
export type StemColors = readonly [Rgb, Rgb, Rgb, Rgb];

export const STEM_TOKENS = ['--led-vocals', '--led-drums', '--led-bass', '--led-other'] as const;

export const DEFAULT_STEMS: StemColors = [
  [108, 184, 240],
  [224, 122, 79],
  [63, 184, 150],
  [201, 139, 208],
];

/**
 * A capa (painel do servidor ou, sem ele, o ícone 16×16) como quadro de 48×48, com a mesma cor
 * reforçada do `LedPanel`. Uma thumb larga (60×34) é recortada no quadrado do meio. Sem nada, `null`.
 */
export function coverFrame(
  panel: { cols: number; rows: number; rgb: string } | null | undefined,
  icon: string | null | undefined,
): Frame | null {
  const big = coverSquare(decodePanel(panel));
  const small = big ? null : decodeCover(icon);
  const grid = big ?? (small ? iconToPanel(small) : null);
  if (!grid) return null;
  const out: Frame = [];
  for (let i = 0; i < PANEL_COUNT; i++)
    out.push(
      ledColor(
        grid.pixels[i * 3] ?? 0,
        grid.pixels[i * 3 + 1] ?? 0,
        grid.pixels[i * 3 + 2] ?? 0,
        PANEL_LED,
      ),
    );
  return out;
}

/** Quanto a capa apaga enquanto busca (a linha que varre aparece mais). */
export const SEARCH_DIM = 0.35;

/** Linhas de bloco (16 + o rastro) que a varredura percorre num ciclo. */
const SEARCH_ROWS = LED_GRID + 6;

/**
 * Buscando: `base` apagada um pouco, com uma linha clara (um bloco de 3 LEDs de altura, com
 * rastro) varrendo de cima para baixo a cada ~3,3 s. `tick` em tiques de 100 ms.
 */
export function searchFrame(base: Frame, tick: number, palette: TrackPalette): Frame {
  const row = Math.floor(tick / 1.5) % SEARCH_ROWS;
  const glow = new Map<number, number>([
    [row, 0.55],
    [row - 1, 0.25],
    [row - 2, 0.1],
  ]);
  return base.map((c, i) => {
    const dimmed = mix(c, palette.off, SEARCH_DIM);
    const f = glow.get(Math.floor(Math.floor(i / PANEL_GRID) / BLOCK));
    return f === undefined ? dimmed : mix(dimmed, palette.white, f);
  });
}

/**
 * Sorteando: cada bloco de 3×3 acende numa cor de stem (ou fica apagado) e troca a cada tique,
 * como um dado rolando. Determinístico no tique.
 */
export function rollFrame(tick: number, stems: StemColors, palette: TrackPalette): Frame {
  const step = Math.floor(tick);
  const blocks: Rgb[] = [];
  for (let cell = 0; cell < LED_GRID * LED_GRID; cell++) {
    const n = noise(cell * 31 + step * 977);
    if (n < 0.45) {
      blocks.push(palette.off);
      continue;
    }
    const stem = stems[Math.floor(noise(cell * 17 + step * 613) * 4) % 4] ?? palette.lit;
    // Os mais fortes clareiam um pouco, os mais fracos ficam a meio caminho do apagado.
    blocks.push(n > 0.9 ? mix(stem, palette.white, 0.35) : mix(palette.off, stem, 0.45 + n * 0.5));
  }
  const out: Frame = [];
  for (let i = 0; i < PANEL_COUNT; i++) {
    const x = Math.floor((i % PANEL_GRID) / BLOCK);
    const y = Math.floor(Math.floor(i / PANEL_GRID) / BLOCK);
    out.push(blocks[y * LED_GRID + x] ?? palette.off);
  }
  return out;
}
