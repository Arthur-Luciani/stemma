import type { RawMidiHit } from '../api/types';
import type { MidiConnection } from './MidiConnection';
import type { MidiMessage } from './ports/bleMidi';
import { isNoteOn, toHex } from './ports/midiBytes';

/**
 * Grava as batidas da bateria como chegaram (#332, ADR 0040): a hora, os bytes e o carimbo do
 * pacote. Não diz que peça foi, não converte relógio e não desconta calibração: isso é do PC.
 *
 * Só as notas tocadas entram. Uma nota solta não é batida em nenhuma bateria, e guardar as duas
 * dobraria o bruto de uma tentativa longa, que tem limite no PC.
 */
export class HitRecorder {
  private readonly connection: MidiConnection;
  private recorded: RawMidiHit[] = [];
  private unlisten: (() => void) | null = null;

  constructor(connection: MidiConnection) {
    this.connection = connection;
  }

  /** As batidas desde o `start`, na ordem em que chegaram. */
  get hits(): readonly RawMidiHit[] {
    return this.recorded;
  }

  /** Começa uma gravação nova; `onHit` avisa de cada batida gravada. */
  start(onHit?: (m: MidiMessage) => void): void {
    this.stop();
    this.recorded = [];
    this.unlisten = this.connection.onMessage((m) => {
      if (!isNoteOn(m.bytes)) return;
      this.recorded.push({ perf_ms: m.t, midi: toHex(m.bytes), packet_ms: m.packetMs });
      onHit?.(m);
    });
  }

  /** Para de gravar; o que foi gravado continua em `hits` até o próximo `start`. */
  stop(): void {
    this.unlisten?.();
    this.unlisten = null;
  }
}
