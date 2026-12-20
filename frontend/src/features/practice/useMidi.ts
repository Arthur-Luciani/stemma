import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { player } from '../../audio/player';
import {
  calibration as appCalibration,
  CalibrationCancelled,
  type Calibration,
  type CalibrationProgress,
} from '../../practice/Calibration';
import { ErroCalibracao } from '../../practice/ports/calibracao';
import { portaMidi, type EstadoMidi, type PortaMidi } from '../../practice/ports/midi';
import type { Latencia } from '../../practice/ports/types';
import { savePracticeLatency, usePracticeSettings } from './settings';

/**
 * A porta MIDI na tela (#294): o estado da conexão, pedido ao navegador quando a entrada é o MIDI,
 * e a latência guardada neste aparelho aplicada à porta.
 */
export function useMidi(enabled: boolean, port: PortaMidi = portaMidi): EstadoMidi {
  const estado = useSyncExternalStore(port.aoMudarEstado, () => port.estado);
  const saved = usePracticeSettings().latency.midi;
  useEffect(() => {
    if (enabled) port.abrir();
  }, [enabled, port]);
  useEffect(() => {
    port.definirLatencia(saved ? { ms: saved.ms, variacao: saved.variacao } : null);
  }, [port, saved]);
  return estado;
}

export type CalibrationState =
  | { status: 'idle' }
  | { status: 'running'; progress: CalibrationProgress | null }
  | { status: 'done'; latencia: Latencia }
  | { status: 'failed'; encontradas: number; cliques: number };

/**
 * A calibração da porta MIDI nos Ajustes: pausa a música, toca os cliques, mede e guarda a
 * latência neste aparelho. Sair da tela cancela.
 */
export function useCalibration(port: PortaMidi = portaMidi, runner: Calibration = appCalibration) {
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
        (latencia) => {
          savePracticeLatency('midi', {
            ms: latencia.ms,
            variacao: latencia.variacao,
            at: new Date().toISOString(),
            ...(latencia.saidaMs !== undefined ? { saidaMs: latencia.saidaMs } : {}),
          });
          if (alive.current) setState({ status: 'done', latencia });
        },
        (err: unknown) => {
          if (!alive.current) return;
          if (err instanceof CalibrationCancelled) setState({ status: 'idle' });
          else if (err instanceof ErroCalibracao)
            setState({ status: 'failed', encontradas: err.encontradas, cliques: err.cliques });
          else setState({ status: 'failed', encontradas: 0, cliques: 0 });
        },
      );
  }, [port, runner]);

  const cancel = useCallback(() => {
    runner.cancel();
  }, [runner]);

  return { state, start, cancel };
}
