import { CALIB_BPM, CALIB_CLIQUES, CALIB_CONTAGEM } from './ports/calibracao';
import type { Latencia, PortaDeEntrada } from './ports/types';
import { renderSounds } from './sounds';
import type { SomAgendado } from './types';

/**
 * A calibração da entrada (#294): um compasso de contagem e alguns cliques num `AudioContext`
 * próprio, aberto só enquanto mede; a pessoa bate junto e a porta mede quanto as batidas chegam
 * depois do clique. Fora do React, como o motor da tentativa.
 */

/** Folga entre o toque em Calibrar e o primeiro clique (s). */
const LEAD_S = 0.15;
/** Depois do último clique, espera meio tempo pela última batida antes de medir. */
const TAIL_BEATS = 0.6;
const TICK_MS = 40;

export interface CalibrationProgress {
  /** Contando (o compasso antes) ou medindo. */
  phase: 'count' | 'measure';
  /** Clique da vez: 1 a 4 na contagem, 1 a 12 medindo. */
  n: number;
  total: number;
}

export class CalibrationCancelled extends Error {
  constructor() {
    super('Calibração cancelada.');
    this.name = 'CalibrationCancelled';
  }
}

export interface CalibrationOptions {
  createContext?: () => AudioContext;
}

export class Calibration {
  private readonly createContext: () => AudioContext;
  private stopRun: (() => void) | null = null;

  constructor(options: CalibrationOptions = {}) {
    this.createContext = options.createContext ?? (() => new AudioContext());
  }

  get running(): boolean {
    return this.stopRun !== null;
  }

  /**
   * Toca os cliques e mede (chamar a partir de um toque: o navegador exige o gesto para o áudio).
   * Rejeita com `CalibrationCancelled` se cancelada, ou com o erro da porta se poucas batidas
   * casaram com o clique.
   */
  start(
    port: PortaDeEntrada,
    onProgress: (p: CalibrationProgress) => void = () => undefined,
  ): Promise<Latencia> {
    this.cancel();
    const ctx = this.createContext();
    void ctx.resume();
    const out = ctx.createGain();
    out.connect(ctx.destination);
    const sounds = renderSounds(ctx);
    const beatS = 60 / CALIB_BPM;
    const t0 = ctx.currentTime + LEAD_S;
    const total = CALIB_CONTAGEM + CALIB_CLIQUES;
    const sources: AudioBufferSourceNode[] = [];
    const sons: SomAgendado[] = [];
    for (let k = 0; k < total; k++) {
      const at = t0 + k * beatS;
      const tipo = k % CALIB_CONTAGEM === 0 ? 'cliqueForte' : 'clique';
      const source = ctx.createBufferSource();
      source.buffer = sounds[tipo];
      source.connect(out);
      source.start(at);
      sources.push(source);
      // Só os cliques depois da contagem entram na medida.
      if (k >= CALIB_CONTAGEM) sons.push({ t: at * 1000, tipo });
    }
    const agenda = { sons };
    void port.iniciar(ctx, agenda);

    return new Promise<Latencia>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      let last = '';
      let closed = false;
      const close = () => {
        if (closed) return;
        closed = true;
        if (timer !== null) clearTimeout(timer);
        timer = null;
        this.stopRun = null;
        port.parar();
        for (const s of sources) {
          try {
            s.stop();
          } catch {
            // Já tocou.
          }
          s.disconnect();
        }
        out.disconnect();
        ctx.close().catch(() => undefined);
      };
      this.stopRun = () => {
        close();
        reject(new CalibrationCancelled());
      };
      const tick = () => {
        const k = Math.floor((ctx.currentTime - t0) / beatS);
        if (ctx.currentTime >= t0 + (total - 1 + TAIL_BEATS) * beatS) {
          port.calibrar(agenda).then(
            (lat) => {
              if (closed) return;
              close();
              resolve(lat);
            },
            (err: unknown) => {
              if (closed) return;
              close();
              reject(err instanceof Error ? err : new Error(String(err)));
            },
          );
          return;
        }
        const p: CalibrationProgress =
          k < CALIB_CONTAGEM
            ? { phase: 'count', n: Math.max(1, k + 1), total: CALIB_CONTAGEM }
            : {
                phase: 'measure',
                n: Math.min(CALIB_CLIQUES, k - CALIB_CONTAGEM + 1),
                total: CALIB_CLIQUES,
              };
        const key = `${p.phase}${String(p.n)}`;
        if (key !== last) {
          last = key;
          onProgress(p);
        }
        timer = setTimeout(tick, TICK_MS);
      };
      tick();
    });
  }

  cancel(): void {
    this.stopRun?.();
  }
}

/** A calibração do app (uma de cada vez). */
export const calibration = new Calibration();
