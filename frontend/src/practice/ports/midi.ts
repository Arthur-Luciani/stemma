import type { SoundSchedule, Hit } from '../types';
import { BLE_MIDI_CHARACTERISTIC, BLE_MIDI_SERVICE, readBleMidiPacket } from './bleMidi';
import { scheduledClicks, CalibrationError, measureLatency } from './calibration';
import { sampleClock, pushPair, toContextTime, type ClockPair } from './clock';
import type { Measures } from './measures';
import { pieceOfNote } from './td07';
import type { Latency, InputPort } from './types';

/**
 * A porta MIDI (#294, ADR 0039): a bateria eletrônica (Roland TD-07KV) pelo Web MIDI ou, quando
 * o Android não entrega a bateria ao Chrome, direto pelo Bluetooth da página. Cada nota vira uma
 * batida com o instante no relógio do áudio (menos a latência da calibração), a força
 * (velocity/127), a peça e a zona.
 */

/** O que o MIDI mede (o comparativo dos Ajustes lê daqui). */
export const MIDI_MEASURES: Measures = {
  time: 'measured',
  accent: 'measured',
  whereHit: true,
  hand: false,
};

/** A cada quanto a porta guarda um par dos relógios enquanto ouve (ms). */
const SAMPLE_MS = 200;

export type MidiState =
  /** O navegador não tem Web MIDI nem Web Bluetooth. */
  | { kind: 'unsupported' }
  /** Ainda não pediu o MIDI ao navegador. */
  | { kind: 'closed' }
  /** Esperando o navegador liberar o MIDI. */
  | { kind: 'searching' }
  /** O navegador negou o MIDI; ainda dá para conectar pelo Bluetooth, se houver. */
  | { kind: 'denied'; bluetooth: boolean }
  /** Nenhuma bateria conectada. `failed`: a última tentativa pelo Bluetooth deu erro. */
  | { kind: 'disconnected'; bluetooth: boolean; failed?: boolean }
  /** Conectando pelo Bluetooth. */
  | { kind: 'connecting' }
  | { kind: 'connected'; name: string; via: 'midi' | 'bluetooth' };

// --- Web Bluetooth: o mínimo que a porta usa (o TypeScript não traz esses tipos).

interface BleCharacteristic extends EventTarget {
  readonly value?: DataView | null;
  startNotifications(): Promise<unknown>;
}

interface BleServer {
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

/** O que a porta usa do navegador; os testes trocam por falsos. */
export interface MidiEnvironment {
  requestMIDIAccess?: (options?: MIDIOptions) => Promise<MIDIAccess>;
  bluetooth?: BluetoothLike;
  now: () => number;
}

export function browserEnvironment(): MidiEnvironment {
  const nav =
    typeof navigator === 'undefined'
      ? undefined
      : (navigator as Navigator & { bluetooth?: BluetoothLike });
  return {
    requestMIDIAccess:
      nav && typeof nav.requestMIDIAccess === 'function'
        ? nav.requestMIDIAccess.bind(nav)
        : undefined,
    bluetooth: nav?.bluetooth,
    now: () => performance.now(),
  };
}

const UNSUPPORTED: MidiState = { kind: 'unsupported' };
const CLOSED: MidiState = { kind: 'closed' };

interface RawHit {
  /** ms, no relógio de `performance.now()`. */
  p: number;
  force: number;
  piece?: string;
  zone?: 'head' | 'rim';
}

export class MidiPort implements InputPort {
  readonly id = 'midi' as const;
  readonly measures = MIDI_MEASURES;
  latency: Latency | null = null;

  private readonly environment: () => MidiEnvironment;
  private opened = false;
  private _state: MidiState | null = null;
  private readonly stateListeners = new Set<() => void>();
  private readonly listeners = new Set<(b: Hit) => void>();
  private access: MIDIAccess | null = null;
  private ble: { device: BleDevice; name: string } | null = null;
  private clock: AudioContext | null = null;
  private pairs: ClockPair[] = [];
  private sampler: ReturnType<typeof setInterval> | null = null;
  /** Batidas desde o `start`, no relógio do contexto, sem latência (para a calibração). */
  private rawTimes: number[] = [];

  constructor(environment: () => MidiEnvironment = browserEnvironment) {
    this.environment = environment;
  }

  // ------------------------------------------------------------ estado da conexão

  get state(): MidiState {
    if (this._state) return this._state;
    const env = this.environment();
    return env.requestMIDIAccess || env.bluetooth ? CLOSED : UNSUPPORTED;
  }

  /** Escuta as mudanças do estado da conexão (para a tela). */
  onStateChange = (cb: () => void): (() => void) => {
    this.stateListeners.add(cb);
    return () => this.stateListeners.delete(cb);
  };

  /**
   * Pede o MIDI ao navegador (uma vez) e passa a ouvir as entradas que aparecerem. O Chrome
   * pergunta se a página pode usar dispositivos MIDI; a bateria conectada aparece sozinha.
   */
  open(): void {
    if (this.opened) return;
    this.opened = true;
    const env = this.environment();
    if (!env.requestMIDIAccess) {
      this.setState(env.bluetooth ? { kind: 'disconnected', bluetooth: true } : UNSUPPORTED);
      return;
    }
    this.setState({ kind: 'searching' });
    env.requestMIDIAccess({ sysex: false }).then(
      (access) => {
        this.access = access;
        access.onstatechange = () => {
          this.attachInputs();
        };
        this.attachInputs();
      },
      () => {
        this.setState({ kind: 'denied', bluetooth: !!env.bluetooth });
      },
    );
  }

  /** Conecta a bateria direto pelo Bluetooth (precisa do toque da pessoa: o Chrome mostra a lista). */
  async connectBluetooth(): Promise<void> {
    const env = this.environment();
    if (!env.bluetooth) return;
    const before = this.state;
    this.setState({ kind: 'connecting' });
    try {
      const device = await env.bluetooth.requestDevice({
        filters: [{ services: [BLE_MIDI_SERVICE] }],
      });
      if (!device.gatt) throw new Error('sem GATT');
      const server = await device.gatt.connect();
      const service = await server.getPrimaryService(BLE_MIDI_SERVICE);
      const characteristic = await service.getCharacteristic(BLE_MIDI_CHARACTERISTIC);
      characteristic.addEventListener('characteristicvaluechanged', (e) => {
        const value = (e.target as BleCharacteristic | null)?.value;
        if (!value) return;
        const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
        for (const m of readBleMidiPacket(bytes, e.timeStamp || this.environment().now())) {
          this.receive(m.bytes, m.t);
        }
      });
      device.addEventListener('gattserverdisconnected', () => {
        if (this.ble?.device === device) this.ble = null;
        this.updateState();
      });
      await characteristic.startNotifications();
      this.ble = { device, name: device.name || 'Bateria' };
      this.opened = true;
      this.updateState();
    } catch (e) {
      // Fechar a lista do Chrome sem escolher não é erro: volta como estava.
      const cancelled = e instanceof Error && e.name === 'NotFoundError';
      if (cancelled) this.setState(before.kind === 'connecting' ? CLOSED : before);
      else this.setState({ kind: 'disconnected', bluetooth: true, failed: true });
    }
  }

  private attachInputs(): void {
    const access = this.access;
    if (!access) return;
    access.inputs.forEach((input) => {
      input.onmidimessage = (e: MIDIMessageEvent) => {
        // Com a bateria conectada direto pelo Bluetooth, o MIDI do sistema fica de fora: as
        // mesmas notas não podem entrar duas vezes.
        if (this.ble || !e.data) return;
        this.receive(e.data, e.timeStamp);
      };
    });
    this.updateState();
  }

  private updateState(): void {
    if (this.ble) {
      this.setState({ kind: 'connected', name: this.ble.name, via: 'bluetooth' });
      return;
    }
    const input = this.access
      ? [...this.access.inputs.values()].find((e) => e.state === 'connected')
      : undefined;
    if (input) {
      this.setState({ kind: 'connected', name: input.name || 'Bateria', via: 'midi' });
      return;
    }
    const env = this.environment();
    if (!this.access && this._state?.kind === 'denied') {
      this.setState({ kind: 'denied', bluetooth: !!env.bluetooth });
      return;
    }
    this.setState({ kind: 'disconnected', bluetooth: !!env.bluetooth });
  }

  private setState(state: MidiState): void {
    const current = this._state;
    if (current && JSON.stringify(current) === JSON.stringify(state)) return;
    this._state = state;
    this.stateListeners.forEach((cb) => {
      cb();
    });
  }

  // ------------------------------------------------------------ batidas

  /** Uma mensagem MIDI que chegou no instante `p` (ms, relógio de `performance.now()`). */
  receive(data: ArrayLike<number>, p: number): void {
    const status = (data[0] ?? 0) & 0xf0;
    const note = data[1] ?? 0;
    const velocity = data[2] ?? 0;
    // Nota tocada; velocity 0 é o jeito curto de soltar a nota.
    if (status !== 0x90 || velocity === 0) return;
    const where = pieceOfNote(note);
    if (where === null) return;
    this.emitHit({ p, force: velocity / 127, ...where });
  }

  private emitHit(b: RawHit): void {
    const clock = this.clock;
    if (!clock) return;
    if (this.pairs.length === 0) this.sample();
    const c = toContextTime(b.p, this.pairs);
    if (c === null) return;
    this.rawTimes.push(c);
    const hit: Hit = { t: c - (this.latency?.ms ?? 0), force: b.force, source: 'midi' };
    if (b.piece) hit.piece = b.piece;
    if (b.zone) hit.zone = b.zone;
    this.listeners.forEach((cb) => {
      cb(hit);
    });
  }

  private sample(): void {
    if (this.clock) pushPair(this.pairs, sampleClock(this.clock, this.environment().now()));
  }

  // ------------------------------------------------------------ contrato da porta

  /** A agenda não importa ao MIDI: ele não ouve o próprio app, como o microfone. */
  start(clock: AudioContext): Promise<void> {
    this.stop();
    this.open();
    this.clock = clock;
    this.pairs = [];
    this.rawTimes = [];
    this.sample();
    this.sampler = setInterval(() => {
      this.sample();
    }, SAMPLE_MS);
    return Promise.resolve();
  }

  stop(): void {
    if (this.sampler !== null) clearInterval(this.sampler);
    this.sampler = null;
    this.clock = null;
  }

  /** A latência guardada neste aparelho (ou `null` para não descontar nada). */
  setLatency(latency: Latency | null): void {
    this.latency = latency;
  }

  /** Esquece a conexão (para os testes e para pedir o MIDI de novo). */
  close(): void {
    this.stop();
    if (this.access) {
      this.access.onstatechange = null;
      this.access.inputs.forEach((e) => {
        e.onmidimessage = null;
      });
    }
    this.access = null;
    this.ble?.device.gatt?.disconnect();
    this.ble = null;
    this.opened = false;
    this._state = null;
    this.latency = null;
    this.stateListeners.forEach((cb) => {
      cb();
    });
  }

  onHit(cb: (b: Hit) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  calibrate(soundSchedule: SoundSchedule): Promise<Latency> {
    const clicks = scheduledClicks(soundSchedule);
    const measured = measureLatency(this.rawTimes, clicks);
    if (!measured) {
      const matched = measureLatency(this.rawTimes, clicks, 0)?.hits ?? 0;
      return Promise.reject(new CalibrationError(matched, clicks.length));
    }
    this.latency = measured;
    return Promise.resolve(measured);
  }
}

/** A porta MIDI do app (uma só: a conexão com a bateria vale para todas as telas). */
export const midiPort = new MidiPort();
