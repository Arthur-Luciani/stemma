/**
 * O pacote do Bluetooth MIDI (#294, #332): lê o que a bateria manda e monta o que vai para ela. É
 * MIDI padrão, igual para qualquer bateria: aqui ninguém sabe o que uma nota significa.
 */
export const BLE_MIDI_SERVICE = '03b80e5a-ede8-4b33-a751-6ce34ec4c700';
export const BLE_MIDI_CHARACTERISTIC = '7772e5db-3868-4112-a1a9-f2669d106bf3';

export interface MidiMessage {
  /** A mensagem inteira; um SysEx vai do `F0` ao `F7`. */
  bytes: readonly number[];
  /** ms, no relógio de `performance.now()`. */
  t: number;
  /** O carimbo do pacote (0 a 8191 ms), no relógio da bateria. */
  packetMs: number;
}

/** O relógio do pacote tem 13 bits (ms): dá a volta a cada 8192 ms. */
const BLE_CLOCK_MS = 8192;
/** Mais que isto entre a mensagem e o fim do pacote é relógio dado a volta, não espera. */
const MAX_REWIND_MS = 1000;
/** O maior SysEx que o PC aceita, em bytes: uma resposta sem fim não pode crescer para sempre. */
const MAX_SYSEX = 341;

const SYSEX_START = 0xf0;
const SYSEX_END = 0xf7;
/** Daqui para cima é tempo real (relógio, start…): um byte só, no meio de qualquer mensagem. */
const REAL_TIME = 0xf8;

const isStatus = (b: number) => b >= 0x80;

/** Quantos bytes de dados vêm depois do status. */
function dataLength(status: number): number {
  const kind = status & 0xf0;
  if (kind === 0xc0 || kind === 0xd0 || status === 0xf1 || status === 0xf3) return 1;
  return status >= 0xf4 ? 0 : 2;
}

/**
 * Lê os pacotes de uma conexão, na ordem em que chegam. Um SysEx pode vir dividido em mais de um
 * pacote (as respostas da TD-07 vieram em 1 ou 2, #324), então o leitor guarda o começo até o fim
 * chegar: cada conexão tem o seu.
 */
export class BleMidiReader {
  /** O SysEx que ainda não acabou. */
  private sysex: number[] | null = null;

  /**
   * Um pacote: cabeçalho com os 6 bits altos do relógio, depois, para cada mensagem, o byte baixo
   * do relógio, o status (que pode ser omitido, "running status") e os dados. O pacote chega no
   * instante `arrival`; cada mensagem volta no tempo o quanto o relógio dela está antes do da
   * última, para as notas de um mesmo pacote (um flam, por exemplo) não chegarem juntas.
   */
  read(d: Uint8Array, arrival: number): MidiMessage[] {
    const header = d[0] ?? 0;
    if (d.length < 2 || !isStatus(header)) return [];
    let high = header & 0x3f;
    let previousLow = -1;
    let ts = 0;
    let status = 0;
    const messages: { bytes: number[]; ts: number }[] = [];
    let i = 1;
    while (i < d.length) {
      let b = d[i] ?? 0;
      if (this.sysex && (!isStatus(b) || (b === SYSEX_END && i === d.length - 1))) {
        // O meio de um SysEx, ou o fim dele sem o carimbo que o padrão pede.
        this.collect(b, ts, messages);
        i++;
        continue;
      }
      if (isStatus(b)) {
        // O byte baixo do relógio voltou para trás: deu a volta, e o alto anda um.
        const low = b & 0x7f;
        if (previousLow >= 0 && low < previousLow) high = (high + 1) & 0x3f;
        previousLow = low;
        ts = (high << 7) | low;
        i++;
        if (i >= d.length) break;
        b = d[i] ?? 0;
        if (b >= REAL_TIME) {
          i++;
          continue;
        }
        if (b === SYSEX_START || b === SYSEX_END) {
          if (b === SYSEX_START) this.sysex = [];
          this.collect(b, ts, messages);
          status = 0;
          i++;
          continue;
        }
        if (isStatus(b)) {
          // Outra mensagem no meio de um SysEx: ele foi interrompido.
          this.sysex = null;
          status = b;
          i++;
        }
      }
      if (this.sysex) continue;
      if (status === 0) {
        i++;
        continue;
      }
      const data = d.slice(i, i + dataLength(status));
      if (data.length < dataLength(status)) break;
      if (data.some(isStatus)) {
        // Mensagem cortada: segue do próximo carimbo.
        status = 0;
        continue;
      }
      messages.push({ bytes: [status, ...data], ts });
      i += data.length;
      // Só as mensagens de canal valem para a seguinte sem repetir o status.
      if (status >= SYSEX_START) status = 0;
    }
    const last = messages.at(-1);
    if (!last) return [];
    return messages.map((m) => {
      const rewind = (last.ts - m.ts + BLE_CLOCK_MS) % BLE_CLOCK_MS;
      return {
        bytes: m.bytes,
        t: arrival - (rewind < MAX_REWIND_MS ? rewind : 0),
        packetMs: m.ts,
      };
    });
  }

  private collect(b: number, ts: number, messages: { bytes: number[]; ts: number }[]): void {
    const sysex = this.sysex;
    if (!sysex) return;
    sysex.push(b);
    if (b === SYSEX_END) messages.push({ bytes: sysex, ts });
    if (b === SYSEX_END || sysex.length >= MAX_SYSEX) this.sysex = null;
  }
}

/**
 * O maior pacote que sai (bytes). O navegador não diz quanto cabe numa escrita: 21 é o que a prova
 * #324 mandou de uma vez (um SysEx de 18 mais o cabeçalho e os carimbos), sem falha.
 */
export const MAX_PACKET = 21;

/**
 * Monta os pacotes de uma ou mais mensagens que saem juntas em `now` (ms de `performance.now()`).
 * As que cabem vão no mesmo pacote; um SysEx maior é dividido, com o carimbo só no começo e antes
 * do `F7`, como manda o padrão.
 */
export function writeBleMidiPackets(
  messages: readonly (readonly number[])[],
  now: number,
): Uint8Array<ArrayBuffer>[] {
  const ts = Math.floor(now) % BLE_CLOCK_MS;
  const header = 0x80 | (ts >> 7);
  const stamp = 0x80 | (ts & 0x7f);
  const packets: number[][] = [];
  let packet: number[] = [header];
  const flush = () => {
    if (packet.length > 1) packets.push(packet);
    packet = [header];
  };
  /** Põe bytes que não se separam, num pacote novo se não couberem neste. */
  const put = (...bytes: number[]) => {
    if (packet.length + bytes.length > MAX_PACKET) flush();
    packet.push(...bytes);
  };
  for (const message of messages) {
    if (message[0] !== SYSEX_START) {
      put(stamp, ...message);
      continue;
    }
    // Um que cabe inteiro num pacote não se divide só porque este já tem outra mensagem.
    const whole = message.length + 2;
    if (packet.length + whole > MAX_PACKET && 1 + whole <= MAX_PACKET) flush();
    put(stamp, SYSEX_START);
    for (const b of message.slice(1, -1)) put(b);
    put(stamp, SYSEX_END);
  }
  flush();
  return packets.map((p) => new Uint8Array(p));
}
