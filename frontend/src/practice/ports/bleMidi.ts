/**
 * Bluetooth MIDI direto (#294): no Android o Chrome só enxerga a bateria pelo MIDI do sistema
 * depois que algum app abre a conexão, então a porta também conecta pela própria página, no
 * serviço BLE MIDI, e lê os pacotes daqui. O teste da #276 mostrou a TD-07 por esse caminho.
 */
export const BLE_MIDI_SERVICE = '03b80e5a-ede8-4b33-a751-6ce34ec4c700';
export const BLE_MIDI_CHARACTERISTIC = '7772e5db-3868-4112-a1a9-f2669d106bf3';

export interface MidiMessage {
  bytes: number[];
  /** ms, no relógio de `performance.now()`. */
  t: number;
}

/** O relógio do pacote tem 13 bits (ms): dá a volta a cada 8192 ms. */
const BLE_CLOCK_MS = 8192;
/** Mais que isto entre a mensagem e o fim do pacote é relógio dado a volta, não espera. */
const MAX_REWIND_MS = 1000;

/**
 * Lê um pacote BLE MIDI: cabeçalho com os 6 bits altos do relógio, depois, para cada mensagem, o
 * byte baixo do relógio, o status (que pode ser omitido, "running status") e os dados. O pacote
 * chega no instante `arrival`; cada mensagem volta no tempo o quanto o relógio dela está antes do
 * da última, para as notas de um mesmo pacote (um flam, por exemplo) não chegarem juntas.
 */
export function readBleMidiPacket(d: Uint8Array, arrival: number): MidiMessage[] {
  if (d.length < 3) return [];
  const header = d[0] ?? 0;
  let high = header & 0x3f;
  let previousLow = -1;
  const messages: { bytes: number[]; ts: number }[] = [];
  let i = 1;
  let status = 0;
  let ts = 0;
  while (i < d.length) {
    let b = d[i] ?? 0;
    if (b & 0x80) {
      // O byte baixo do relógio voltou para trás: deu a volta, e o alto anda um.
      const low = b & 0x7f;
      if (previousLow >= 0 && low < previousLow) high = (high + 1) & 0x3f;
      previousLow = low;
      ts = (high << 7) | low;
      i++;
      if (i >= d.length) break;
      b = d[i] ?? 0;
      if (b & 0x80) {
        if (b >= 0xf8) {
          // Mensagem de tempo real (relógio, start…): um byte só, não é nota.
          i++;
          continue;
        }
        status = b;
        i++;
      }
    }
    if (status === 0xf0) break; // SysEx: fora do que a porta usa.
    if (status === 0) {
      i++;
      continue;
    }
    const kind = status & 0xf0;
    const needed =
      kind === 0xc0 || kind === 0xd0 || status === 0xf1 || status === 0xf3
        ? 1
        : status >= 0xf4
          ? 0
          : 2;
    if (i + needed > d.length) break;
    messages.push({ bytes: [status, ...d.slice(i, i + needed)], ts });
    i += needed;
    if (needed === 0) status = 0;
  }
  const last = messages.at(-1);
  if (!last) return [];
  return messages.map((m) => {
    const rewind = (last.ts - m.ts + BLE_CLOCK_MS) % BLE_CLOCK_MS;
    return { bytes: m.bytes, t: arrival - (rewind < MAX_REWIND_MS ? rewind : 0) };
  });
}
