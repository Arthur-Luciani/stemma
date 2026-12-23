import type { SentSound } from '../api/types';
import type { MidiConnection } from './MidiConnection';
import { fromHex } from './ports/midiBytes';
import type { DueSound, SoundOutput } from './SoundScheduler';

/**
 * A própria bateria toca (#333, ADR 0040): manda os bytes que o PC deixou prontos, na hora de cada
 * som, e registra cada escrita. O relógio é o `performance.now()`, o mesmo em que as batidas chegam.
 */
export class DrumMidiOutput implements SoundOutput {
  // Na hora, sem carimbo no futuro: adiantar não ajudou, e a TD-07 parece ignorar o carimbo (#322).
  readonly lookaheadMs = 0;
  /** O maior atraso de uma escrita na #322 foi de 18 ms; um tropeço da página ainda cabe. */
  readonly maxLateMs = 50;
  /** O que saiu, como o bruto leva: sem `done_ms`, a escrita falhou. */
  readonly sent: SentSound[] = [];
  readonly now: () => number;
  readonly heard: () => number;
  private readonly connection: MidiConnection;

  constructor(connection: MidiConnection, now: () => number) {
    this.connection = connection;
    this.now = now;
    this.heard = now;
  }

  /** Os que caem juntos (o clique e a nota) vão numa escrita só: o Bluetooth aceita uma por vez. */
  async play(sounds: readonly DueSound[]): Promise<void> {
    const called = this.now();
    const entries = sounds.map((s): SentSound => ({ i: s.i, planned_ms: s.at, called_ms: called }));
    this.sent.push(...entries);
    try {
      const write = await this.connection.send(...sounds.map((s) => fromHex(s.sound.midi ?? '')));
      for (const e of entries) {
        e.called_ms = write.calledMs;
        e.done_ms = write.doneMs;
      }
    } catch {
      // Fica registrada sem o fim. Se a bateria caiu, quem encerra a tentativa é a conexão.
    }
  }

  cutClicks(): void {
    // Nada fica esperando: cada som sai na hora dele.
  }
}
