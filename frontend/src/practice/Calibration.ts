import { planoPadrao } from './ports/calibracao';
import { atrasoDeSaidaMs, instanteOuvido } from './ports/clock';
import type { FaseDeCalibracao, Latencia, PortaDeEntrada } from './ports/types';
import { renderSounds } from './sounds';
import type { SomAgendado } from './types';

/**
 * A calibração da entrada (#294, #298): o que a porta pede (o padrão é um compasso de contagem e
 * alguns cliques) num `AudioContext` próprio, aberto só enquanto mede. A pessoa bate junto, ou fica
 * em silêncio enquanto o microfone ouve o próprio app, e a porta mede. Fora do React, como o motor
 * da tentativa.
 */

const TICK_MS = 40;

export interface CalibrationProgress {
  /** Contando, medindo (MIDI), em silêncio ou batendo junto (microfone). */
  phase: FaseDeCalibracao;
  /** Tempo da vez dentro da fase, a partir de 1. */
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
  /** O relógio de `performance.now()` (ms), para saber o que se ouve agora. */
  now?: () => number;
}

export class Calibration {
  private readonly createContext: () => AudioContext;
  private readonly now: () => number;
  private stopRun: (() => void) | null = null;

  constructor(options: CalibrationOptions = {}) {
    this.createContext = options.createContext ?? (() => new AudioContext());
    this.now = options.now ?? (() => performance.now());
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
    const plano = port.planoDeCalibracao?.() ?? planoPadrao();
    const ctx = this.createContext();
    void ctx.resume();
    const out = ctx.createGain();
    out.connect(ctx.destination);
    const sounds = renderSounds(ctx);
    const beatS = 60 / plano.bpm;
    const t0 = ctx.currentTime + plano.folgaS;
    const sources: AudioBufferSourceNode[] = [];
    const sons: SomAgendado[] = [];
    for (const passo of plano.passos) {
      const at = t0 + passo.batida * beatS;
      const source = ctx.createBufferSource();
      source.buffer = sounds[passo.tipo];
      source.connect(out);
      source.start(at);
      sources.push(source);
      if (passo.medir) sons.push({ t: at * 1000, tipo: passo.tipo });
    }
    // A fase de cada tempo inteiro, e a posição dele dentro da fase.
    const fases = new Map<number, { phase: FaseDeCalibracao; n: number }>();
    const totais = new Map<FaseDeCalibracao, number>();
    for (const passo of plano.passos) {
      if (!Number.isInteger(passo.batida) || fases.has(passo.batida)) continue;
      const n = (totais.get(passo.fase) ?? 0) + 1;
      totais.set(passo.fase, n);
      fases.set(passo.batida, { phase: passo.fase, n });
    }
    const ultimo = Math.max(...plano.passos.map((p) => p.batida));
    const primeira = plano.passos[0]?.fase ?? 'count';
    const agenda = { sons };
    void port.iniciar(ctx, agenda);
    // O maior atraso de saída declarado enquanto mede (começa em 0 antes de o som sair).
    let saidaMs = 0;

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
        // O tempo da vez é o que se ouve agora, não o que foi agendado (sai do alto-falante
        // depois): quem bate junto com o número na tela bate junto com o som.
        const ouvido = instanteOuvido(ctx, this.now());
        saidaMs = Math.max(saidaMs, atrasoDeSaidaMs(ctx));
        const k = Math.floor((ouvido - t0) / beatS);
        if (ouvido >= t0 + ultimo * beatS + plano.caudaS) {
          port.calibrar(agenda).then(
            (lat) => {
              if (closed) return;
              close();
              resolve(saidaMs > 0 ? { ...lat, saidaMs } : lat);
            },
            (err: unknown) => {
              if (closed) return;
              close();
              reject(err instanceof Error ? err : new Error(String(err)));
            },
          );
          return;
        }
        const f = fases.get(Math.max(0, Math.min(ultimo, k)));
        const p: CalibrationProgress = f
          ? { phase: f.phase, n: f.n, total: totais.get(f.phase) ?? f.n }
          : { phase: primeira, n: 1, total: totais.get(primeira) ?? 1 };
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
