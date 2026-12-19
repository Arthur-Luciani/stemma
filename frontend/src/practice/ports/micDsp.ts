/**
 * Filtros e envelope da porta do microfone (#298), em funções puras. Vêm da página de teste do
 * microfone no pad (#281): biquads em cascata, energia em dB por milissegundo (janela de 2 ms) e o
 * início do som achado voltando do pico até um trecho quieto.
 */

type Coef = readonly [b0: number, b1: number, b2: number, a1: number, a2: number];

/** Coeficientes de um biquad (RBJ): passa-baixa, passa-alta ou passa-faixa (ganho 0 dB no pico). */
export function biquad(type: 'lp' | 'hp' | 'bp', f: number, q: number, taxa: number): Coef {
  const w = (2 * Math.PI * f) / taxa;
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
export class Cascata {
  private readonly estados: Float64Array[];

  constructor(private readonly estagios: readonly Coef[]) {
    this.estados = estagios.map(() => new Float64Array(4));
  }

  filtrar(x: Float32Array): Float32Array {
    const y = Float32Array.from(x);
    this.estagios.forEach(([b0, b1, b2, a1, a2], s) => {
      const z = this.estados[s] ?? new Float64Array(4);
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
export const CORTE_BATIDA_HZ = 700;
const Q_BUTTER_8 = [0.5098, 0.6013, 0.9, 2.5629];

export function filtroBatida(taxa: number): Cascata {
  return new Cascata([
    biquad('hp', 40, Math.SQRT1_2, taxa),
    ...Q_BUTTER_8.map((q) => biquad('lp', CORTE_BATIDA_HZ, q, taxa)),
  ]);
}

/** Faixa do clique: dois passa-faixa (Q 3) em cada tom do clique, somados. */
export class FiltroClique {
  private readonly cadeias: Cascata[];

  constructor(taxa: number, tons: readonly number[]) {
    this.cadeias = tons.map(
      (hz) => new Cascata([biquad('bp', hz, 3, taxa), biquad('bp', hz, 3, taxa)]),
    );
  }

  filtrar(x: Float32Array): Float32Array {
    const out = new Float32Array(x.length);
    for (const c of this.cadeias) {
      const y = c.filtrar(x);
      for (let i = 0; i < y.length; i++) out[i] = (out[i] ?? 0) + (y[i] ?? 0);
    }
    return out;
  }
}

/** Amostras por quadro de 1 ms (48 a 48 kHz). */
export function amostrasPorMs(taxa: number): number {
  return Math.max(1, Math.round(taxa / 1000));
}

/** Energia em dB da soma de quadrados de `n` amostras. */
export function db(somaQuadrados: number, n: number): number {
  return 10 * Math.log10(somaQuadrados / Math.max(1, n) + 1e-12);
}

/** Leitura de amostras por índice absoluto (a fita guarda só os últimos segundos). */
export type Leitor = (i: number) => number;

/** Onde está o pico (em módulo) entre `a` e `b`. */
export function picoEm(y: Leitor, a: number, b: number): number {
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
 * Início do som: volta do pico `p` até achar `quieto` amostras seguidas abaixo de `razao` do pico
 * (no máximo `maxVolta`) e devolve a primeira amostra dali para a frente que passa do limiar.
 */
export function inicioAntes(
  y: Leitor,
  p: number,
  razao: number,
  quieto: number,
  maxVolta: number,
  menor = -Infinity,
): number {
  const limiar = Math.abs(y(p)) * razao;
  const lim = Math.max(menor, p - maxVolta);
  let seguidas = 0;
  let de = lim;
  for (let n = p; n > lim; n--) {
    if (Math.abs(y(n)) < limiar) {
      if (++seguidas >= quieto) {
        de = n + quieto;
        break;
      }
    } else seguidas = 0;
  }
  for (let i = de; i <= p; i++) if (Math.abs(y(i)) >= limiar) return i;
  return p;
}

export function mediana(v: readonly number[]): number {
  if (v.length === 0) return NaN;
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? (s[m] ?? NaN) : ((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2;
}

export function desvio(v: readonly number[]): number {
  if (v.length < 2) return 0;
  const m = v.reduce((a, b) => a + b, 0) / v.length;
  return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1));
}
