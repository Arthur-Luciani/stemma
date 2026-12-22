/**
 * Filtros e envelope da porta do microfone (#298), em funções puras. Vêm da página de teste do
 * microfone no pad (#281): biquads em cascata, energia em dB por milissegundo (janela de 2 ms) e o
 * início do som achado voltando do pico até um trecho quieto.
 */

type Coef = readonly [b0: number, b1: number, b2: number, a1: number, a2: number];

/** Coeficientes de um biquad (RBJ): passa-baixa, passa-alta ou passa-faixa (ganho 0 dB no pico). */
export function biquad(type: 'lp' | 'hp' | 'bp', f: number, q: number, rate: number): Coef {
  const w = (2 * Math.PI * f) / rate;
  const c = Math.cos(w);
  const s = Math.sin(w);
  const a = s / (2 * q);
  const a0 = 1 + a;
  const b =
    type === 'lp'
      ? [(1 - c) / 2, 1 - c, (1 - c) / 2]
      : type === 'hp'
        ? [(1 + c) / 2, -(1 + c), (1 + c) / 2]
        : [a, 0, -a];
  return [(b[0] ?? 0) / a0, (b[1] ?? 0) / a0, (b[2] ?? 0) / a0, (-2 * c) / a0, (1 - a) / a0];
}

/** Uma cascata de biquads com estado: filtra o áudio em pedaços, sem emenda entre eles. */
export class Cascade {
  private readonly states: Float64Array[];

  constructor(private readonly stages: readonly Coef[]) {
    this.states = stages.map(() => new Float64Array(4));
  }

  process(x: Float32Array): Float32Array {
    const y = Float32Array.from(x);
    this.stages.forEach(([b0, b1, b2, a1, a2], s) => {
      const z = this.states[s] ?? new Float64Array(4);
      let [x1, x2, y1, y2] = [z[0] ?? 0, z[1] ?? 0, z[2] ?? 0, z[3] ?? 0];
      for (let i = 0; i < y.length; i++) {
        const xi = y[i] ?? 0;
        const yi = b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
        x2 = x1;
        x1 = xi;
        y2 = y1;
        y1 = yi;
        y[i] = yi;
      }
      z[0] = x1;
      z[1] = x2;
      z[2] = y1;
      z[3] = y2;
    });
    return y;
  }
}

/**
 * Faixa das batidas: sem os graves de manuseio (40 Hz) e abaixo do clique e do som do rudimento.
 * O clique toca a 1100 e 1650 Hz e o som do rudimento é ruído em torno de 1800 e 2600 Hz; o
 * passa-baixa Butterworth de 8ª ordem em 700 Hz corta uns 31 dB no clique de 1100 Hz e mais no
 * resto. O pad dá uma pancada larga, com bastante energia abaixo disso.
 */
export const HIT_CUTOFF_HZ = 700;
const Q_BUTTER_8 = [0.5098, 0.6013, 0.9, 2.5629];

export function hitFilter(rate: number): Cascade {
  return new Cascade([
    biquad('hp', 40, Math.SQRT1_2, rate),
    ...Q_BUTTER_8.map((q) => biquad('lp', HIT_CUTOFF_HZ, q, rate)),
  ]);
}

/** Faixa do clique: dois passa-faixa (Q 3) em cada tom do clique, somados. */
export class ClickFilter {
  private readonly chains: Cascade[];

  constructor(rate: number, tones: readonly number[]) {
    this.chains = tones.map(
      (hz) => new Cascade([biquad('bp', hz, 3, rate), biquad('bp', hz, 3, rate)]),
    );
  }

  process(x: Float32Array): Float32Array {
    const out = new Float32Array(x.length);
    for (const c of this.chains) {
      const y = c.process(x);
      for (let i = 0; i < y.length; i++) out[i] = (out[i] ?? 0) + (y[i] ?? 0);
    }
    return out;
  }
}

/** Amostras por quadro de 1 ms (48 a 48 kHz). */
export function samplesPerMs(rate: number): number {
  return Math.max(1, Math.round(rate / 1000));
}

/** Energia em dB da soma de quadrados de `n` amostras. */
export function db(sumOfSquares: number, n: number): number {
  return 10 * Math.log10(sumOfSquares / Math.max(1, n) + 1e-12);
}

/** Leitura de amostras por índice absoluto (a fita guarda só os últimos segundos). */
export type SampleReader = (i: number) => number;

/** Onde está o pico (em módulo) entre `a` e `b`. */
export function peakAt(y: SampleReader, a: number, b: number): number {
  let p = a;
  let v = -1;
  for (let i = a; i < b; i++) {
    const m = Math.abs(y(i));
    if (m > v) {
      v = m;
      p = i;
    }
  }
  return p;
}

/**
 * Início do som: volta do pico `p` até achar `quiet` amostras seguidas abaixo de `ratio` do pico
 * (no máximo `maxBack`) e devolve a primeira amostra dali para a frente que passa do limiar.
 */
export function onsetBefore(
  y: SampleReader,
  p: number,
  ratio: number,
  quiet: number,
  maxBack: number,
  lowest = -Infinity,
): number {
  const threshold = Math.abs(y(p)) * ratio;
  const limit = Math.max(lowest, p - maxBack);
  let streak = 0;
  let from = limit;
  for (let n = p; n > limit; n--) {
    if (Math.abs(y(n)) < threshold) {
      if (++streak >= quiet) {
        from = n + quiet;
        break;
      }
    } else streak = 0;
  }
  for (let i = from; i <= p; i++) if (Math.abs(y(i)) >= threshold) return i;
  return p;
}

export function median(v: readonly number[]): number {
  if (v.length === 0) return NaN;
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? (s[m] ?? NaN) : ((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2;
}

export function stdDev(v: readonly number[]): number {
  if (v.length < 2) return 0;
  const m = v.reduce((a, b) => a + b, 0) / v.length;
  return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1));
}
