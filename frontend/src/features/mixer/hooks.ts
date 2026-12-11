import { useQueries, useQuery } from '@tanstack/react-query';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from 'react';

import { getPeaks, listExports } from '../../api/endpoints';
import type { Stem, StemPeaks } from '../../api/types';
import { queryKeys } from '../../app/queryKeys';
import { AudioEngine, type EngineStats, type PlaybackState } from '../../audio/AudioEngine';
import { STEMS } from '../../audio/stems';
import { player } from '../../audio/player';
import { formatClock } from '../../lib/format';
import { useCountingIn } from '../training/useClick';

interface EngineHandle {
  engine: AudioEngine | null;
  error: string | null;
}

/**
 * Conecta o mixer ao player do app ([ADR 0017](../../../../docs/decisions/0017-player-global.md)).
 * O engine é do player: sair do mixer não o solta, e voltar à mesma sessão pega o que já está
 * tocando. Devolve o engine só depois de os 4 stems terem metadados.
 */
export function useAudioEngine(sessionId: string | null): EngineHandle {
  const snapshot = useSyncExternalStore(player.subscribe, player.getSnapshot);

  useEffect(() => {
    if (sessionId) player.open(sessionId);
  }, [sessionId]);

  // Na troca de sessão, o snapshot ainda é o da anterior até o efeito rodar.
  if (!sessionId || snapshot.sessionId !== sessionId) return { engine: null, error: null };
  return { engine: snapshot.engine, error: snapshot.error };
}

const noop = () => undefined;
const unsubscribed = () => noop;

/** O estado do play. Na contagem do clique (#214) já aparece tocando: apertar de novo cancela. */
export function usePlaybackState(engine: AudioEngine | null): PlaybackState {
  const state = useSyncExternalStore(
    engine ? (onChange) => engine.on('state', onChange) : unsubscribed,
    () => engine?.state ?? 'idle',
  );
  const counting = useCountingIn(engine);
  return counting ? 'playing' : state;
}

/** Estatísticas de sincronia (mudam ~1×/s, então podem passar pelo React). */
export function useEngineStats(engine: AudioEngine | null): EngineStats | null {
  return useSyncExternalStore(
    engine ? (onChange) => engine.on('stats', onChange) : unsubscribed,
    () => engine?.stats ?? null,
  );
}

/**
 * Playhead por rAF, fora do React: escreve `--progress` (0–1) no `container` e o tempo
 * (`1:12.4`, ou o `format` dado) no `time`, sem re-render. Com `holdTime.current` ligado
 * (arrastando o cursor), o tempo fica com quem arrasta.
 */
export function usePlayhead(
  engine: AudioEngine | null,
  container: RefObject<HTMLElement | null>,
  time?: RefObject<HTMLElement | null>,
  format: (seconds: number) => string = formatClock,
  holdTime?: RefObject<boolean>,
): void {
  useEffect(() => {
    if (!engine) return;
    let frame = 0;
    let last = -1;
    // Trocar de tela (mixer, Mixagem, Trechos) troca os elementos: os novos recebem a posição
    // mesmo com a música pausada.
    let lastContainer: HTMLElement | null = null;
    let lastTime: HTMLElement | null = null;
    const tick = () => {
      const position = engine.getPosition();
      const swapped = container.current !== lastContainer || (time?.current ?? null) !== lastTime;
      if (position !== last || swapped) {
        last = position;
        lastContainer = container.current;
        lastTime = time?.current ?? null;
        const duration = engine.duration;
        container.current?.style.setProperty(
          '--progress',
          String(duration > 0 ? position / duration : 0),
        );
        if (time?.current && !holdTime?.current) time.current.textContent = format(position);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [engine, container, time, format, holdTime]);
}

/**
 * Um texto que segue a posição do engine (o fim do rascunho, a duração dele), por rAF fora do
 * React: só escreve no `ref` quando o texto muda. Sem `format`, não faz nada.
 */
export function useLiveText(
  engine: AudioEngine | null,
  ref: RefObject<HTMLElement | null>,
  format: ((position: number) => string) | null,
): void {
  useEffect(() => {
    if (!engine || !format) return;
    let frame = 0;
    let last: string | null = null;
    let lastEl: HTMLElement | null = null;
    const tick = () => {
      const text = format(engine.getPosition());
      if (text !== last || ref.current !== lastEl) {
        last = text;
        lastEl = ref.current;
        if (ref.current) ref.current.textContent = text;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [engine, ref, format]);
}

/** Quanto dura o tranco da saída do loop (`--dur-nudge`, com uma folga). */
export const NUDGE_MS = 340;

/**
 * O tranco da saída do loop (ADR 0027): tocar fora do loop na onda liga `nudging` por
 * `NUDGE_MS`, e quem é a saída (o Ir para em loop, o Desligar) anima com ele.
 */
export function useNudge(): [boolean, () => void] {
  const [nudging, setNudging] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nudge = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    setNudging(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      setNudging(false);
    }, NUDGE_MS);
  }, []);
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );
  return [nudging, nudge];
}

/** Peaks dos 4 stems (arquivos imutáveis enquanto a sessão não for reprocessada). */
export function usePeaks(sessionId: string | null): Partial<Record<Stem, StemPeaks>> {
  const results = useQueries({
    queries: STEMS.map((stem) => ({
      queryKey: queryKeys.peaks(sessionId ?? '', stem),
      queryFn: ({ signal }: { signal: AbortSignal }) => getPeaks(sessionId ?? '', stem, signal),
      enabled: sessionId !== null,
      staleTime: Infinity,
    })),
  });
  const out: Partial<Record<Stem, StemPeaks>> = {};
  STEMS.forEach((stem, i) => {
    const data = results[i]?.data;
    if (data) out[stem] = data;
  });
  return out;
}

/** Exports da sessão, mais recentes primeiro; o `/ws` (`export.updated`) mantém ao vivo. */
export function useExports(sessionId: string) {
  return useQuery({
    queryKey: queryKeys.exports(sessionId),
    queryFn: ({ signal }) => listExports(sessionId, signal),
  });
}
