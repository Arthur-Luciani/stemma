import { soundSamples } from '../practice/sounds';
import type { SomAgendado } from '../practice/types';
import { batidaSintetica } from '../practice/ports/micDetector';
import { biquad, Cascata } from '../practice/ports/micDsp';

/**
 * Áudio sintético para os testes do microfone (#298): o que o microfone de um celular ouviria com
 * o app tocando pelo alto-falante e alguém batendo no pad perto dele.
 */
export interface Cena {
  taxa: number;
  /** ms do alto-falante ao microfone. */
  atraso: number;
  /** O que o app tocou, em ms no relógio do contexto. */
  sons: readonly SomAgendado[];
  /** As batidas no pad: o instante tocado (ms, no relógio do som que se ouvia) e a amplitude. */
  batidas: readonly { t: number; amp: number }[];
  /** Quanto do som do app chega ao microfone (o alto-falante colado no microfone). */
  ganhoApp?: number;
  /**
   * Alto-falante de celular: corta os graves (passa-alta em 500 Hz). `false` para o pior caso, um
   * alto-falante que reproduz tudo.
   */
  altoFalantePequeno?: boolean;
  ruido?: number;
  /** ms gravados, desde o quadro 0. */
  duracao: number;
}

export function gravar(c: Cena): Float32Array {
  const n = Math.round((c.duracao / 1000) * c.taxa);
  const app = new Float32Array(n);
  const cache = new Map<string, Float32Array>();
  for (const s of c.sons) {
    let w = cache.get(s.tipo);
    if (!w) {
      w = soundSamples(c.taxa, s.tipo);
      cache.set(s.tipo, w);
    }
    const i0 = Math.round(((s.t + c.atraso) / 1000) * c.taxa);
    for (let i = 0; i < w.length && i0 + i < n; i++) {
      if (i0 + i >= 0) app[i0 + i] = (app[i0 + i] ?? 0) + (w[i] ?? 0);
    }
  }
  let ouvido: Float32Array = app;
  if (c.altoFalantePequeno !== false) {
    ouvido = new Cascata([
      biquad('hp', 500, 0.7071, c.taxa),
      biquad('hp', 500, 0.7071, c.taxa),
    ]).filtrar(app);
  }
  const x = new Float32Array(n);
  const g = c.ganhoApp ?? 0.6;
  for (let i = 0; i < n; i++) x[i] = (ouvido[i] ?? 0) * g;
  c.batidas.forEach((b, k) => {
    const w = batidaSintetica(c.taxa, b.amp, 101 + k * 7);
    const i0 = Math.round(((b.t + c.atraso) / 1000) * c.taxa);
    for (let i = 0; i < w.length && i0 + i < n; i++) {
      if (i0 + i >= 0) x[i0 + i] = (x[i0 + i] ?? 0) + (w[i] ?? 0);
    }
  });
  let a = 12345;
  const ruido = c.ruido ?? 0.0005;
  for (let i = 0; i < n; i++) {
    a = (a * 1664525 + 1013904223) >>> 0;
    x[i] = (x[i] ?? 0) + (a / 2 ** 31 - 1) * ruido;
  }
  return x;
}
