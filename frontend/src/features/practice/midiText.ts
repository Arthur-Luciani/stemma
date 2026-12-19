import type { EstadoMidi } from '../../practice/ports/midi';
import { strings } from '../../strings';

const m = strings.practice.midi;

/** A linha curta da entrada MIDI na tela de praticar quando a bateria não está pronta. */
export function midiShortStatus(estado: EstadoMidi): string | null {
  switch (estado.tipo) {
    case 'conectado':
      return null;
    case 'sem-suporte':
      return m.short.noSupport;
    case 'fechado':
    case 'procurando':
      return m.short.searching;
    case 'negado':
      return m.short.denied;
    case 'desconectado':
      return m.short.disconnected;
    case 'conectando':
      return m.short.connecting;
  }
}

/** O estado da bateria por extenso, nos Ajustes. */
export function midiStatusText(estado: EstadoMidi): string {
  switch (estado.tipo) {
    case 'conectado':
      return m.status.connected(estado.nome, estado.via);
    case 'sem-suporte':
      return m.status.noSupport;
    case 'fechado':
    case 'procurando':
      return m.status.searching;
    case 'negado':
      return m.status.denied;
    case 'desconectado':
      return estado.falhou ? m.status.failed : m.status.disconnected;
    case 'conectando':
      return m.status.connecting;
  }
}

/** A bateria não está pronta por um motivo que pede ação (não só esperando). */
export function midiNeedsAction(estado: EstadoMidi): boolean {
  return (
    estado.tipo === 'sem-suporte' || estado.tipo === 'negado' || estado.tipo === 'desconectado'
  );
}

/** Dá para conectar pelo Bluetooth agora. */
export function canConnectBluetooth(estado: EstadoMidi): boolean {
  return (estado.tipo === 'desconectado' || estado.tipo === 'negado') && estado.bluetooth;
}
