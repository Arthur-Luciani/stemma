import {
  BLE_MIDI_CHARACTERISTIC,
  BLE_MIDI_SERVICE,
  BleMidiReader,
  writeBleMidiPackets,
  type MidiMessage,
} from './ports/bleMidi';

/**
 * A conexão com a bateria (#332, ADR 0040): conecta pelo Bluetooth e manda e recebe bytes MIDI
 * padrão, com a hora da chegada em `performance.now()`. Não sabe que bateria é nem o que cada nota
 * significa. É uma só, usada pelas batidas, pelo preparo e pelo som. Fica fora do React: a tela só
 * escuta o estado.
 */

export type MidiState =
  /** O navegador não tem Web Bluetooth. */
  | { kind: 'unsupported' }
  /** Nenhuma bateria conectada. `failed`: a última tentativa deu erro. */
  | { kind: 'disconnected'; failed?: boolean }
  | { kind: 'connecting' }
  | { kind: 'connected'; name: string };

// --- Web Bluetooth: o mínimo que a conexão usa (o TypeScript não traz esses tipos).

interface BleCharacteristic extends EventTarget {
  readonly value?: DataView | null;
  startNotifications(): Promise<unknown>;
  writeValueWithoutResponse(value: BufferSource): Promise<void>;
}

export interface BleServer {
  getPrimaryService(uuid: string): Promise<{
    getCharacteristic(uuid: string): Promise<BleCharacteristic>;
  }>;
}

interface BleDevice extends EventTarget {
  readonly name?: string;
  readonly gatt?: { connect(): Promise<BleServer>; disconnect(): void };
}

export interface BluetoothLike {
  requestDevice(options: { filters: { services: string[] }[] }): Promise<BleDevice>;
}

/** O que a conexão usa do navegador; os testes trocam por falsos. */
export interface MidiEnvironment {
  bluetooth?: BluetoothLike;
  now: () => number;
}

export function browserEnvironment(): MidiEnvironment {
  return {
    bluetooth:
      typeof navigator === 'undefined'
        ? undefined
        : (navigator as Navigator & { bluetooth?: BluetoothLike }).bluetooth,
    now: () => performance.now(),
  };
}

/** Quando uma escrita começou e acabou, em ms de `performance.now()`. */
export interface MidiWrite {
  calledMs: number;
  doneMs: number;
}

export class MidiDisconnectedError extends Error {
  constructor() {
    super('A bateria não está conectada.');
    this.name = 'MidiDisconnectedError';
  }
}

interface Link {
  device: BleDevice;
  characteristic: BleCharacteristic;
}

export class MidiConnection {
  private readonly environment: () => MidiEnvironment;
  /** O estado desde a primeira conexão; antes, depende só do navegador. */
  private _state: MidiState | null = null;
  private link: Link | null = null;
  /** Muda a cada conexão pedida ou desfeita: a que ficou para trás não mexe no estado. */
  private attempt = 0;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly stateListeners = new Set<() => void>();
  private readonly messageListeners = new Set<(m: MidiMessage) => void>();

  constructor(environment: () => MidiEnvironment = browserEnvironment) {
    this.environment = environment;
  }

  get state(): MidiState {
    return this._state ?? (this.environment().bluetooth ? DISCONNECTED : UNSUPPORTED);
  }

  /** Escuta as mudanças do estado (para a tela e o preparo). */
  onStateChange = (cb: () => void): (() => void) => {
    this.stateListeners.add(cb);
    return () => this.stateListeners.delete(cb);
  };

  /** Escuta tudo o que a bateria manda, fora as mensagens de tempo real. */
  onMessage(cb: (m: MidiMessage) => void): () => void {
    this.messageListeners.add(cb);
    return () => this.messageListeners.delete(cb);
  }

  /** Conecta a bateria (precisa do toque da pessoa: o Chrome mostra a lista de aparelhos). */
  async connect(): Promise<void> {
    const { bluetooth } = this.environment();
    if (!bluetooth || this.link || this.state.kind === 'connecting') return;
    const before = this.state;
    const attempt = ++this.attempt;
    const isCurrent = () => attempt === this.attempt;
    let device: BleDevice | undefined;
    this.setState({ kind: 'connecting' });
    try {
      device = await bluetooth.requestDevice({ filters: [{ services: [BLE_MIDI_SERVICE] }] });
      const characteristic = await this.listen(device, isCurrent);
      if (!isCurrent()) {
        device.gatt?.disconnect();
        return;
      }
      this.link = { device, characteristic };
      this.setState({ kind: 'connected', name: device.name || 'Bateria' });
    } catch (e) {
      device?.gatt?.disconnect();
      if (!isCurrent()) return;
      // Fechar a lista do Chrome sem escolher não é erro: volta como estava.
      const cancelled = e instanceof Error && e.name === 'NotFoundError';
      this.setState(cancelled ? before : { kind: 'disconnected', failed: true });
    }
  }

  /** Abre o serviço MIDI do aparelho e passa a ouvir o que ele manda. */
  private async listen(device: BleDevice, isCurrent: () => boolean): Promise<BleCharacteristic> {
    if (!device.gatt) throw new Error('sem GATT');
    const drop = { happened: false };
    device.addEventListener(
      'gattserverdisconnected',
      () => {
        drop.happened = true;
        if (this.link?.device === device && isCurrent()) this.close();
      },
      { once: true },
    );
    const server = await device.gatt.connect();
    const service = await server.getPrimaryService(BLE_MIDI_SERVICE);
    const characteristic = await service.getCharacteristic(BLE_MIDI_CHARACTERISTIC);
    const reader = new BleMidiReader();
    characteristic.addEventListener('characteristicvaluechanged', (e) => {
      const value = (e.target as BleCharacteristic | null)?.value;
      if (!value || !isCurrent()) return;
      const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
      for (const m of reader.read(bytes, e.timeStamp || this.environment().now())) {
        for (const cb of this.messageListeners) cb(m);
      }
    });
    await characteristic.startNotifications();
    // Caiu enquanto conectava: o aviso veio antes de haver conexão para desfazer.
    if (drop.happened) throw new Error('a conexão caiu');
    return characteristic;
  }

  /**
   * Manda mensagens que saem juntas, depois das que já estão na fila: o Bluetooth aceita uma escrita
   * por vez, e um SysEx dividido não pode ter outra mensagem no meio. Rejeita se a bateria não está
   * conectada ou caiu antes de elas saírem.
   */
  send(...messages: (readonly number[])[]): Promise<MidiWrite> {
    const link = this.link;
    const write = async (): Promise<MidiWrite> => {
      const { now } = this.environment();
      const calledMs = now();
      for (const packet of writeBleMidiPackets(messages, calledMs)) {
        if (!link || this.link !== link) throw new MidiDisconnectedError();
        await link.characteristic.writeValueWithoutResponse(packet);
      }
      return { calledMs, doneMs: now() };
    };
    const written = this.queue.then(write);
    this.queue = written.catch(() => undefined);
    return written;
  }

  /** Desfaz a conexão, se houver. */
  close(): void {
    const link = this.link;
    this.attempt++;
    this.link = null;
    // As escritas de uma conexão que caiu não seguram as da próxima.
    this.queue = Promise.resolve();
    link?.device.gatt?.disconnect();
    if (this._state) this.setState(null);
  }

  private setState(state: MidiState | null): void {
    this._state = state;
    for (const cb of this.stateListeners) cb();
  }
}

const UNSUPPORTED: MidiState = { kind: 'unsupported' };
const DISCONNECTED: MidiState = { kind: 'disconnected' };

/** A conexão do app: uma só, que vale para todas as telas. */
export const midiConnection = new MidiConnection();
