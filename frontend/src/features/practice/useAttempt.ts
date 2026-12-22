import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

import type { Rudiment } from '../../api/types';
import { player } from '../../audio/player';
import { keepScreenOnWhilePlaying } from '../../audio/wakeLock';
import {
  attemptEngine,
  type AttemptEnd,
  type AttemptEngine,
  type AttemptPhase,
  type AttemptRequest,
  type AttemptView,
} from '../../practice/AttemptEngine';
import type { PortId } from '../../practice/ports/measures';
import type { AudioOutput } from '../../practice/types';

function usePhase(engine: AttemptEngine): AttemptPhase {
  return useSyncExternalStore(
    (onChange) => engine.on('phase', onChange),
    () => engine.phase,
  );
}

/**
 * A vista da tentativa em React, só no que muda devagar (a contagem, o tempo, o compasso, a linha da
 * folha): `select` devolve um valor simples, e a tela só renderiza quando ele muda. O que muda a
 * cada casa (a nota da vez) a folha acende direto no DOM.
 */
export function useAttemptView<T extends string | number>(
  engine: AttemptEngine | undefined,
  select: (view: AttemptView) => T,
  idle: T,
): T {
  return useSyncExternalStore(
    (onChange) => (engine ? engine.on('view', onChange) : () => undefined),
    () => (engine ? select(engine.view) : idle),
  );
}

export interface StartAttempt {
  rudiment: Rudiment;
  bpm: number;
  bars: number;
  input: PortId;
  click: boolean;
  /** Por onde sai o som (adendo de 19/12 da ADR 0039); sem isto, o alto-falante. */
  audioOutput?: AudioOutput;
  /** A calibração de cada saída, para detectar a saída na contagem. */
  outputProfiles?: AttemptRequest['outputProfiles'];
}

/**
 * A tentativa na tela de praticar (#293): começar, parar, o Clique e o fim. A música do player
 * pausa ao começar (ADR 0017: nunca dois áudios tocando ao mesmo tempo), a tela fica acesa da
 * contagem ao fim e sair da tela cancela a tentativa. `onEnd` é chamado uma vez por tentativa
 * terminada (é onde ela vai para o PC).
 */
export function useAttempt(
  engine: AttemptEngine = attemptEngine,
  onEnd?: (end: AttemptEnd) => void,
) {
  const phase = usePhase(engine);
  const [end, setEnd] = useState<AttemptEnd | null>(null);
  const onEndRef = useRef(onEnd);
  useEffect(() => {
    onEndRef.current = onEnd;
  });

  useEffect(() => keepScreenOnWhilePlaying(engine), [engine]);
  useEffect(
    () =>
      engine.on('end', (e) => {
        setEnd(e);
        onEndRef.current?.(e);
      }),
    [engine],
  );
  useEffect(
    () => () => {
      engine.cancel();
    },
    [engine],
  );

  const start = useCallback(
    (req: StartAttempt) => {
      player.getSnapshot().engine?.pause();
      setEnd(null);
      engine.start(req);
    },
    [engine],
  );
  const stop = useCallback(() => {
    engine.stop();
  }, [engine]);
  const setClick = useCallback(
    (on: boolean) => {
      engine.setClick(on);
    },
    [engine],
  );

  const clearEnd = useCallback(() => {
    setEnd(null);
  }, []);

  return { engine, phase, end, start, stop, setClick, clearEnd };
}
