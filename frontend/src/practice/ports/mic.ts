import type { RawMicHit } from '../../api/types';
import type { PlayedSounds, SoundKind } from '../types';
import type { Measures } from './measures';
import {
  analyzeCalibration,
  MicDetector,
  MicCalibrationError,
  type MicProfile,
} from './micDetector';
import type { Latency, CalibrationStep, CalibrationPlan, InputPort } from './types';

/**
 * A porta do microfone (#298, ADR 0039): o pad no quarto, ouvido pelo celular junto com o clique e
 * o som do rudimento que o próprio celular toca. Mede o instante e o volume de cada batida, e o PC
 * estima a força pelo volume (≈ no resultado). Onde bateu e qual mão, não.
 *
 * O microfone grava num `AudioWorklet` do contexto da tentativa, no mesmo relógio do clique. O
 * detector (`micDetector.ts`) mede o atraso do alto-falante ao microfone nos cliques da contagem,
 * tira o que o app tocou e acha as batidas. Elas ficam em `hits` como o bruto leva, ainda com o
 * atraso: quem o desconta é o PC (ADR 0040). Sem a calibração (o perfil de como este celular ouve o
 * próprio app e o volume de um toque), a porta não mede nada: ouviria o próprio som do rudimento
 * como batida.
 */

/** O que o microfone mede (o comparativo dos Ajustes lê daqui). */
export const MIC_MEASURES: Measures = {
  time: 'measured',
  accent: 'estimated',
  whereHit: false,
  hand: false,
};

export type MicState =
  /** O navegador não grava áudio (sem `getUserMedia` ou sem `AudioWorklet`). */
  | { kind: 'unsupported' }
  /** Ainda não pediu o microfone. */
  | { kind: 'closed' }
  /** Esperando a pessoa liberar o microfone. */
  | { kind: 'requesting' }
  /** O navegador negou o microfone. */
  | { kind: 'denied' }
  /** Nenhum microfone no aparelho. */
  | { kind: 'no-microphone' }
  /** Outro erro ao ligar o microfone. */
  | { kind: 'error' }
  | { kind: 'ready' };

// Constantes: a tela lê o estado por `useSyncExternalStore`, que compara por identidade.
const CLOSED: MicState = { kind: 'closed' };
const UNSUPPORTED: MicState = { kind: 'unsupported' };

/** O que a porta usa do navegador; os testes trocam por falsos. */
export interface MicEnvironment {
  getUserMedia?: (c: MediaStreamConstraints) => Promise<MediaStream>;
  /**
   * Liga o microfone ao contexto e entrega o áudio em pedaços, com o quadro do primeiro no relógio
   * do contexto. Devolve a função que desliga.
   */
  record: (
    ctx: AudioContext,
    stream: MediaStream,
    onData: (frame0: number, data: Float32Array) => void,
  ) => Promise<() => void>;
}

/** Grava 1024 amostras por mensagem, com o quadro do contexto da primeira (página de teste, #281). */
const RECORDER = `class StemmaMic extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(1024); this.n = 0; this.f0 = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    const len = ch ? ch.length : 128;
    if (this.n === 0) this.f0 = currentFrame;
    if (ch) this.buf.set(ch, this.n); else this.buf.fill(0, this.n, this.n + len);
    this.n += len;
    if (this.n >= 1024) {
      const out = this.buf;
      this.port.postMessage({ f: this.f0, d: out }, [out.buffer]);
      this.buf = new Float32Array(1024);
      this.n = 0;
    }
    return true;
  }
}
registerProcessor('stemma-mic', StemmaMic);`;

async function recordWithWorklet(
  ctx: AudioContext,
  stream: MediaStream,
  onData: (frame0: number, data: Float32Array) => void,
): Promise<() => void> {
  const url = URL.createObjectURL(new Blob([RECORDER], { type: 'application/javascript' }));
  try {
    await ctx.audioWorklet.addModule(url);
  } finally {
    URL.revokeObjectURL(url);
  }
  const source = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, 'stemma-mic', { numberOfInputs: 1, numberOfOutputs: 1 });
  // O worklet só roda ligado à saída; o ganho zero não deixa o microfone sair no alto-falante.
  const muted = ctx.createGain();
  muted.gain.value = 0;
  node.port.onmessage = (e: MessageEvent<{ f: number; d: Float32Array }>) => {
    onData(e.data.f, e.data.d);
  };
  source.connect(node);
  node.connect(muted).connect(ctx.destination);
  return () => {
    node.port.onmessage = null;
    source.disconnect();
    node.disconnect();
    muted.disconnect();
  };
}

export function browserEnvironment(): MicEnvironment {
  const md = typeof navigator === 'undefined' ? undefined : navigator.mediaDevices;
  const hasWorklet = typeof AudioWorkletNode !== 'undefined';
  return {
    getUserMedia:
      md && typeof md.getUserMedia === 'function' && hasWorklet
        ? md.getUserMedia.bind(md)
        : undefined,
    record: recordWithWorklet,
  };
}

/** Sem o processamento de voz do celular: o eco, o ganho e a redução de ruído mudam as batidas. */
const CONSTRAINTS: MediaStreamConstraints = {
  audio: {
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
    channelCount: 1,
  },
};

/** A calibração guarda até isto de áudio (s); ela dura uns 14 s. */
const MAX_RECORDING_S = 20;
/** Quanto a porta espera, no máximo, as últimas batidas depois do fim (ms). */
const MAX_DRAIN_MS = 2500;
/** O detector afirma uma batida uns milissegundos depois dela; folga além do atraso. */
const DRAIN_SLACK_MS = 120;

/** A calibração do microfone a 80 BPM: 8 tempos em silêncio e 8 cliques para bater junto. */
export const MIC_CALIB_BPM = 80;
export const MIC_CALIB_SILENT_BEATS = 8;
export const MIC_CALIB_TAPS = 8;
/** Os sons do rudimento no contratempo da parte em silêncio, um de cada, em rodízio. */
const SILENT_PART_SOUNDS: readonly SoundKind[] = ['accent', 'tap', 'grace'];

export function micPlan(): CalibrationPlan {
  const steps: CalibrationStep[] = [];
  for (let b = 0; b < MIC_CALIB_SILENT_BEATS + MIC_CALIB_TAPS; b++) {
    const phase = b < MIC_CALIB_SILENT_BEATS ? 'listen' : 'tap';
    steps.push({ beat: b, kind: b % 4 === 0 ? 'strongClick' : 'click', phase, measure: true });
    if (phase === 'listen') {
      steps.push({
        beat: b + 0.5,
        kind: SILENT_PART_SOUNDS[b % SILENT_PART_SOUNDS.length] ?? 'tap',
        phase,
        measure: true,
      });
    }
  }
  // O microfone leva uns 100 ms para começar a gravar; a última batida chega com o atraso.
  return { bpm: MIC_CALIB_BPM, leadS: 0.6, tailS: 1.4, steps };
}

export class MicPort implements InputPort {
  readonly id = 'microphone' as const;
  readonly measures = MIC_MEASURES;

  private readonly environment: () => MicEnvironment;
  private _state: MicState | null = null;
  private readonly stateListeners = new Set<() => void>();
  private stream: MediaStream | null = null;
  private request: Promise<MediaStream | null> | null = null;
  private _profile: MicProfile | null = null;
  /** Cada `start` abre uma sessão; o áudio de uma sessão antiga é descartado. */
  private session = 0;
  private disconnect: (() => void) | null = null;
  private detector: MicDetector | null = null;
  private heardHits: RawMicHit[] = [];
  private recording: Float32Array[] = [];
  private recorded = 0;
  private frame0: number | null = null;
  private rate = 48000;
  private waiters: (() => void)[] = [];
  /** Até onde (ms, já sem o atraso) as esperas de `drain` querem o áudio examinado. */
  private waitUntil: number | null = null;

  constructor(environment: () => MicEnvironment = browserEnvironment) {
    this.environment = environment;
  }

  // ------------------------------------------------------------ estado

  get state(): MicState {
    if (this._state) return this._state;
    return this.environment().getUserMedia ? CLOSED : UNSUPPORTED;
  }

  onStateChange = (cb: () => void): (() => void) => {
    this.stateListeners.add(cb);
    return () => this.stateListeners.delete(cb);
  };

  private setState(state: MicState): void {
    if (this._state?.kind === state.kind) return;
    this._state = state;
    this.stateListeners.forEach((cb) => {
      cb();
    });
  }

  /** O perfil da calibração guardado neste aparelho (ou `null`: a porta não mede). */
  get profile(): MicProfile | null {
    return this._profile;
  }

  setProfile(profile: MicProfile | null): void {
    this._profile = profile;
  }

  /**
   * Pede o microfone (o navegador pergunta na primeira vez) e deixa ligado até `close`. Só é
   * chamado com a entrada no microfone.
   */
  open(): Promise<MediaStream | null> {
    if (this.stream) return Promise.resolve(this.stream);
    if (this.request) return this.request;
    const requestMedia = this.environment().getUserMedia;
    if (!requestMedia) {
      this.setState({ kind: 'unsupported' });
      return Promise.resolve(null);
    }
    this.setState({ kind: 'requesting' });
    const request = requestMedia(CONSTRAINTS).then(
      (stream) => {
        if (this.request !== request) {
          // Fechou enquanto pedia.
          stream.getTracks().forEach((t) => {
            t.stop();
          });
          return null;
        }
        this.request = null;
        this.stream = stream;
        this.setState({ kind: 'ready' });
        return stream;
      },
      (e: unknown) => {
        if (this.request === request) this.request = null;
        const name = e instanceof Error ? e.name : '';
        this.setState(
          name === 'NotAllowedError' || name === 'SecurityError'
            ? { kind: 'denied' }
            : name === 'NotFoundError' || name === 'OverconstrainedError'
              ? { kind: 'no-microphone' }
              : { kind: 'error' },
        );
        return null;
      },
    );
    this.request = request;
    return request;
  }

  /** Desliga o microfone (ao sair da tela ou trocar de entrada): o aviso de gravação some. */
  close(): void {
    this.stop();
    this.request = null;
    this.stream?.getTracks().forEach((t) => {
      t.stop();
    });
    this.stream = null;
    this._state = null;
    this.stateListeners.forEach((cb) => {
      cb();
    });
  }

  // ------------------------------------------------------------ contrato da porta

  /** As batidas ouvidas desde o `start`, como o bruto leva. */
  get hits(): readonly RawMicHit[] {
    return this.heardHits;
  }

  async start(clock: AudioContext, played: PlayedSounds): Promise<void> {
    this.stop();
    const session = this.session;
    this.heardHits = [];
    this.recording = [];
    this.recorded = 0;
    this.frame0 = null;
    this.rate = clock.sampleRate || 48000;
    const profile = this._profile;
    this.detector = profile
      ? new MicDetector({ rate: this.rate, sounds: () => played.sounds, profile })
      : null;
    const stream = await this.open();
    if (!stream || session !== this.session) return;
    try {
      const disconnect = await this.environment().record(clock, stream, (f, d) => {
        this.receive(session, f, d);
      });
      if (session !== this.session) disconnect();
      else this.disconnect = disconnect;
    } catch {
      if (session === this.session) this.setState({ kind: 'error' });
    }
  }

  private receive(session: number, frame0: number, data: Float32Array): void {
    if (session !== this.session) return;
    this.frame0 ??= frame0;
    if (this.recorded < MAX_RECORDING_S * this.rate) {
      this.recording.push(data.slice());
      this.recorded += data.length;
    }
    const detector = this.detector;
    if (!detector) return;
    for (const b of detector.feed(frame0, data)) {
      const delay = detector.latency?.ms ?? 0;
      this.heardHits.push({
        // O detector já tirou o atraso; o bruto leva o instante gravado.
        ctx_s: (b.t + delay) / 1000,
        level_db: b.db,
        // Só o atraso medido nesta tentativa: sem clique para medir, vale a calibração, no PC.
        ...(detector.clickLevel !== null ? { mic_delay_ms: delay } : {}),
      });
    }
    this.releaseWaiters();
  }

  stop(): void {
    this.session++;
    this.disconnect?.();
    this.disconnect = null;
    this.detector = null;
    const waiters = this.waiters;
    this.waiters = [];
    waiters.forEach((r) => {
      r();
    });
  }

  private releaseWaiters(): void {
    const d = this.detector;
    if (!d || this.waitUntil === null || !d.latency) return;
    if (d.examinedUntilMs - d.latency.ms < this.waitUntil) return;
    const waiters = this.waiters;
    this.waiters = [];
    this.waitUntil = null;
    waiters.forEach((r) => {
      r();
    });
  }

  /**
   * Espera as batidas que ainda estão a caminho até `endMs` (relógio do contexto): o som chega com
   * atraso, e as últimas só são afirmadas um pouco depois do fim.
   */
  drain(endMs: number): Promise<void> {
    if (!this.detector) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((r) => r !== ready);
        resolve();
      }, MAX_DRAIN_MS);
      const ready = () => {
        clearTimeout(timer);
        resolve();
      };
      this.waitUntil = Math.max(this.waitUntil ?? -Infinity, endMs + DRAIN_SLACK_MS);
      this.waiters.push(ready);
      this.releaseWaiters();
    });
  }

  calibrationPlan(): CalibrationPlan {
    return micPlan();
  }

  /**
   * Calibra com o que gravou desde o `start`: o atraso pelo próprio clique, quanto o som do app
   * aparece na faixa das batidas e o volume de um toque. Guarda o perfil na porta.
   */
  calibrate(played: PlayedSounds): Promise<Latency> {
    const clicks = played.sounds.filter((s) => s.kind === 'click' || s.kind === 'strongClick');
    if (this.frame0 === null || this.recorded === 0) {
      return Promise.reject(new MicCalibrationError('click', 0, clicks.length));
    }
    const x = new Float32Array(this.recorded);
    let i = 0;
    for (const p of this.recording) {
      x.set(p, i);
      i += p.length;
    }
    try {
      const r = analyzeCalibration(x, this.frame0, this.rate, played.sounds);
      this._profile = r.profile;
      return Promise.resolve(r.latency);
    } catch (e) {
      return Promise.reject(e instanceof Error ? e : new Error(String(e)));
    }
  }
}

/** A porta do microfone do app (uma só: o microfone é do aparelho). */
export const micPort = new MicPort();
