import { useEffect, useSyncExternalStore } from 'react';

import { micPort, type MicState, type MicPort } from '../../practice/ports/mic';
import { usePracticeSettings } from './settings';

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
