import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useSyncExternalStore } from 'react';

import { measureTempo, setDownbeat, setTempo } from '../../api/endpoints';
import type { Session, TempoStatus } from '../../api/types';
import { queryKeys } from '../../app/queryKeys';
import { useErrorToast } from '../../app/useErrorToast';
import type { AudioEngine } from '../../audio/AudioEngine';
import type { Ramp } from '../../audio/ramp';
import { isOriginal } from '../../audio/speed';
import { handleSummary, trainingSummary } from './training';
import { useClickSettings } from './useClick';

const noop = () => undefined;
const unsubscribed = () => noop;

/** Velocidade do player em % do original (100 = original); 100 sem engine. */
export function useSpeedPct(engine: AudioEngine | null): number {
  const rate = useSyncExternalStore(
    engine ? (onChange) => engine.on('speed', onChange) : unsubscribed,
    () => engine?.speed ?? 1,
  );
  return rate * 100;
}

/** Há um trecho em loop ligado no player (só então a rampa vale). */
export function useLoopOn(engine: AudioEngine | null): boolean {
  return useSyncExternalStore(
    engine ? (onChange) => engine.on('loop', onChange) : unsubscribed,
    () => engine?.getLoop() != null,
  );
}

/** A rampa "subir aos poucos" do player (#213); `null` desligada. */
export function useRamp(engine: AudioEngine | null): Ramp | null {
  return useSyncExternalStore(
    engine ? (onChange) => engine.on('ramp', onChange) : unsubscribed,
    () => engine?.ramp ?? null,
  );
}

export interface Tempo {
  /** O BPM medido ou informado; `null` quando não há (ainda ou "não consegui"). */
  bpm: number | null;
  /** `null` = ainda sem resposta (medindo, ou a música não está pronta). */
  status: TempoStatus | null;
  measuring: boolean;
  /** O BPM já existe; só as batidas do clique estão sendo achadas. */
  measuringBeats: boolean;
  /** As batidas reais: `true` = clique disponível; `false` = não achou; `null` = ainda não. */
  hasBeats: boolean | null;
  /** Grava o BPM informado pelo usuário. */
  save: (bpm: number) => void;
  saving: boolean;
  /** Ajuste do Tempo 1 (#228): batidas (0–3) além da fase medida. */
  downbeatOffset: number;
  /** Grava o ajuste: vale na hora (a música em cache muda antes da resposta) e volta atrás se falhar. */
  saveDownbeat: (offset: number) => void;
}

/**
 * O andamento da música no painel Treino (#212). Músicas de antes da medição (`bpm_status`
 * nulo) são medidas uma vez, na primeira vez que o painel abre; o resultado fica no servidor.
 * Se a medição falhar agora, o painel segue como "não consegui medir" (sem gravar nada).
 */
export function useTempo(session: Session, active: boolean): Tempo {
  const queryClient = useQueryClient();
  const onError = useErrorToast();
  const put = (next: Session) => {
    queryClient.setQueryData(queryKeys.session(next.id), next);
  };
  const downbeat = useMutation({
    mutationFn: (offset: number) => setDownbeat(session.id, offset),
    // Otimista: o clique troca de acento sem esperar o servidor.
    onMutate: (offset) => {
      queryClient.setQueryData<Session>(queryKeys.session(session.id), (old) =>
        old ? { ...old, downbeat_offset: offset } : old,
      );
    },
    onError: (error) => {
      onError(error);
      void queryClient.invalidateQueries({ queryKey: queryKeys.session(session.id) });
    },
  });
  const measure = useMutation({ mutationFn: () => measureTempo(session.id), onSuccess: put });
  const save = useMutation({
    mutationFn: (bpm: number) => setTempo(session.id, bpm),
    onSuccess: put,
    onError,
  });

  // Nunca medida (#212), ou medida antes do clique e ainda sem as batidas (#214).
  const needsBeats =
    session.bpm !== null && session.bpm_status !== 'none' && session.has_beats === null;
  const needsMeasure =
    active &&
    session.state === 'ready' &&
    (session.bpm_status === null || needsBeats) &&
    session.stems.length > 0;
  const { mutate, isIdle } = measure;
  useEffect(() => {
    if (needsMeasure && isIdle) mutate();
  }, [needsMeasure, isIdle, mutate]);

  const failed = measure.isError;
  return {
    bpm: session.bpm,
    status: session.bpm_status ?? (failed ? 'none' : null),
    hasBeats: session.has_beats ?? null,
    measuring: needsMeasure && !failed && session.bpm_status === null,
    measuringBeats: needsMeasure && !failed && session.bpm_status !== null,
    save: (bpm) => {
      save.mutate(bpm);
    },
    saving: save.isPending,
    downbeatOffset: session.downbeat_offset,
    saveDownbeat: (offset) => {
      downbeat.mutate(offset);
    },
  };
}

/** O resumo do botão Treino do PC a partir da velocidade do player e do BPM guardado na música. */
export function useTrainingSummary(session: Session, engine: AudioEngine | null): string | null {
  const pct = useSpeedPct(engine);
  // "↑" só enquanto ainda sobe: ao chegar no original a rampa acaba (#249).
  return trainingSummary(pct, session.bpm, useRamp(engine) !== null && !isOriginal(pct));
}

/** O resumo do puxador do celular (#229): velocidade ou rampa, mais o clique quando ligado. */
export function useHandleSummary(session: Session, engine: AudioEngine | null): string | null {
  const pct = useSpeedPct(engine);
  const ramp = useRamp(engine);
  const click = useClickSettings(engine).enabled && session.has_beats === true;
  return handleSummary(pct, session.bpm, ramp, click);
}
