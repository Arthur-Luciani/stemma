import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { player } from '../../audio/player';
import {
  calibration as appCalibration,
  CalibrationCancelled,
  type Calibration,
  type CalibrationProgress,
} from '../../practice/Calibration';
import { CalibrationError } from '../../practice/ports/calibration';
import { midiConnection, type MidiConnection, type MidiState } from '../../practice/MidiConnection';
import { midiPort, type MidiPort } from '../../practice/ports/midi';
import type { Latency } from '../../practice/ports/types';
import { savePracticeLatency, usePracticeSettings } from './settings';

/**
 * A bateria na tela (#294, #332): o estado da conexão, e a latência guardada neste aparelho aplicada
 * à porta.
 */
export function useMidi(
  connection: MidiConnection = midiConnection,
  port: MidiPort = midiPort,
): MidiState {
  const state = useSyncExternalStore(connection.onStateChange, () => connection.state);
  const saved = usePracticeSettings().latency.midi;
  useEffect(() => {
    port.setLatency(saved ? { ms: saved.ms, spread: saved.spread } : null);
  }, [port, saved]);
  return state;
}

export type CalibrationState =
  | { status: 'idle' }
  | { status: 'running'; progress: CalibrationProgress | null }
  | { status: 'done'; latency: Latency }
  | { status: 'failed'; found: number; clicks: number };

/**
 * A calibração da porta MIDI nos Ajustes: pausa a música, toca os cliques, mede e guarda a
 * latência neste aparelho. Sair da tela cancela.
 */
export function useCalibration(port: MidiPort = midiPort, runner: Calibration = appCalibration) {
  const [state, setState] = useState<CalibrationState>({ status: 'idle' });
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
          savePracticeLatency('midi', {
            ms: latency.ms,
            spread: latency.spread,
            at: new Date().toISOString(),
            ...(latency.outputMs !== undefined ? { outputMs: latency.outputMs } : {}),
          });
          if (alive.current) setState({ status: 'done', latency });
        },
        (err: unknown) => {
          if (!alive.current) return;
          if (err instanceof CalibrationCancelled) setState({ status: 'idle' });
          else if (err instanceof CalibrationError)
            setState({ status: 'failed', found: err.found, clicks: err.clicks });
          else setState({ status: 'failed', found: 0, clicks: 0 });
        },
      );
  }, [port, runner]);

  const cancel = useCallback(() => {
    runner.cancel();
  }, [runner]);

  return { state, start, cancel };
}
