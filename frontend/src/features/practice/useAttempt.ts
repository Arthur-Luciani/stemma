import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { isApiError } from '../../api/client';
import { player } from '../../audio/player';
import { keepScreenOnWhilePlaying } from '../../audio/wakeLock';
import {
  attemptRunner,
  type AttemptEnd,
  type AttemptPhase,
  type AttemptRequest,
  type AttemptRunner,
} from '../../practice/AttemptRunner';
import type { AttemptPosition } from '../../practice/schedule';
import { strings } from '../../strings';

function usePhase(runner: AttemptRunner): AttemptPhase {
  return useSyncExternalStore(
    (onChange) => runner.on('phase', onChange),
    () => runner.phase,
  );
}

/**
 * A vista da tentativa em React, só no que muda devagar (a contagem, o tempo, o compasso, a linha da
 * folha): `select` devolve um valor simples, e a tela só renderiza quando ele muda. O que muda a
 * cada casa (a nota da vez) a folha acende direto no DOM.
 */
export function useAttemptView<T extends string | number>(
  runner: AttemptRunner | undefined,
  select: (view: AttemptPosition) => T,
  idle: T,
): T {
  return useSyncExternalStore(
    (onChange) => (runner ? runner.on('view', onChange) : () => undefined),
    () => (runner ? select(runner.view) : idle),
  );
}

/**
 * A tentativa na tela de praticar (#293): começar, parar, o Clique e o fim. A música do player
 * pausa ao começar (ADR 0017: nunca dois áudios tocando ao mesmo tempo), a tela fica acesa da
 * contagem ao fim e sair da tela cancela a tentativa. `onEnd` é chamado uma vez por tentativa
 * terminada (é onde ela vai para o PC). Sem a sequência do PC ela não começa, e `error` diz por quê.
 */
export function useAttempt(
  runner: AttemptRunner = attemptRunner,
  onEnd?: (end: AttemptEnd) => void,
) {
  const phase = usePhase(runner);
  const [end, setEnd] = useState<AttemptEnd | null>(null);
  /** Por que a tentativa não começou. */
  const [error, setError] = useState<string | null>(null);
  const onEndRef = useRef(onEnd);
  useEffect(() => {
    onEndRef.current = onEnd;
  });

  useEffect(() => keepScreenOnWhilePlaying(runner), [runner]);
  useEffect(
    () =>
      runner.on('end', (e) => {
        setEnd(e);
        onEndRef.current?.(e);
      }),
    [runner],
  );
  useEffect(
    () => () => {
      runner.cancel();
    },
    [runner],
  );

  const start = useCallback(
    (req: AttemptRequest) => {
      player.getSnapshot().engine?.pause();
      setEnd(null);
      setError(null);
      runner.start(req).catch((e: unknown) => {
        setError(isApiError(e) ? e.message : strings.practice.playing.startFailed);
      });
    },
    [runner],
  );
  const stop = useCallback(() => {
    runner.stop();
  }, [runner]);
  const setClick = useCallback(
    (on: boolean) => {
      runner.setClick(on);
    },
    [runner],
  );

  /** Não começa, e diz por quê. */
  const refuse = useCallback((reason: string) => {
    setEnd(null);
    setError(reason);
  }, []);
  const clearEnd = useCallback(() => {
    setEnd(null);
    setError(null);
  }, []);

  return { runner, phase, end, error, start, refuse, stop, setClick, clearEnd };
}
