import type { AgendaDeSom, Batida, TipoDeSom } from '../types';
import type { Mede } from './mede';
import {
  analisarCalibracao,
  DetectorMic,
  ErroCalibracaoMic,
  forcaEstimada,
  type PerfilMic,
} from './micDetector';
import type { Latencia, PassoDeCalibracao, PlanoDeCalibracao, PortaDeEntrada } from './types';

/**
 * A porta do microfone (#298, ADR 0039): o pad no quarto, ouvido pelo celular junto com o clique e
 * o som do rudimento que o próprio celular toca. Mede o instante; a força sai do volume (estimada,
 * ≈ no resultado). Onde bateu e qual mão, não.
 *
 * O microfone grava num `AudioWorklet` do contexto da tentativa, no mesmo relógio do clique. O
 * detector (`micDetector.ts`) mede o atraso do alto-falante ao microfone nos cliques da contagem,
 * tira o que o app tocou e acha as batidas. Sem a calibração (o perfil de como este celular ouve o
 * próprio app e o volume de um toque), a porta não mede nada: ouviria o próprio som do rudimento
 * como batida.
 */

/** O que o microfone mede (o comparativo dos Ajustes lê daqui). */
export const MEDE_MICROFONE: Mede = {
  tempo: 'medido',
  acento: 'estimado',
  ondeBateu: false,
  mao: false,
};

export type EstadoMic =
  /** O navegador não grava áudio (sem `getUserMedia` ou sem `AudioWorklet`). */
  | { tipo: 'sem-suporte' }
  /** Ainda não pediu o microfone. */
  | { tipo: 'fechado' }
  /** Esperando a pessoa liberar o microfone. */
  | { tipo: 'pedindo' }
  /** O navegador negou o microfone. */
  | { tipo: 'negado' }
  /** Nenhum microfone no aparelho. */
  | { tipo: 'sem-microfone' }
  /** Outro erro ao ligar o microfone. */
  | { tipo: 'erro' }
  | { tipo: 'pronto' };

// Constantes: a tela lê o estado por `useSyncExternalStore`, que compara por identidade.
const FECHADO: EstadoMic = { tipo: 'fechado' };
const SEM_SUPORTE: EstadoMic = { tipo: 'sem-suporte' };

/** O que a porta usa do navegador; os testes trocam por falsos. */
export interface AmbienteMic {
  getUserMedia?: (c: MediaStreamConstraints) => Promise<MediaStream>;
  /**
   * Liga o microfone ao contexto e entrega o áudio em pedaços, com o quadro do primeiro no relógio
   * do contexto. Devolve a função que desliga.
   */
  gravar: (
    ctx: AudioContext,
    stream: MediaStream,
    aoReceber: (frame0: number, dados: Float32Array) => void,
  ) => Promise<() => void>;
}

/** Grava 1024 amostras por mensagem, com o quadro do contexto da primeira (página de teste, #281). */
const GRAVADOR = `class StemmaMic extends AudioWorkletProcessor {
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

async function gravarComWorklet(
  ctx: AudioContext,
  stream: MediaStream,
  aoReceber: (frame0: number, dados: Float32Array) => void,
): Promise<() => void> {
  const url = URL.createObjectURL(new Blob([GRAVADOR], { type: 'application/javascript' }));
  try {
    await ctx.audioWorklet.addModule(url);
  } finally {
    URL.revokeObjectURL(url);
  }
  const fonte = ctx.createMediaStreamSource(stream);
  const no = new AudioWorkletNode(ctx, 'stemma-mic', { numberOfInputs: 1, numberOfOutputs: 1 });
  // O worklet só roda ligado à saída; o ganho zero não deixa o microfone sair no alto-falante.
  const mudo = ctx.createGain();
  mudo.gain.value = 0;
  no.port.onmessage = (e: MessageEvent<{ f: number; d: Float32Array }>) => {
    aoReceber(e.data.f, e.data.d);
  };
  fonte.connect(no);
  no.connect(mudo).connect(ctx.destination);
  return () => {
    no.port.onmessage = null;
    fonte.disconnect();
    no.disconnect();
    mudo.disconnect();
  };
}

export function ambienteDoNavegador(): AmbienteMic {
  const md = typeof navigator === 'undefined' ? undefined : navigator.mediaDevices;
  const temWorklet = typeof AudioWorkletNode !== 'undefined';
  return {
    getUserMedia:
      md && typeof md.getUserMedia === 'function' && temWorklet
        ? md.getUserMedia.bind(md)
        : undefined,
    gravar: gravarComWorklet,
  };
}

/** Sem o processamento de voz do celular: o eco, o ganho e a redução de ruído mudam as batidas. */
const RESTRICOES: MediaStreamConstraints = {
  audio: {
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
    channelCount: 1,
  },
};

/** A calibração guarda até isto de áudio (s); ela dura uns 14 s. */
const GRAVACAO_MAX_S = 20;
/** Quanto a porta espera, no máximo, as últimas batidas depois do fim (ms). */
const DRENAR_MAX_MS = 2500;
/** O detector afirma uma batida uns milissegundos depois dela; folga além do atraso. */
const DRENAR_FOLGA_MS = 120;

/** A calibração do microfone a 80 BPM: 8 tempos em silêncio e 8 cliques para bater junto. */
export const MIC_CALIB_BPM = 80;
export const MIC_CALIB_SILENCIO = 8;
export const MIC_CALIB_TOQUES = 8;
/** Os sons do rudimento no contratempo da parte em silêncio, um de cada, em rodízio. */
const SONS_DO_SILENCIO: readonly TipoDeSom[] = ['acento', 'toque', 'enfeite'];

export function planoDoMicrofone(): PlanoDeCalibracao {
  const passos: PassoDeCalibracao[] = [];
  for (let b = 0; b < MIC_CALIB_SILENCIO + MIC_CALIB_TOQUES; b++) {
    const fase = b < MIC_CALIB_SILENCIO ? 'listen' : 'tap';
    passos.push({ batida: b, tipo: b % 4 === 0 ? 'cliqueForte' : 'clique', fase, medir: true });
    if (fase === 'listen') {
      passos.push({
        batida: b + 0.5,
        tipo: SONS_DO_SILENCIO[b % SONS_DO_SILENCIO.length] ?? 'toque',
        fase,
        medir: true,
      });
    }
  }
  // O microfone leva uns 100 ms para começar a gravar; a última batida chega com o atraso.
  return { bpm: MIC_CALIB_BPM, folgaS: 0.6, caudaS: 1.4, passos };
}

export class PortaMicrofone implements PortaDeEntrada {
  readonly id = 'microfone' as const;
  readonly mede = MEDE_MICROFONE;
  latencia: Latencia | null = null;

  private readonly ambiente: () => AmbienteMic;
  private _estado: EstadoMic | null = null;
  private readonly ouvintesEstado = new Set<() => void>();
  private readonly ouvintes = new Set<(b: Batida) => void>();
  private stream: MediaStream | null = null;
  private pedido: Promise<MediaStream | null> | null = null;
  private _perfil: PerfilMic | null = null;
  /** Cada `iniciar` abre uma sessão; o áudio de uma sessão antiga é descartado. */
  private sessao = 0;
  private desligar: (() => void) | null = null;
  private detector: DetectorMic | null = null;
  private gravacao: Float32Array[] = [];
  private gravadas = 0;
  private frame0: number | null = null;
  private taxa = 48000;
  private esperas: (() => void)[] = [];
  /** Até onde (ms, já sem o atraso) as esperas de `drenar` querem o áudio examinado. */
  private esperaAte: number | null = null;

  constructor(ambiente: () => AmbienteMic = ambienteDoNavegador) {
    this.ambiente = ambiente;
  }

  // ------------------------------------------------------------ estado

  get estado(): EstadoMic {
    if (this._estado) return this._estado;
    return this.ambiente().getUserMedia ? FECHADO : SEM_SUPORTE;
  }

  aoMudarEstado = (cb: () => void): (() => void) => {
    this.ouvintesEstado.add(cb);
    return () => this.ouvintesEstado.delete(cb);
  };

  private setEstado(estado: EstadoMic): void {
    if (this._estado?.tipo === estado.tipo) return;
    this._estado = estado;
    this.ouvintesEstado.forEach((cb) => {
      cb();
    });
  }

  /** O perfil da calibração guardado neste aparelho (ou `null`: a porta não mede). */
  get perfil(): PerfilMic | null {
    return this._perfil;
  }

  definirPerfil(perfil: PerfilMic | null): void {
    this._perfil = perfil;
  }

  /**
   * Pede o microfone (o navegador pergunta na primeira vez) e deixa ligado até `fechar`. Só é
   * chamado com a entrada no microfone.
   */
  abrir(): Promise<MediaStream | null> {
    if (this.stream) return Promise.resolve(this.stream);
    if (this.pedido) return this.pedido;
    const pedir = this.ambiente().getUserMedia;
    if (!pedir) {
      this.setEstado({ tipo: 'sem-suporte' });
      return Promise.resolve(null);
    }
    this.setEstado({ tipo: 'pedindo' });
    const pedido = pedir(RESTRICOES).then(
      (stream) => {
        if (this.pedido !== pedido) {
          // Fechou enquanto pedia.
          stream.getTracks().forEach((t) => {
            t.stop();
          });
          return null;
        }
        this.pedido = null;
        this.stream = stream;
        this.setEstado({ tipo: 'pronto' });
        return stream;
      },
      (e: unknown) => {
        if (this.pedido === pedido) this.pedido = null;
        const nome = e instanceof Error ? e.name : '';
        this.setEstado(
          nome === 'NotAllowedError' || nome === 'SecurityError'
            ? { tipo: 'negado' }
            : nome === 'NotFoundError' || nome === 'OverconstrainedError'
              ? { tipo: 'sem-microfone' }
              : { tipo: 'erro' },
        );
        return null;
      },
    );
    this.pedido = pedido;
    return pedido;
  }

  /** Desliga o microfone (ao sair da tela ou trocar de entrada): o aviso de gravação some. */
  fechar(): void {
    this.parar();
    this.pedido = null;
    this.stream?.getTracks().forEach((t) => {
      t.stop();
    });
    this.stream = null;
    this._estado = null;
    this.ouvintesEstado.forEach((cb) => {
      cb();
    });
  }

  // ------------------------------------------------------------ contrato da porta

  async iniciar(relogio: AudioContext, agenda: AgendaDeSom): Promise<void> {
    this.parar();
    const sessao = this.sessao;
    this.gravacao = [];
    this.gravadas = 0;
    this.frame0 = null;
    this.taxa = relogio.sampleRate || 48000;
    const perfil = this._perfil;
    this.latencia = perfil ? { ms: perfil.latencia, variacao: perfil.variacao } : null;
    this.detector = perfil
      ? new DetectorMic({ taxa: this.taxa, sons: () => agenda.sons, perfil })
      : null;
    const stream = await this.abrir();
    if (!stream || sessao !== this.sessao) return;
    try {
      const desligar = await this.ambiente().gravar(relogio, stream, (f, d) => {
        this.receber(sessao, f, d);
      });
      if (sessao !== this.sessao) desligar();
      else this.desligar = desligar;
    } catch {
      if (sessao === this.sessao) this.setEstado({ tipo: 'erro' });
    }
  }

  private receber(sessao: number, frame0: number, dados: Float32Array): void {
    if (sessao !== this.sessao) return;
    this.frame0 ??= frame0;
    if (this.gravadas < GRAVACAO_MAX_S * this.taxa) {
      this.gravacao.push(dados.slice());
      this.gravadas += dados.length;
    }
    const detector = this.detector;
    if (!detector) return;
    const batidas = detector.alimentar(frame0, dados);
    if (detector.latencia) this.latencia = detector.latencia;
    const toque = this._perfil?.toque ?? null;
    for (const b of batidas) {
      const batida: Batida = { t: b.t, origem: 'microfone' };
      if (toque !== null) batida.forca = forcaEstimada(b.db, toque);
      this.ouvintes.forEach((cb) => {
        cb(batida);
      });
    }
    this.soltarEsperas();
  }

  parar(): void {
    this.sessao++;
    this.desligar?.();
    this.desligar = null;
    this.detector = null;
    const esperas = this.esperas;
    this.esperas = [];
    esperas.forEach((r) => {
      r();
    });
  }

  private soltarEsperas(): void {
    const d = this.detector;
    if (!d || this.esperaAte === null || !d.latencia) return;
    if (d.examinadoAteMs - d.latencia.ms < this.esperaAte) return;
    const esperas = this.esperas;
    this.esperas = [];
    this.esperaAte = null;
    esperas.forEach((r) => {
      r();
    });
  }

  drenar(fimMs: number): Promise<void> {
    if (!this.detector) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        this.esperas = this.esperas.filter((r) => r !== pronto);
        resolve();
      }, DRENAR_MAX_MS);
      const pronto = () => {
        clearTimeout(timer);
        resolve();
      };
      this.esperaAte = Math.max(this.esperaAte ?? -Infinity, fimMs + DRENAR_FOLGA_MS);
      this.esperas.push(pronto);
      this.soltarEsperas();
    });
  }

  aoBater(cb: (b: Batida) => void): () => void {
    this.ouvintes.add(cb);
    return () => this.ouvintes.delete(cb);
  }

  planoDeCalibracao(): PlanoDeCalibracao {
    return planoDoMicrofone();
  }

  /**
   * Calibra com o que gravou desde o `iniciar`: o atraso pelo próprio clique, quanto o som do app
   * aparece na faixa das batidas e o volume de um toque. Guarda o perfil na porta.
   */
  calibrar(agenda: AgendaDeSom): Promise<Latencia> {
    const cliques = agenda.sons.filter((s) => s.tipo === 'clique' || s.tipo === 'cliqueForte');
    if (this.frame0 === null || this.gravadas === 0) {
      return Promise.reject(new ErroCalibracaoMic('clique', 0, cliques.length));
    }
    const x = new Float32Array(this.gravadas);
    let i = 0;
    for (const p of this.gravacao) {
      x.set(p, i);
      i += p.length;
    }
    try {
      const r = analisarCalibracao(x, this.frame0, this.taxa, agenda.sons);
      this._perfil = r.perfil;
      this.latencia = r.latencia;
      return Promise.resolve(r.latencia);
    } catch (e) {
      return Promise.reject(e instanceof Error ? e : new Error(String(e)));
    }
  }
}

/** A porta do microfone do app (uma só: o microfone é do aparelho). */
export const portaMicrofone = new PortaMicrofone();
