import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { player } from '../../audio/player';
import {
  calibration as appCalibration,
  CalibrationCancelled,
  type Calibration,
  type CalibrationProgress,
} from '../../practice/Calibration';
import { portaMicrofone, type EstadoMic, type PortaMicrofone } from '../../practice/ports/mic';
import { ErroCalibracaoMic } from '../../practice/ports/micDetector';
import type { Latencia } from '../../practice/ports/types';
import { savePracticeMic, usePracticeSettings } from './settings';

/**
 * A porta do microfone na tela (#298): o microfone é pedido só com a entrada no microfone e fica
 * ligado enquanto a tela de praticar estiver aberta; a calibração guardada neste aparelho vai para
 * a porta.
 */
export function useMic(enabled: boolean, port: PortaMicrofone = portaMicrofone): EstadoMic {
  const estado = useSyncExternalStore(port.aoMudarEstado, () => port.estado);
  const saved = usePracticeSettings().mic;
  useEffect(() => {
    if (!enabled) return;
    void port.abrir();
    return () => {
      port.fechar();
    };
  }, [enabled, port]);
  useEffect(() => {
    port.definirPerfil(saved ?? null);
  }, [port, saved]);
  return estado;
}

export type MicCalibrationState =
  | { status: 'idle' }
  | { status: 'running'; progress: CalibrationProgress | null }
  | { status: 'done'; latencia: Latencia }
  | { status: 'failed'; motivo: 'clique' | 'batidas' | null; encontradas: number; total: number };

/**
 * A calibração do microfone nos Ajustes: pausa a música, toca o clique e o som do rudimento (em
 * silêncio) e depois o clique para bater junto, e guarda o perfil neste aparelho. Sair cancela.
 */
export function useMicCalibration(
  port: PortaMicrofone = portaMicrofone,
  runner: Calibration = appCalibration,
) {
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
        (latencia) => {
          if (port.perfil) savePracticeMic(port.perfil, new Date().toISOString());
          if (alive.current) setState({ status: 'done', latencia });
        },
        (err: unknown) => {
          if (!alive.current) return;
          if (err instanceof CalibrationCancelled) setState({ status: 'idle' });
          else if (err instanceof ErroCalibracaoMic)
            setState({
              status: 'failed',
              motivo: err.motivo,
              encontradas: err.encontradas,
              total: err.total,
            });
          else setState({ status: 'failed', motivo: null, encontradas: 0, total: 0 });
        },
      );
  }, [port, runner]);

  const cancel = useCallback(() => {
    runner.cancel();
  }, [runner]);

  return { state, start, cancel };
}
