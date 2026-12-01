import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  createPreset,
  deletePreset,
  listPresets,
  setMixingPresets,
  updatePreset,
} from '../../api/endpoints';
import type { MixPreset, PresetCreate, PresetStem, PresetUpdate, Stem } from '../../api/types';
import { queryKeys } from '../../app/queryKeys';
import { STEMS } from '../../audio/stems';
import { DEFAULT_STEM, type StemsMix } from './mixState';

const NONE: MixPreset[] = [];

/** Limite do nome ao criar ou editar (os nomes antigos maiores ficam como estão, ADR 0023). */
export const MAX_PRESET_NAME = 24;

export function usePresetsQuery() {
  return useQuery({ queryKey: queryKeys.presets, queryFn: ({ signal }) => listPresets(signal) });
}

/** Presets do usuário (globais), na ordem dele. Vazio até chegarem. */
export function usePresets(): MixPreset[] {
  return usePresetsQuery().data ?? NONE;
}

/** Volume, pan, mute e solo do mix da tela, como o preset os guarda. */
export function presetStemsFromMix(stems: StemsMix): Record<Stem, PresetStem> {
  return Object.fromEntries(
    STEMS.map((stem) => {
      const { volume, pan, mute, solo } = stems[stem];
      return [stem, { volume, pan, mute, solo }];
    }),
  ) as Record<Stem, PresetStem>;
}

/** O mix do Original (tudo em 100%, centro, sem M nem S): de onde nasce um preset novo. */
export const NEUTRAL_STEMS: StemsMix = Object.fromEntries(
  STEMS.map((stem) => [stem, DEFAULT_STEM]),
) as StemsMix;

/** Nome já usado por outro preset (sem diferenciar caixa, com acento). */
export function presetNameTaken(
  presets: readonly MixPreset[],
  name: string,
  exceptId?: string,
): MixPreset | undefined {
  const key = name.trim().toLowerCase();
  return presets.find((p) => p.id !== exceptId && p.name.toLowerCase() === key);
}

function useRefreshPresets() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: queryKeys.presets });
}

export function useCreatePreset() {
  const refresh = useRefreshPresets();
  return useMutation({
    mutationFn: (body: PresetCreate) => createPreset(body),
    onSuccess: refresh,
  });
}

export function useUpdatePreset() {
  const refresh = useRefreshPresets();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: PresetUpdate }) => updatePreset(id, patch),
    onSuccess: refresh,
  });
}

export function useDeletePreset() {
  const refresh = useRefreshPresets();
  return useMutation({
    mutationFn: (id: string) => deletePreset(id),
    onSuccess: refresh,
  });
}

/** Lugar do Original em `mixing_slot` (ADR 0023). */
export const ORIGINAL_SLOT = 0;
/** Lugares "Na Mixagem" além do Original. */
export const MIXING_PICKS = 2;

/** Na Mixagem (Original + até 2 escolhidos, na ordem) e os Outros, na ordem de criação. */
export interface MixingPresets {
  original: MixPreset | null;
  /** Os escolhidos (lugares 1 e 2), sem o Original. */
  picked: MixPreset[];
  /** Original + escolhidos: as teclas do mixer A e da Mixagem. */
  pinned: MixPreset[];
  others: MixPreset[];
}

export function mixingPresets(presets: readonly MixPreset[]): MixingPresets {
  const original = presets.find((p) => p.mixing_slot === ORIGINAL_SLOT) ?? null;
  const picked = presets
    .filter((p) => p.mixing_slot !== null && p.mixing_slot !== ORIGINAL_SLOT)
    .sort((a, b) => (a.mixing_slot ?? 0) - (b.mixing_slot ?? 0));
  const pinned = [...(original ? [original] : []), ...picked];
  const ids = new Set(pinned.map((p) => p.id));
  return { original, picked, pinned, others: presets.filter((p) => !ids.has(p.id)) };
}

/**
 * Tecla P do PC (#116): o próximo entre as 3 teclas (Original → 1 → 2 → Original). Fora delas
 * (Personalizado ou um dos Outros), a 1ª. `null` sem teclas.
 */
export function nextPinnedPreset(
  presets: readonly MixPreset[],
  current: MixPreset | null,
): MixPreset | null {
  const { pinned } = mixingPresets(presets);
  const index = current ? pinned.findIndex((p) => p.id === current.id) : -1;
  return pinned[index < 0 ? 0 : (index + 1) % pinned.length] ?? null;
}

export const isOriginal = (preset: Pick<MixPreset, 'mixing_slot'>): boolean =>
  preset.mixing_slot === ORIGINAL_SLOT;

/** Escolhe os presets "Na Mixagem" (até 2, sem o Original). Vai na hora para a tela. */
export function useSetMixing() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) => setMixingPresets(ids),
    onMutate: async (ids) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.presets });
      const previous = queryClient.getQueryData<MixPreset[]>(queryKeys.presets);
      if (previous) {
        queryClient.setQueryData<MixPreset[]>(
          queryKeys.presets,
          previous.map((p) => {
            if (isOriginal(p)) return p;
            const at = ids.indexOf(p.id);
            return { ...p, mixing_slot: at < 0 ? null : at + 1 };
          }),
        );
      }
      return { previous };
    },
    onError: (_error, _ids, context) => {
      if (context?.previous) queryClient.setQueryData(queryKeys.presets, context.previous);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.presets }),
  });
}

/** Quantas teclas de preset o mixer simples (A) e a Mixagem mostram: Original + 2. */
export const SIMPLE_PRESET_SLOTS = 1 + MIXING_PICKS;

export interface SimplePresets {
  /** Os presets das teclas (Original + escolhidos); a sobra vira lugar livre. */
  keys: MixPreset[];
  /**
   * O que dizer ao lado de "Presets" quando nenhuma tecla está ativa: o nome do preset ativo
   * fora das teclas, `custom` (Personalizado) ou `null` (o ativo está numa tecla).
   */
  aside: { kind: 'preset'; name: string } | { kind: 'custom' } | null;
}

/** Teclas do mixer simples e da Mixagem: o "Na Mixagem" (Original + 2 escolhidos). */
export function simplePresets(
  presets: readonly MixPreset[],
  value: MixPreset | null,
): SimplePresets {
  const keys = mixingPresets(presets).pinned;
  if (value === null) return { keys, aside: { kind: 'custom' } };
  if (keys.some((p) => p.id === value.id)) return { keys, aside: null };
  return { keys, aside: { kind: 'preset', name: value.name } };
}
