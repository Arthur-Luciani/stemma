/**
 * Uma TD-07 simulada no Web Bluetooth do navegador (#332): guarda o kit e os sons do CRASH 2 e do
 * sino da condução do kit 50, e responde às leituras como nas provas #322 e #324, partindo cada
 * resposta em dois pacotes. Trocar um timbre volta o Pitch e o Decay da peça ao padrão (#346).
 * Também guarda as notas que o app manda tocar (#333) e, com `playAlong`, bate na caixa: 8 ms depois
 * de cada nota do rudimento, ou, na calibração (#334, #349), 8 ms depois de cada clique.
 */
interface FakeTd07 {
  kit: number;
  /** O timbre, o Pitch e o Decay de cada peça, pelo endereço. */
  sounds: Record<string, number>;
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
    sounds: {
      ...{ '3 98 74 0': 94, '3 98 106 1': 0, '3 98 106 3': 100 },
      ...{ '3 98 75 0': 95, '3 98 107 1': 0, '3 98 107 3': 100 },
      ...{ '3 98 78 0': 84, '3 98 110 1': 0, '3 98 110 3': 100 },
    },
    notes: [],
    playAlong: null,
  };
  window.td07 = drum;
  const SNARE = 38;
  const RUDIMENT = 52;
  // O clique da calibração é o do tempo 1.
  const CLICK = 53;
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
      const along =
        drum.playAlong === 'rudiment' ? RUDIMENT : drum.playAlong === 'calibration' ? CLICK : null;
      if (note !== along) continue;
      setTimeout(() => {
        notify([0x80, 0x80, 0x99, SNARE, velocity]);
      }, 8);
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
      // Meio byte em cada um. Os ajustes têm sinal, em 2 bytes; o timbre tem 4.
      const value = data.reduce((v, nibble) => v * 16 + nibble, 0);
      drum.sounds[key] = data.length === 2 && value > 127 ? value - 256 : value;
      if (data.length === 4) {
        const piece = `3 98 ${String((address[2] ?? 0) + 32)}`;
        drum.sounds[`${piece} 1`] = 0;
        drum.sounds[`${piece} 3`] = 100;
      }
    } else if (key === '0 0 0 0') {
      reply(address, [drum.kit - 1]);
    } else {
      const value = drum.sounds[key] ?? 0;
      const size = data[3] ?? 0;
      reply(address, [0, 0, (value >> 4) & 15, value & 15].slice(-size));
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
