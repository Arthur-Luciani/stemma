import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { player } from '../../audio/player';
import {
  calibration as appCalibration,
  CalibrationCancelled,
  type Calibration,
  type CalibrationProgress,
} from '../../practice/Calibration';
import { micPort, type MicState, type MicPort } from '../../practice/ports/mic';
import { MicCalibrationError } from '../../practice/ports/micDetector';
import type { Latency } from '../../practice/ports/types';
import { savePracticeMic, usePracticeSettings } from './settings';

/**
 * A porta do microfone na tela (#298): o microfone é pedido só com a entrada no microfone e fica
 * ligado enquanto a tela de praticar estiver aberta; a calibração guardada neste aparelho vai para
 * a porta.
 */
export function useMic(enabled: boolean, port: MicPort = micPort): MicState {
  const portState = useSyncExternalStore(port.onStateChange, () => port.state);
  const saved = usePracticeSettings().mic;
  useEffect(() => {
    if (!enabled) return;
    void port.open();
    return () => {
      port.close();
    };
  }, [enabled, port]);
  useEffect(() => {
    port.setProfile(saved ?? null);
  }, [port, saved]);
  return portState;
}

export type MicCalibrationState =
  | { status: 'idle' }
  | { status: 'running'; progress: CalibrationProgress | null }
  | { status: 'done'; latency: Latency }
  | { status: 'failed'; reason: 'click' | 'hits' | null; found: number; total: number };

/**
 * A calibração do microfone nos Ajustes: pausa a música, toca o clique e o som do rudimento (em
 * silêncio) e depois o clique para bater junto, e guarda o perfil neste aparelho. Sair cancela.
 */
export function useMicCalibration(port: MicPort = micPort, runner: Calibration = appCalibration) {
  const [state, setState] = useState<MicCalibrationState>({ status: 'idle' });
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      runner.cancel();
    };
  }, [runner]);

  const start = useCallback(() => {
    player.getSnapshot().engine?.pause();
    setState({ status: 'running', progress: null });
    runner
      .start(port, (progress) => {
        if (alive.current) setState({ status: 'running', progress });
      })
      .then(
        (latency) => {
          if (port.profile) savePracticeMic(port.profile, new Date().toISOString());
          if (alive.current) setState({ status: 'done', latency });
        },
        (err: unknown) => {
          if (!alive.current) return;
          if (err instanceof CalibrationCancelled) setState({ status: 'idle' });
          else if (err instanceof MicCalibrationError)
            setState({
              status: 'failed',
              reason: err.reason,
              found: err.found,
              total: err.total,
            });
          else setState({ status: 'failed', reason: null, found: 0, total: 0 });
        },
      );
  }, [port, runner]);

  const cancel = useCallback(() => {
    runner.cancel();
  }, [runner]);

  return { state, start, cancel };
}
