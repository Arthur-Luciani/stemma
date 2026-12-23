/**
 * Uma TD-07 simulada no Web Bluetooth do navegador (#332): guarda o kit e os timbres do CRASH 2 do
 * kit 50, e responde às leituras como nas provas #322 e #324, partindo cada resposta em dois pacotes.
 * Também guarda as notas que o app manda tocar (#333) e, com `playAlong`, bate na caixa: 8 ms depois
 * de cada nota do rudimento, ou, na calibração (#334), 8 ms depois do meio de cada dois cliques.
 */
interface FakeTd07 {
  kit: number;
  timbres: Record<string, number>;
  /** O que o app mandou tocar: nota, força e a hora da chegada (`performance.now()`). */
  notes: { note: number; velocity: number; at: number }[];
  playAlong: 'rudiment' | 'calibration' | null;
}

declare global {
  interface Window {
    td07: FakeTd07;
  }
}

/** Roda no navegador, antes do app (`addInitScript`): não pode usar nada de fora dela. */
export function installFakeTd07(): void {
  const drum: FakeTd07 = {
    kit: 12,
    timbres: { '3 98 74 0': 94, '3 98 75 0': 95 },
    notes: [],
    playAlong: null,
  };
  window.td07 = drum;
  const SNARE = 38;
  const RUDIMENT = 52;
  const CLICK = 57;
  /** Meio caminho entre dois cliques da rodada: um tempo a 70 BPM (ms). */
  const BETWEEN_CLICKS = 60000 / 70;
  const HEAD = [0xf0, 0x41, 0x10, 0, 0, 0, 0x75];
  const characteristic = Object.assign(new EventTarget(), {
    value: null as DataView | null,
    startNotifications: () => Promise.resolve(),
    writeValueWithoutResponse: (packet: Uint8Array) => {
      receive([...packet]);
      return Promise.resolve();
    },
  });
  const notify = (bytes: number[]) => {
    characteristic.value = new DataView(new Uint8Array(bytes).buffer);
    characteristic.dispatchEvent(new Event('characteristicvaluechanged'));
  };
  const reply = (address: number[], data: number[]) => {
    const body = [...address, ...data];
    const checksum = (128 - (body.reduce((a, b) => a + b, 0) % 128)) % 128;
    const message = [...HEAD, 0x12, ...body, checksum];
    setTimeout(() => {
      notify([0x80, 0x80, ...message.slice(0, 10)]);
      setTimeout(() => {
        notify([0x80, ...message.slice(10), 0x81, 0xf7]);
      }, 10);
    }, 20);
  };
  // Os toques que caem juntos vêm no mesmo pacote: um cabeçalho e, para cada um, carimbo e 3 bytes.
  const play = (packet: number[]) => {
    for (let i = 2; i + 2 < packet.length; i += 4) {
      const [, note = 0, velocity = 0] = packet.slice(i, i + 3);
      drum.notes.push({ note, velocity, at: performance.now() });
      const wait =
        drum.playAlong === 'rudiment' && note === RUDIMENT
          ? 0
          : drum.playAlong === 'calibration' && note === CLICK
            ? BETWEEN_CLICKS
            : null;
      if (wait === null) continue;
      setTimeout(() => {
        notify([0x80, 0x80, 0x99, SNARE, velocity]);
      }, wait + 8);
    }
  };
  // As mensagens do preparo cabem num pacote: cabeçalho, carimbo, mensagem (e carimbo antes do F7).
  const receive = (packet: number[]) => {
    const message = packet.slice(2);
    if (message[0] === 0x99) {
      play(packet);
      return;
    }
    if (message[0] === 0xc9) {
      drum.kit = (message[1] ?? 0) + 1;
      return;
    }
    const command = message[7];
    const address = message.slice(8, 12);
    const data = message.slice(12, -3);
    const key = address.join(' ');
    if (command === 0x12) {
      drum.timbres[key] = (data[2] ?? 0) * 16 + (data[3] ?? 0);
    } else if (key === '0 0 0 0') {
      reply(address, [drum.kit - 1]);
    } else {
      const timbre = drum.timbres[key] ?? 0;
      reply(address, [0, 0, timbre >> 4, timbre & 15]);
    }
  };
  const device = Object.assign(new EventTarget(), {
    name: 'TD-07',
    gatt: {
      connect: () =>
        Promise.resolve({
          getPrimaryService: () =>
            Promise.resolve({ getCharacteristic: () => Promise.resolve(characteristic) }),
        }),
      disconnect: () => undefined,
    },
  });
  Object.defineProperty(navigator, 'bluetooth', {
    configurable: true,
    value: { requestDevice: () => Promise.resolve(device) },
  });
}
