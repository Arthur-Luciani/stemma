import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';

import { getMix, saveMix } from '../../api/endpoints';
import { useClickSettings } from '../training/useClick';
import { usePresets } from './presets';
import type { MixPreset } from '../../api/types';
import { queryKeys } from '../../app/queryKeys';
import { useErrorToast } from '../../app/useErrorToast';
import type { AudioEngine } from '../../audio/AudioEngine';
import {
  fromServer,
  matchPreset,
  mixerReducer,
  toMixStateIn,
  type MixerAction,
  type MixerState,
} from './mixState';

export const SAVE_DEBOUNCE_MS = 600;

export interface Mixer {
  /** `null` até o mix salvo chegar. */
  state: MixerState | null;
  /** Todos os presets do usuário, na ordem dele. */
  presets: MixPreset[];
  /** Derivado do mix: o primeiro preset que ele bate, ou `null` (Personalizado). */
  preset: MixPreset | null;
  loadError: unknown;
  dispatch: (action: MixerAction) => void;
  /**
   * Salva agora o que estiver pendente (ex.: antes de exportar). `true` se o servidor tem o
   * mix da tela; `false` se o save falhou (já avisado com toast).
   */
  flush: () => Promise<boolean>;
  /**
   * Segura o save do mix enquanto `true` (o editor de presets do PC usa as faixas como rascunho:
   * o rascunho não pode virar o mix salvo da música). Ao soltar, salva o que estiver na tela.
   */
  hold: (on: boolean) => void;
}

/**
 * Estado do mixer de **uma** sessão (quem chama troca o `key` ao trocar de sessão).
 * A tela é a verdade enquanto está aberta: cada mudança vai na hora para o AudioEngine e é
 * salva com debounce. O save lê o estado no momento do envio (ref), nunca de uma closure.
 */
export function useMixer(
  sessionId: string,
  engine: AudioEngine | null,
  { debounceMs = SAVE_DEBOUNCE_MS }: { debounceMs?: number } = {},
): Mixer {
  const queryClient = useQueryClient();
  const onError = useErrorToast();

  const query = useQuery({
    queryKey: queryKeys.mix(sessionId),
    queryFn: ({ signal }) => getMix(sessionId, signal),
    staleTime: Infinity,
  });

  const presets = usePresets();
  const [state, setState] = useState<MixerState | null>(null);
  const stateRef = useRef<MixerState | null>(null);
  /** Corpo (JSON) do último mix salvo ou carregado: igual a ele não precisa salvar. */
  const savedRef = useRef<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Saves em fila: um de cada vez, na ordem, para o último sempre ganhar no servidor. */
  const chainRef = useRef<Promise<boolean>>(Promise.resolve(true));
  const holdRef = useRef(false);

  // Carrega uma vez; refetch depois disso não atropela o que está na tela.
  useEffect(() => {
    if (!query.data || stateRef.current) return;
    const initial = fromServer(query.data);
    stateRef.current = initial;
    savedRef.current = JSON.stringify(toMixStateIn(initial));
    setState(initial);
  }, [query.data]);

  const save = useCallback(
    ({ keepalive = false }: { keepalive?: boolean } = {}): Promise<boolean> => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      const run = async (): Promise<boolean> => {
        const current = stateRef.current;
        if (!current || holdRef.current) return true;
        const body = toMixStateIn(current);
        const key = JSON.stringify(body);
        if (key === savedRef.current) return true;
        try {
          const saved = await saveMix(sessionId, body, { keepalive });
          savedRef.current = key;
          queryClient.setQueryData(queryKeys.mix(sessionId), saved);
          return true;
        } catch (error) {
          onError(error);
          return false;
        }
      };
      chainRef.current = chainRef.current.then(run);
      return chainRef.current;
    },
    [sessionId, queryClient, onError],
  );

  const dispatch = useCallback(
    (action: MixerAction) => {
      const current = stateRef.current;
      if (!current) return;
      const next = mixerReducer(current, action);
      stateRef.current = next;
      setState(next);
      if (timerRef.current !== null) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        void save();
      }, debounceMs);
    },
    [save, debounceMs],
  );

  // Sair da tela, fechar a aba ou mandar o app para o fundo salva o que estiver pendente.
  useEffect(() => {
    const onHide = () => void save({ keepalive: true });
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') onHide();
    };
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onVisibility);
      void save();
    };
  }, [save]);

  const hold = useCallback(
    (on: boolean) => {
      holdRef.current = on;
      if (!on) void save();
    },
    [save],
  );

  const stems = state?.stems;
  useEffect(() => {
    if (engine && stems) engine.setMix(stems);
  }, [engine, stems]);

  // O clique (#214): volume e mudo vão para o engine; o preset só o considera com o clique ligado.
  const click = state?.click;
  useEffect(() => {
    if (engine && click) engine.setClickLevel(click);
  }, [engine, click]);
  const clickOn = useClickSettings(engine).enabled;

  return {
    state,
    presets,
    preset: stems ? matchPreset(stems, presets, clickOn ? (click ?? null) : null) : null,
    loadError: query.error,
    dispatch,
    flush: save,
    hold,
  };
}
