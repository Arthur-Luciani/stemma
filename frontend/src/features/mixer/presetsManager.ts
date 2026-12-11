import { useState } from 'react';

import type { ClickMix, MixPreset, PresetStem, Stem } from '../../api/types';
import { useErrorToast } from '../../app/useErrorToast';
import { strings } from '../../strings';
import {
  MAX_PRESET_NAME,
  MIXING_PICKS,
  mixingPresets,
  presetNameTaken,
  useCreatePreset,
  useDeletePreset,
  usePresetsQuery,
  useSetMixing,
  useUpdatePreset,
} from './presets';

/**
 * A lista do gerenciador (celular e PC, ADR 0023): Na Mixagem (Original fixo + até 2) e Outros,
 * com ↓, ↑ e excluir com confirmação na linha. O aviso da última ação fica em `notice`.
 */
export function usePresetList() {
  const query = usePresetsQuery();
  const presets = query.data ?? [];
  const { original, picked, others } = mixingPresets(presets);
  const setMixing = useSetMixing();
  const remove = useDeletePreset();
  const onError = useErrorToast();
  const [confirming, setConfirming] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const full = picked.length >= MIXING_PICKS;

  const choose = (ids: string[], message: string) => {
    setMixing.mutate(ids, {
      onSuccess: () => {
        setNotice(message);
      },
      onError,
    });
  };

  return {
    query,
    presets,
    original,
    picked,
    others,
    full,
    confirming,
    notice,
    setNotice,
    down: (preset: MixPreset) => {
      choose(
        picked.filter((p) => p.id !== preset.id).map((p) => p.id),
        strings.presets.wentDown(preset.name),
      );
    },
    up: (preset: MixPreset) => {
      if (full) return;
      choose([...picked.map((p) => p.id), preset.id], strings.presets.wentUp(preset.name));
    },
    askRemove: (preset: MixPreset) => {
      setConfirming(preset.id);
    },
    cancelRemove: () => {
      setConfirming(null);
    },
    remove: (preset: MixPreset) => {
      remove.mutate(preset.id, {
        onSuccess: () => {
          setNotice(strings.mixer.preset.removed(preset.name));
        },
        onError,
        onSettled: () => {
          setConfirming(null);
        },
      });
    },
    removing: remove.isPending,
  };
}

/** Nome do preset ao criar ou editar: até 24 letras e sem repetir (nomes antigos maiores só
 * passam a valer o limite quando editados). */
export function usePresetName(presets: readonly MixPreset[], initial: string, exceptId?: string) {
  const [name, setName] = useState(initial);
  const trimmed = name.trim();
  const taken = trimmed ? presetNameTaken(presets, trimmed, exceptId) : undefined;
  const error =
    trimmed.length > MAX_PRESET_NAME
      ? strings.mixer.preset.nameTooLong(MAX_PRESET_NAME)
      : taken
        ? strings.mixer.preset.nameTaken
        : null;
  return { name, setName, trimmed, error, valid: trimmed.length > 0 && error === null };
}

/** Cria (sem `id`) ou atualiza um preset com nome e níveis (o solo vai junto). */
export function useSavePreset() {
  const create = useCreatePreset();
  const update = useUpdatePreset();
  const save = (
    id: string | null,
    body: { name: string; stems: Record<Stem, PresetStem>; click?: ClickMix },
    onSuccess: (saved: MixPreset) => void,
  ) => {
    if (id) update.mutate({ id, patch: body }, { onSuccess });
    else create.mutate(body, { onSuccess });
  };
  return {
    save,
    pending: create.isPending || update.isPending,
    error: create.error ?? update.error,
  };
}
