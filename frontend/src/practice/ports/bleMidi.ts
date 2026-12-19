/**
 * Bluetooth MIDI direto (#294): no Android o Chrome só enxerga a bateria pelo MIDI do sistema
 * depois que algum app abre a conexão, então a porta também conecta pela própria página, no
 * serviço BLE MIDI, e lê os pacotes daqui. O teste da #276 mostrou a TD-07 por esse caminho.
 */
export const BLE_MIDI_SERVICO = '03b80e5a-ede8-4b33-a751-6ce34ec4c700';
export const BLE_MIDI_CARACTERISTICA = '7772e5db-3868-4112-a1a9-f2669d106bf3';

export interface MensagemMidi {
  bytes: number[];
  /** ms, no relógio de `performance.now()`. */
  t: number;
}

/** O relógio do pacote tem 13 bits (ms): dá a volta a cada 8192 ms. */
const RELOGIO_BLE = 8192;
/** Mais que isto entre a mensagem e o fim do pacote é relógio dado a volta, não espera. */
const RECUO_MAX_MS = 1000;

/**
 * Lê um pacote BLE MIDI: cabeçalho com os 6 bits altos do relógio, depois, para cada mensagem, o
 * byte baixo do relógio, o status (que pode ser omitido, "running status") e os dados. O pacote
 * chega no instante `chegada`; cada mensagem volta no tempo o quanto o relógio dela está antes do
 * da última, para as notas de um mesmo pacote (um flam, por exemplo) não chegarem juntas.
 */
export function lerPacoteBleMidi(d: Uint8Array, chegada: number): MensagemMidi[] {
  if (d.length < 3) return [];
  const header = d[0] ?? 0;
  let alto = header & 0x3f;
  let baixoAntes = -1;
  const lidas: { bytes: number[]; ts: number }[] = [];
  let i = 1;
  let status = 0;
  let ts = 0;
  while (i < d.length) {
    let b = d[i] ?? 0;
    if (b & 0x80) {
      // O byte baixo do relógio voltou para trás: deu a volta, e o alto anda um.
      const baixo = b & 0x7f;
      if (baixoAntes >= 0 && baixo < baixoAntes) alto = (alto + 1) & 0x3f;
      baixoAntes = baixo;
      ts = (alto << 7) | baixo;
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
    const tipo = status & 0xf0;
    const precisa =
      tipo === 0xc0 || tipo === 0xd0 || status === 0xf1 || status === 0xf3
        ? 1
        : status >= 0xf4
          ? 0
          : 2;
    if (i + precisa > d.length) break;
    lidas.push({ bytes: [status, ...d.slice(i, i + precisa)], ts });
    i += precisa;
    if (precisa === 0) status = 0;
  }
  const ultima = lidas.at(-1);
  if (!ultima) return [];
  return lidas.map((m) => {
    const recuo = (ultima.ts - m.ts + RELOGIO_BLE) % RELOGIO_BLE;
    return { bytes: m.bytes, t: chegada - (recuo < RECUO_MAX_MS ? recuo : 0) };
  });
}
