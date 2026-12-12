import { useQuery } from '@tanstack/react-query';
import { useEffect, useSyncExternalStore } from 'react';

import { getBeats } from '../../api/endpoints';
import type { Session } from '../../api/types';
import { queryKeys } from '../../app/queryKeys';
import type { AudioEngine, ClickSettings } from '../../audio/AudioEngine';

const OFF: ClickSettings = { enabled: false, countIn: false, ready: false };
const noop = () => undefined;
const unsubscribed = () => noop;

/** O clique do engine (ligado, contagem, batidas prontas); tudo desligado sem engine. */
export function useClickSettings(engine: AudioEngine | null): ClickSettings {
  return useSyncExternalStore(
    engine ? (onChange) => engine.on('click', onChange) : unsubscribed,
    () => engine?.clickSettings ?? OFF,
  );
}

/** Está contando o compasso antes de a música começar (o play já parece apertado). */
export function useCountingIn(engine: AudioEngine | null): boolean {
  return useSyncExternalStore(
    engine ? (onChange) => engine.on('countin', onChange) : unsubscribed,
    () => engine?.countingIn ?? false,
  );
}

/**
 * Leva as batidas reais da música ao engine (#214). Só busca quando o servidor diz que existem
 * (`has_beats`); sem elas, o engine fica sem batidas e o clique indisponível. Fica montado com o
 * mixer: o clique ligado no Treino precisa das batidas mesmo com o painel fechado.
 */
export function useClickBeats(session: Session, engine: AudioEngine | null): void {
  const available = session.has_beats === true;
  const query = useQuery({
    queryKey: queryKeys.beats(session.id),
    queryFn: ({ signal }) => getBeats(session.id, signal),
    enabled: available,
    // As batidas só mudam ao informar outro BPM (a sessão muda: `has_beats` e `bpm`).
    staleTime: Infinity,
  });
  const grid = available ? (query.data ?? null) : null;
  const { bpm } = session;
  // O ajuste do Tempo 1 (#228) vem da música: trocá-lo reagenda o clique na hora.
  const offset = session.downbeat_offset;
  useEffect(() => {
    engine?.setBeats(grid ? { times: grid.times, phase: grid.phase, offset } : null);
  }, [engine, grid, offset]);
  // Outro BPM refaz as batidas no servidor: busca de novo.
  const { refetch } = query;
  useEffect(() => {
    if (available) void refetch();
    // Só quando o BPM da música muda.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bpm]);
}
