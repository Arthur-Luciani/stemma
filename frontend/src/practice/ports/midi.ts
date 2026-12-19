import type { AgendaDeSom, Batida } from '../types';
import { BLE_MIDI_CARACTERISTICA, BLE_MIDI_SERVICO, lerPacoteBleMidi } from './bleMidi';
import { cliquesDaAgenda, ErroCalibracao, medirLatencia } from './calibracao';
import { amostrarRelogio, guardarPar, paraContexto, type ParDeRelogio } from './clock';
import type { Mede } from './mede';
import { pecaDaNota } from './td07';
import type { Latencia, PortaDeEntrada } from './types';

/**
 * A porta MIDI (#294, ADR 0039): a bateria eletrônica (Roland TD-07KV) pelo Web MIDI ou, quando
 * o Android não entrega a bateria ao Chrome, direto pelo Bluetooth da página. Cada nota vira uma
 * batida com o instante no relógio do áudio (menos a latência da calibração), a força
 * (velocity/127), a peça e a zona.
 */

/** O que o MIDI mede (o comparativo dos Ajustes lê daqui). */
export const MEDE_MIDI: Mede = { tempo: 'medido', acento: 'medido', ondeBateu: true, mao: false };

/** A cada quanto a porta guarda um par dos relógios enquanto ouve (ms). */
const AMOSTRA_MS = 200;

export type EstadoMidi =
  /** O navegador não tem Web MIDI nem Web Bluetooth. */
  | { tipo: 'sem-suporte' }
  /** Ainda não pediu o MIDI ao navegador. */
  | { tipo: 'fechado' }
  /** Esperando o navegador liberar o MIDI. */
  | { tipo: 'procurando' }
  /** O navegador negou o MIDI; ainda dá para conectar pelo Bluetooth, se houver. */
  | { tipo: 'negado'; bluetooth: boolean }
  /** Nenhuma bateria conectada. `falhou`: a última tentativa pelo Bluetooth deu erro. */
  | { tipo: 'desconectado'; bluetooth: boolean; falhou?: boolean }
  /** Conectando pelo Bluetooth. */
  | { tipo: 'conectando' }
  | { tipo: 'conectado'; nome: string; via: 'midi' | 'bluetooth' };

// --- Web Bluetooth: o mínimo que a porta usa (o TypeScript não traz esses tipos).

interface BleCaracteristica extends EventTarget {
  readonly value?: DataView | null;
  startNotifications(): Promise<unknown>;
}

interface BleServidor {
  getPrimaryService(uuid: string): Promise<{
    getCharacteristic(uuid: string): Promise<BleCaracteristica>;
  }>;
}

interface BleDispositivo extends EventTarget {
  readonly name?: string;
  readonly gatt?: { connect(): Promise<BleServidor>; disconnect(): void };
}

export interface BluetoothLike {
  requestDevice(options: { filters: { services: string[] }[] }): Promise<BleDispositivo>;
}

/** O que a porta usa do navegador; os testes trocam por falsos. */
export interface AmbienteMidi {
  requestMIDIAccess?: (options?: MIDIOptions) => Promise<MIDIAccess>;
  bluetooth?: BluetoothLike;
  agora: () => number;
}

export function ambienteDoNavegador(): AmbienteMidi {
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
    agora: () => performance.now(),
  };
}

const SEM_SUPORTE: EstadoMidi = { tipo: 'sem-suporte' };
const FECHADO: EstadoMidi = { tipo: 'fechado' };

interface Bruta {
  /** ms, no relógio de `performance.now()`. */
  p: number;
  forca: number;
  peca?: string;
  zona?: 'pele' | 'aro';
}

export class PortaMidi implements PortaDeEntrada {
  readonly id = 'midi' as const;
  readonly mede = MEDE_MIDI;
  latencia: Latencia | null = null;

  private readonly ambiente: () => AmbienteMidi;
  private aberto = false;
  private _estado: EstadoMidi | null = null;
  private readonly ouvintesEstado = new Set<() => void>();
  private readonly ouvintes = new Set<(b: Batida) => void>();
  private acesso: MIDIAccess | null = null;
  private ble: { dispositivo: BleDispositivo; nome: string } | null = null;
  private relogio: AudioContext | null = null;
  private pares: ParDeRelogio[] = [];
  private amostrador: ReturnType<typeof setInterval> | null = null;
  /** Batidas desde o `iniciar`, no relógio do contexto, sem latência (para a calibração). */
  private brutas: number[] = [];

  constructor(ambiente: () => AmbienteMidi = ambienteDoNavegador) {
    this.ambiente = ambiente;
  }

  // ------------------------------------------------------------ estado da conexão

  get estado(): EstadoMidi {
    if (this._estado) return this._estado;
    const amb = this.ambiente();
    return amb.requestMIDIAccess || amb.bluetooth ? FECHADO : SEM_SUPORTE;
  }

  /** Escuta as mudanças do estado da conexão (para a tela). */
  aoMudarEstado = (cb: () => void): (() => void) => {
    this.ouvintesEstado.add(cb);
    return () => this.ouvintesEstado.delete(cb);
  };

  /**
   * Pede o MIDI ao navegador (uma vez) e passa a ouvir as entradas que aparecerem. O Chrome
   * pergunta se a página pode usar dispositivos MIDI; a bateria conectada aparece sozinha.
   */
  abrir(): void {
    if (this.aberto) return;
    this.aberto = true;
    const amb = this.ambiente();
    if (!amb.requestMIDIAccess) {
      this.setEstado(amb.bluetooth ? { tipo: 'desconectado', bluetooth: true } : SEM_SUPORTE);
      return;
    }
    this.setEstado({ tipo: 'procurando' });
    amb.requestMIDIAccess({ sysex: false }).then(
      (acesso) => {
        this.acesso = acesso;
        acesso.onstatechange = () => {
          this.ligarEntradas();
        };
        this.ligarEntradas();
      },
      () => {
        this.setEstado({ tipo: 'negado', bluetooth: !!amb.bluetooth });
      },
    );
  }

  /** Conecta a bateria direto pelo Bluetooth (precisa do toque da pessoa: o Chrome mostra a lista). */
  async conectarBluetooth(): Promise<void> {
    const amb = this.ambiente();
    if (!amb.bluetooth) return;
    const antes = this.estado;
    this.setEstado({ tipo: 'conectando' });
    try {
      const dispositivo = await amb.bluetooth.requestDevice({
        filters: [{ services: [BLE_MIDI_SERVICO] }],
      });
      if (!dispositivo.gatt) throw new Error('sem GATT');
      const servidor = await dispositivo.gatt.connect();
      const servico = await servidor.getPrimaryService(BLE_MIDI_SERVICO);
      const carac = await servico.getCharacteristic(BLE_MIDI_CARACTERISTICA);
      carac.addEventListener('characteristicvaluechanged', (e) => {
        const value = (e.target as BleCaracteristica | null)?.value;
        if (!value) return;
        const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
        for (const m of lerPacoteBleMidi(bytes, e.timeStamp || this.ambiente().agora())) {
          this.receber(m.bytes, m.t);
        }
      });
      dispositivo.addEventListener('gattserverdisconnected', () => {
        if (this.ble?.dispositivo === dispositivo) this.ble = null;
        this.atualizarEstado();
      });
      await carac.startNotifications();
      this.ble = { dispositivo, nome: dispositivo.name || 'Bateria' };
      this.aberto = true;
      this.atualizarEstado();
    } catch (e) {
      // Fechar a lista do Chrome sem escolher não é erro: volta como estava.
      const cancelou = e instanceof Error && e.name === 'NotFoundError';
      if (cancelou) this.setEstado(antes.tipo === 'conectando' ? FECHADO : antes);
      else this.setEstado({ tipo: 'desconectado', bluetooth: true, falhou: true });
    }
  }

  private ligarEntradas(): void {
    const acesso = this.acesso;
    if (!acesso) return;
    acesso.inputs.forEach((entrada) => {
      entrada.onmidimessage = (e: MIDIMessageEvent) => {
        // Com a bateria conectada direto pelo Bluetooth, o MIDI do sistema fica de fora: as
        // mesmas notas não podem entrar duas vezes.
        if (this.ble || !e.data) return;
        this.receber(e.data, e.timeStamp);
      };
    });
    this.atualizarEstado();
  }

  private atualizarEstado(): void {
    if (this.ble) {
      this.setEstado({ tipo: 'conectado', nome: this.ble.nome, via: 'bluetooth' });
      return;
    }
    const entrada = this.acesso
      ? [...this.acesso.inputs.values()].find((e) => e.state === 'connected')
      : undefined;
    if (entrada) {
      this.setEstado({ tipo: 'conectado', nome: entrada.name || 'Bateria', via: 'midi' });
      return;
    }
    const amb = this.ambiente();
    if (!this.acesso && this._estado?.tipo === 'negado') {
      this.setEstado({ tipo: 'negado', bluetooth: !!amb.bluetooth });
      return;
    }
    this.setEstado({ tipo: 'desconectado', bluetooth: !!amb.bluetooth });
  }

  private setEstado(estado: EstadoMidi): void {
    const atual = this._estado;
    if (atual && JSON.stringify(atual) === JSON.stringify(estado)) return;
    this._estado = estado;
    this.ouvintesEstado.forEach((cb) => {
      cb();
    });
  }

  // ------------------------------------------------------------ batidas

  /** Uma mensagem MIDI que chegou no instante `p` (ms, relógio de `performance.now()`). */
  receber(data: ArrayLike<number>, p: number): void {
    const status = (data[0] ?? 0) & 0xf0;
    const nota = data[1] ?? 0;
    const velocity = data[2] ?? 0;
    // Nota tocada; velocity 0 é o jeito curto de soltar a nota.
    if (status !== 0x90 || velocity === 0) return;
    const onde = pecaDaNota(nota);
    if (onde === null) return;
    this.bater({ p, forca: velocity / 127, ...onde });
  }

  private bater(b: Bruta): void {
    const relogio = this.relogio;
    if (!relogio) return;
    if (this.pares.length === 0) this.amostrar();
    const c = paraContexto(b.p, this.pares);
    if (c === null) return;
    this.brutas.push(c);
    const batida: Batida = { t: c - (this.latencia?.ms ?? 0), forca: b.forca, origem: 'midi' };
    if (b.peca) batida.peca = b.peca;
    if (b.zona) batida.zona = b.zona;
    this.ouvintes.forEach((cb) => {
      cb(batida);
    });
  }

  private amostrar(): void {
    if (this.relogio)
      guardarPar(this.pares, amostrarRelogio(this.relogio, this.ambiente().agora()));
  }

  // ------------------------------------------------------------ contrato da porta

  /** A agenda não importa ao MIDI: ele não ouve o próprio app, como o microfone. */
  iniciar(relogio: AudioContext): Promise<void> {
    this.parar();
    this.abrir();
    this.relogio = relogio;
    this.pares = [];
    this.brutas = [];
    this.amostrar();
    this.amostrador = setInterval(() => {
      this.amostrar();
    }, AMOSTRA_MS);
    return Promise.resolve();
  }

  parar(): void {
    if (this.amostrador !== null) clearInterval(this.amostrador);
    this.amostrador = null;
    this.relogio = null;
  }

  /** A latência guardada neste aparelho (ou `null` para não descontar nada). */
  definirLatencia(latencia: Latencia | null): void {
    this.latencia = latencia;
  }

  /** Esquece a conexão (para os testes e para pedir o MIDI de novo). */
  fechar(): void {
    this.parar();
    if (this.acesso) {
      this.acesso.onstatechange = null;
      this.acesso.inputs.forEach((e) => {
        e.onmidimessage = null;
      });
    }
    this.acesso = null;
    this.ble?.dispositivo.gatt?.disconnect();
    this.ble = null;
    this.aberto = false;
    this._estado = null;
    this.latencia = null;
    this.ouvintesEstado.forEach((cb) => {
      cb();
    });
  }

  aoBater(cb: (b: Batida) => void): () => void {
    this.ouvintes.add(cb);
    return () => this.ouvintes.delete(cb);
  }

  calibrar(agenda: AgendaDeSom): Promise<Latencia> {
    const cliques = cliquesDaAgenda(agenda);
    const medida = medirLatencia(this.brutas, cliques);
    if (!medida) {
      const casadas = medirLatencia(this.brutas, cliques, 0)?.batidas ?? 0;
      return Promise.reject(new ErroCalibracao(casadas, cliques.length));
    }
    this.latencia = medida;
    return Promise.resolve(medida);
  }
}

/** A porta MIDI do app (uma só: a conexão com a bateria vale para todas as telas). */
export const portaMidi = new PortaMidi();
