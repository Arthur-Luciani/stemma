import { midiConnection, type BleServer, type BluetoothLike } from '../practice/MidiConnection';
import {
  BLE_MIDI_CHARACTERISTIC,
  BLE_MIDI_SERVICE,
  BleMidiReader,
  writeBleMidiPackets,
} from '../practice/ports/bleMidi';

/**
 * Uma bateria falsa pelo Web Bluetooth (#332): o teste a faz "tocar" com bytes e o instante no
 * relógio de `performance.now()`, e vê o que o app mandou para ela.
 */
export class FakeDrum {
  /** Os pacotes que o app escreveu, como saíram, e as mensagens que eles levam. */
  readonly packets: number[][] = [];
  readonly received: number[][] = [];
  /** O que fazer com cada mensagem que chega (responder, por exemplo). */
  onMessage: ((bytes: number[]) => void) | null = null;
  /** Troca a escrita, para o teste segurar ou falhar uma. */
  onWrite: (() => Promise<void>) | null = null;
  readonly device: EventTarget & {
    name: string;
    gatt: { connect: () => Promise<BleServer>; disconnect: () => void };
  };
  private readonly reader = new BleMidiReader();
  private readonly characteristic: EventTarget & {
    value: DataView | null;
    startNotifications: () => Promise<void>;
    writeValueWithoutResponse: (v: BufferSource) => Promise<void>;
  };

  constructor(name = 'TD-07') {
    this.characteristic = Object.assign(new EventTarget(), {
      value: null as DataView | null,
      startNotifications: () => Promise.resolve(),
      writeValueWithoutResponse: async (v: BufferSource) => {
        const bytes = v as Uint8Array;
        await this.onWrite?.();
        this.packets.push([...bytes]);
        for (const m of this.reader.read(bytes, 0)) {
          this.received.push([...m.bytes]);
          this.onMessage?.([...m.bytes]);
        }
      },
    });
    this.device = Object.assign(new EventTarget(), {
      name,
      gatt: {
        connect: vi.fn<() => Promise<BleServer>>(() =>
          Promise.resolve({
            getPrimaryService: (uuid: string) => {
              expect(uuid).toBe(BLE_MIDI_SERVICE);
              return Promise.resolve({
                getCharacteristic: (c: string) => {
                  expect(c).toBe(BLE_MIDI_CHARACTERISTIC);
                  return Promise.resolve(this.characteristic);
                },
              });
            },
          }),
        ),
        disconnect: vi.fn<() => void>(),
      },
    });
  }

  get bluetooth(): BluetoothLike {
    return { requestDevice: () => Promise.resolve(this.device) };
  }

  /** Um pacote chegando em `timeStamp` (ms de `performance.now()`). */
  packet(bytes: ArrayLike<number>, timeStamp: number): void {
    // Com sobra em volta: o navegador entrega um pedaço de um buffer maior.
    const buffer = new Uint8Array(bytes.length + 2);
    buffer.set(Array.from(bytes), 1);
    this.characteristic.value = new DataView(buffer.buffer, 1, bytes.length);
    const e = new Event('characteristicvaluechanged');
    Object.defineProperty(e, 'timeStamp', { value: timeStamp });
    this.characteristic.dispatchEvent(e);
  }

  /** Uma mensagem inteira, em quantos pacotes ela precisar. */
  send(bytes: number[], timeStamp: number): void {
    for (const p of writeBleMidiPackets([bytes], timeStamp)) this.packet(p, timeStamp);
  }

  /** Uma nota tocada: `0x99` é nota no canal 10, o da bateria. */
  hit(note: number, velocity: number, timeStamp: number, status = 0x99): void {
    this.send([status, note, velocity], timeStamp);
  }

  /** A conexão caiu. */
  drop(): void {
    this.device.dispatchEvent(new Event('gattserverdisconnected'));
  }
}

/** `navigator.bluetooth` falso, com esta bateria na lista. */
export function stubBluetooth(drum: FakeDrum): void {
  Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: drum.bluetooth });
}

/** Uma bateria já conectada ao app, para o teste mexer. */
export async function connectDrum(drum = new FakeDrum()): Promise<FakeDrum> {
  stubBluetooth(drum);
  await midiConnection.connect();
  return drum;
}

export function unstubBluetooth(): void {
  Reflect.deleteProperty(navigator, 'bluetooth');
}
