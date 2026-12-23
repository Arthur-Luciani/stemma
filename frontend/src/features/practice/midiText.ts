import type { DrumSetupState } from '../../practice/DrumSetup';
import type { MidiState } from '../../practice/MidiConnection';
import { strings } from '../../strings';

const m = strings.practice.midi;

/** A linha curta da entrada MIDI na tela de praticar quando a bateria não está pronta. */
export function midiShortStatus(portState: MidiState): string | null {
  switch (portState.kind) {
    case 'connected':
      return null;
    case 'unsupported':
      return m.short.noSupport;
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
      return m.status.connected(portState.name);
    case 'unsupported':
      return m.status.noSupport;
    case 'disconnected':
      return portState.failed ? m.status.failed : m.status.disconnected;
    case 'connecting':
      return m.status.connecting;
  }
}

/** A bateria não está pronta por um motivo que pede ação (não só esperando). */
export function midiNeedsAction(portState: MidiState): boolean {
  return portState.kind === 'unsupported' || portState.kind === 'disconnected';
}

/**
 * O perfil da bateria que vai tocar a tentativa, ou por que ela ainda não toca: o som sai dela, então
 * precisa estar conectada, preparada e ser uma que o PC conhece.
 */
export function drumToPlay(
  portState: MidiState,
  setup: DrumSetupState,
): { profile: string } | { reason: string } {
  if (portState.kind !== 'connected') return { reason: m.cannotPlay.disconnected };
  switch (setup.kind) {
    case 'preparing':
      return { reason: m.cannotPlay.preparing };
    case 'ready':
      return setup.profile === null ? { reason: m.cannotPlay.unknown } : { profile: setup.profile };
    case 'failed':
      return { reason: setup.message ?? m.cannotPlay.failed };
    case 'idle':
      return { reason: m.cannotPlay.failed };
  }
}
