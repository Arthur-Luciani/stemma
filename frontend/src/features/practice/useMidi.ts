import { useSyncExternalStore } from 'react';

import { drumSetup, type DrumSetup, type DrumSetupState } from '../../practice/DrumSetup';
import { midiConnection, type MidiConnection, type MidiState } from '../../practice/MidiConnection';

/** O estado da conexão com a bateria, na tela (#294, #332). */
export function useMidi(connection: MidiConnection = midiConnection): MidiState {
  return useSyncExternalStore(connection.onStateChange, () => connection.state);
}

/** O estado do preparo da bateria, na tela (#334). */
export function useDrumSetup(setup: DrumSetup = drumSetup): DrumSetupState {
  return useSyncExternalStore(setup.onStateChange, () => setup.state);
}
