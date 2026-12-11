/**
 * Estado do mixer (puro, sem React): presets, "Personalizado" derivado e o reducer da tela.
 * O preset nunca é guardado à parte: é sempre o que o mix atual bate na lista do servidor (ou `null`).
 */

import type { ClickMix, MixPreset, MixState, MixStateIn, Stem, StemMix } from '../../api/types';
import { effectiveGains } from '../../audio/mixLogic';
import { STEMS } from '../../audio/stems';

export type StemsMix = Record<Stem, StemMix>;

/**
 * Estado da tela do mixer. O loop não está aqui: é o trecho ativo na tela de Trechos (ADR 0022).
 * O clique do Treino (#214) tem só volume e mudo e não é um stem: fica fora do solo.
 */
export interface MixerState {
  stems: StemsMix;
  click: ClickMix;
}

export const DEFAULT_STEM: StemMix = { volume: 100, pan: 0, mute: false, solo: false };
export const DEFAULT_CLICK: ClickMix = { volume: 70, mute: false };

/** O clique que o preset guarda (presets de antes do clique não têm: o padrão). */
export function presetClick(preset: Pick<MixPreset, 'click'>): ClickMix {
  return { ...DEFAULT_CLICK, ...(preset as Partial<Pick<MixPreset, 'click'>>).click };
}

/** Aplica o preset: volume, pan, mute e solo dele (ADR 0023). */
export function applyPreset(preset: Pick<MixPreset, 'stems'>): StemsMix {
  return Object.fromEntries(
    STEMS.map((stem) => [stem, { ...DEFAULT_STEM, ...preset.stems[stem] }]),
  ) as StemsMix;
}

function matches(stems: StemsMix, click: ClickMix | null, preset: MixPreset): boolean {
  // O clique só conta com ele ligado: desligado, seu volume está escondido (a faixa não aparece)
  // e não pode virar "Personalizado" sem que dê para ver por quê.
  if (click) {
    const wanted = presetClick(preset);
    if (Math.abs(click.volume - wanted.volume) > 1 || click.mute !== wanted.mute) return false;
  }
  return STEMS.every((stem) => {
    const a = stems[stem];
    const b = { ...DEFAULT_STEM, ...preset.stems[stem] };
    // Volume com tolerância de ±1; pan, mute e solo exatos (ADR 0023).
    return (
      Math.abs(a.volume - b.volume) <= 1 &&
      a.pan === b.pan &&
      a.mute === b.mute &&
      a.solo === b.solo
    );
  });
}

/**
 * O primeiro preset da lista (na ordem do usuário) que o mix bate, ou `null` (Personalizado).
 * `click`: o clique do mix, só quando ele está ligado (senão não entra na comparação).
 */
export function matchPreset(
  stems: StemsMix,
  presets: readonly MixPreset[],
  click: ClickMix | null = null,
): MixPreset | null {
  return presets.find((preset) => matches(stems, click, preset)) ?? null;
}

/** Estado da tela a partir do que veio da API (stems faltando viram o padrão). */
export function fromServer(mix: MixState): MixerState {
  const stems = Object.fromEntries(
    STEMS.map((stem) => [stem, { ...DEFAULT_STEM, ...mix.stems[stem] }]),
  ) as StemsMix;
  return { stems, click: { ...DEFAULT_CLICK, ...mix.click } };
}

/** Corpo do `PUT /mix`. O preset não vai: é derivado na tela. */
export function toMixStateIn(state: MixerState): MixStateIn {
  return { stems: state.stems, click: state.click };
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

export type MixerAction =
  | { type: 'reset'; state: MixerState }
  | { type: 'volume'; stem: Stem; value: number }
  | { type: 'pan'; stem: Stem; value: number }
  | { type: 'mute'; stem: Stem; value?: boolean }
  | { type: 'solo'; stem: Stem; value?: boolean }
  | { type: 'click'; patch: Partial<ClickMix> }
  | { type: 'preset'; preset: MixPreset }
  /**
   * Troca o mix inteiro (o editor de presets do PC: aplicar o rascunho, devolver o de antes).
   * Sem `click`, o do mix fica como está.
   */
  | { type: 'stems'; stems: StemsMix; click?: ClickMix };

function patchStem(state: MixerState, stem: Stem, patch: Partial<StemMix>): MixerState {
  return { ...state, stems: { ...state.stems, [stem]: { ...state.stems[stem], ...patch } } };
}

export function mixerReducer(state: MixerState, action: MixerAction): MixerState {
  switch (action.type) {
    case 'reset':
      return action.state;
    case 'volume':
      return patchStem(state, action.stem, { volume: Math.round(clamp(action.value, 0, 100)) });
    case 'pan':
      // Passo de 1%, igual ao rótulo (L30/R20).
      return patchStem(state, action.stem, {
        pan: Math.round(clamp(action.value, -1, 1) * 100) / 100,
      });
    case 'mute':
      return patchStem(state, action.stem, {
        mute: action.value ?? !state.stems[action.stem].mute,
      });
    case 'solo':
      return patchStem(state, action.stem, {
        solo: action.value ?? !state.stems[action.stem].solo,
      });
    case 'click': {
      const patch = action.patch;
      return {
        ...state,
        click: {
          volume:
            patch.volume === undefined
              ? state.click.volume
              : Math.round(clamp(patch.volume, 0, 100)),
          mute: patch.mute ?? state.click.mute,
        },
      };
    }
    case 'preset':
      return { ...state, stems: applyPreset(action.preset), click: presetClick(action.preset) };
    case 'stems':
      return { ...state, stems: action.stems, click: action.click ?? state.click };
  }
}

/** Volume que sai de fato (0–100): mudo, ou fora de um solo, é 0. */
export function effectiveVolume(stems: StemsMix, stem: Stem): number {
  return Math.round(effectiveGains(stems)[stem] * 100);
}

/** Rótulo do pan: `C`, `L30`, `R20`. */
export function formatPan(pan: number): string {
  const pct = Math.round(Math.abs(pan) * 100);
  if (pct === 0) return 'C';
  return `${pan < 0 ? 'L' : 'R'}${String(pct)}`;
}
