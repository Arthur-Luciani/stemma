import type { MidiState } from '../../practice/ports/midi';
import { strings } from '../../strings';

const m = strings.practice.midi;

/** A linha curta da entrada MIDI na tela de praticar quando a bateria não está pronta. */
export function midiShortStatus(portState: MidiState): string | null {
  switch (portState.kind) {
    case 'connected':
      return null;
    case 'unsupported':
      return m.short.noSupport;
    case 'closed':
    case 'searching':
      return m.short.searching;
    case 'denied':
      return m.short.denied;
    case 'disconnected':
      return m.short.disconnected;
    case 'connecting':
      return m.short.connecting;
  }
}

/** O estado da bateria por extenso, nos Ajustes. */
export function midiStatusText(portState: MidiState): string {
  switch (portState.kind) {
    case 'connected':
      return m.status.connected(portState.name, portState.via);
    case 'unsupported':
      return m.status.noSupport;
    case 'closed':
    case 'searching':
      return m.status.searching;
    case 'denied':
      return m.status.denied;
    case 'disconnected':
      return portState.failed ? m.status.failed : m.status.disconnected;
    case 'connecting':
      return m.status.connecting;
  }
}

/** A bateria não está pronta por um motivo que pede ação (não só esperando). */
export function midiNeedsAction(portState: MidiState): boolean {
  return (
    portState.kind === 'unsupported' ||
    portState.kind === 'denied' ||
    portState.kind === 'disconnected'
  );
}

/** Dá para conectar pelo Bluetooth agora. */
export function canConnectBluetooth(portState: MidiState): boolean {
  return (portState.kind === 'disconnected' || portState.kind === 'denied') && portState.bluetooth;
}
