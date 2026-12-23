import { useCallback, useEffect, useRef, useState } from 'react';

import { isApiError } from '../../api/client';
import { player } from '../../audio/player';
import { keepScreenOnWhilePlaying } from '../../audio/wakeLock';
import type { CalibrationTarget } from '../../practice/calibrationPaths';
import {
  CalibrationCancelled,
  CalibrationInterrupted,
  calibrationRunner,
  type CalibrationResult,
  type CalibrationRunner,
  type CalibrationStep,
} from '../../practice/CalibrationRunner';
import { MicCalibrationError } from '../../practice/ports/micDetector';
import { strings } from '../../strings';
import type { SavedCalibration } from './settings';

const c = strings.practice.calibration;

export type CalibrationState =
  | { status: 'idle' }
  | { status: 'running'; step: CalibrationStep }
  | { status: 'done' }
  | { status: 'failed'; message: string };

/** O motivo de não ter calibrado; o do PC já vem pronto para a tela. */
function failureText(error: unknown): string {
  if (isApiError(error)) return error.message;
  if (error instanceof MicCalibrationError) return c.failedClick(error.found, error.total);
  if (error instanceof CalibrationInterrupted) {
    return error.reason === 'drum_lost' ? c.drumLost : c.pageFrozen;
  }
  return c.failed;
}

/** O que guardar no aparelho: o `id` para citar em cada tentativa, e os números para a tela. */
export function toSaved({ calibration }: CalibrationResult): SavedCalibration {
  return {
    id: calibration.id,
    // O PC guarda o que somar às batidas; para a pessoa, é o quanto elas chegam depois.
    delay: -calibration.constant_ms,
    spread: calibration.spread_ms,
    at: new Date().toISOString(),
  };
}

/**
 * A calibração nos Ajustes (#334): pausa a música, conduz a rodada com a tela acesa e entrega o que
 * guardar. Sair da tela cancela.
 */
export function useCalibration(
  onDone: (result: CalibrationResult) => void,
  runner: CalibrationRunner = calibrationRunner,
) {
  const [state, setState] = useState<CalibrationState>({ status: 'idle' });
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  });
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      runner.cancel();
    };
  }, [runner]);
  useEffect(() => keepScreenOnWhilePlaying(runner), [runner]);

  const start = useCallback(
    (target: CalibrationTarget) => {
      player.getSnapshot().engine?.pause();
      runner
        .start(target, (step) => {
          if (alive.current) setState({ status: 'running', step });
        })
        .then(
          (result) => {
            if (!alive.current) return;
            onDoneRef.current(result);
            setState({ status: 'done' });
          },
          (error: unknown) => {
            if (!alive.current) return;
            setState(
              error instanceof CalibrationCancelled
                ? { status: 'idle' }
                : { status: 'failed', message: failureText(error) },
            );
          },
        );
    },
    [runner],
  );
  const cancel = useCallback(() => {
    runner.cancel();
  }, [runner]);

  return { state, start, cancel };
}
