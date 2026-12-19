import { CLICK_TONES_HZ, soundSamples } from '../sounds';
import type { SomAgendado, TipoDeSom } from '../types';
import {
  amostrasPorMs,
  db,
  desvio,
  filtroBatida,
  FiltroClique,
  inicioAntes,
  mediana,
  picoEm,
  type Leitor,
} from './micDsp';
import type { Latencia } from './types';

/**
 * O ouvido da porta do microfone (#298): acha as batidas no pad no áudio do microfone, descarta o
 * que o próprio app tocou e mede quanto o som leva do alto-falante ao microfone. A detecção vem da
 * página de teste do microfone (#281): faixa das batidas abaixo do clique, energia em dB por
 * milissegundo, pico acima do piso com subida desde o vale e início do som voltando do pico.
 *
 * Tudo no relógio do `AudioContext` da tentativa: o microfone grava no mesmo relógio em que o
 * clique é agendado. O som que o app toca no instante `t` chega ao microfone em `t + atraso`; uma
 * batida no tempo, tocada quando o clique é ouvido, chega no mesmo `t + atraso`. Por isso a batida
 * vale o instante gravado menos o atraso.
 */

/** O que a calibração do microfone guarda neste aparelho. */
export interface PerfilMic {
  /** ms do alto-falante ao microfone (o atraso da saída e da entrada de áudio, somados). */
  latencia: number;
  variacao: number;
  /** dB do clique ouvido, na faixa do clique: a régua do volume de mídia. */
  clique: number;
  /**
   * Quanto cada som do app aparece na faixa das batidas, quadro a quadro (1 ms), de 10 ms antes
   * do som chegar ao microfone até 80 ms depois, em dB relativos a `clique`.
   */
  vazamento: Record<TipoDeSom, number[]>;
  /** dB de uma batida normal (toque) na faixa das batidas; `null` sem essa medida. */
  toque: number | null;
}

/** Uma batida ouvida: instante no relógio do contexto, já sem o atraso, e o volume. */
export interface BatidaMic {
  t: number;
  db: number;
}

const TIPOS: readonly TipoDeSom[] = ['clique', 'cliqueForte', 'toque', 'acento', 'enfeite'];
const ehClique = (tipo: TipoDeSom) => tipo === 'clique' || tipo === 'cliqueForte';

/** dB acima do piso para valer como batida (página de teste: 12). */
export const SENSIBILIDADE = 12;
/** dB de subida desde o vale (desde a batida anterior, no máximo 30 ms antes). */
const SUBIDA = 6;
const VALE_MS = 30;
/** O pico vale se for o maior a 4 ms para cada lado. */
const VIZINHOS_MS = 4;
/**
 * O rabo de uma batida: até 60 ms depois dela, outra só vale se passar do nível dela caindo 0,5 dB
 * por ms, mais 3 dB. A pancada no pad some bem mais rápido; um segundo toque igual (o segundo
 * enfeite do drag, 15 ms depois) passa.
 */
const RABO_MS = 60;
const RABO_QUEDA_DB_MS = 0.5;
const RABO_FOLGA_DB = 3;
/**
 * Duas batidas a menos que isto viram uma. Curto de propósito: o enfeite do flam cai 15 a 30 ms
 * antes da principal (a página de teste usava 40 ms e engoliria a principal).
 */
const INTERVALO_MIN_MS = 6;
/**
 * Filtro do que o app toca: o que os sons da agenda deixariam na faixa das batidas (pelo perfil
 * medido na calibração, somado em potência) sai da energia ouvida antes de procurar as batidas,
 * com `MARGEM` dB a mais para sobrar nada do próprio app. Uma batida em cima do clique fica com o
 * que ela tem a mais que o clique.
 */
export const MARGEM = 2;
export const PERFIL_ANTES_MS = 10;
export const PERFIL_DEPOIS_MS = 80;
/** O atraso do alto-falante ao microfone fica abaixo disto (no teste, ~550 ms no celular). */
export const ATRASO_MAX_MS = 1200;
/** Um clique da contagem casa com o ataque que cair a até 4 ms do atraso escolhido. */
const CASA_MS = 4;
/** No empate de cliques casados, um atraso cujos ataques ficam este tanto (dB) abaixo perde. */
const EMPATE_DB = 6;
/** Quanto de áudio a fita guarda (s): cobre a espera pelo atraso e a volta até o início do som. */
const FITA_S = 6;
/** O piso sai de no máximo 1,5 s de áudio antes do primeiro som do app. */
const PISO_MAX_MS = 1500;

/** Amostras guardadas pelo índice absoluto, só as últimas `cap`. */
class Fita {
  private buf: Float32Array;
  private base = 0;
  private len = 0;

  constructor(private readonly cap: number) {
    this.buf = new Float32Array(Math.max(16, cap));
  }

  get fim(): number {
    return this.base + this.len;
  }

  get inicio(): number {
    return this.base;
  }

  private abrir(n: number): void {
    if (this.len + n <= this.buf.length) return;
    const manter = Math.min(this.len, Math.max(0, this.cap - n));
    this.buf.copyWithin(0, this.len - manter, this.len);
    this.base += this.len - manter;
    this.len = manter;
    if (this.len + n > this.buf.length) {
      const maior = new Float32Array(this.len + n);
      maior.set(this.buf.subarray(0, this.len));
      this.buf = maior;
    }
  }

  push(x: Float32Array): void {
    this.abrir(x.length);
    this.buf.set(x, this.len);
    this.len += x.length;
  }

  /** Começa do índice `i` (o que vinha antes saiu da fita de origem). */
  saltar(i: number): void {
    this.base = i;
    this.len = 0;
  }

  push1(v: number): void {
    this.abrir(1);
    this.buf[this.len++] = v;
  }

  get(i: number): number {
    const j = i - this.base;
    return j >= 0 && j < this.len ? (this.buf[j] ?? 0) : 0;
  }

  leitor: Leitor = (i) => this.get(i);
}

/** Uma faixa filtrada: as amostras e a energia em dB por quadro de 1 ms (janela de 2 ms). */
class Faixa {
  readonly amostras: Fita;
  readonly env: Fita;
  private readonly blocos: Fita;
  private soma = 0;
  private cont = 0;

  constructor(
    taxa: number,
    readonly H: number,
    private readonly filtro: { filtrar(x: Float32Array): Float32Array },
    segundos = FITA_S,
  ) {
    this.amostras = new Fita(Math.round(segundos * taxa));
    this.env = new Fita(Math.round(segundos * 1000));
    this.blocos = new Fita(Math.round(segundos * 1000));
  }

  push(x: Float32Array): void {
    const y = this.filtro.filtrar(x);
    this.amostras.push(y);
    for (const v of y) {
      this.soma += v * v;
      if (++this.cont >= this.H) {
        this.blocos.push1(this.soma);
        this.soma = 0;
        this.cont = 0;
        const k = this.env.fim;
        if (k + 1 < this.blocos.fim) {
          this.env.push1(db(this.blocos.get(k) + this.blocos.get(k + 1), 2 * this.H));
        }
      }
    }
  }
}

/** Ataques na faixa do clique: picos acima do piso, com o início do som (amostra) e o nível. */
function ataquesDoClique(f: Faixa, taxa: number): { n: number; db: number }[] {
  const H = f.H;
  const out: { n: number; db: number }[] = [];
  // O clique ocupa uns 30 ms por tempo: a mediana da faixa toda é o ruído.
  const todos: number[] = [];
  for (let k = f.env.inicio; k < f.env.fim; k++) todos.push(f.env.get(k));
  const limiar = mediana(todos) + 5 + SENSIBILIDADE;
  let ultimo = -Infinity;
  for (let k = Math.max(f.env.inicio, 1); k + 3 < f.env.fim; k++) {
    const v = f.env.get(k);
    if (v < limiar) continue;
    let max = true;
    for (let j = k - 3; j <= k + 3 && max; j++) {
      if (j !== k && (f.env.get(j) > v || (f.env.get(j) === v && j < k))) max = false;
    }
    if (!max) continue;
    let vale = Infinity;
    for (let j = Math.max(ultimo + 1, k - VALE_MS, f.env.inicio); j < k; j++) {
      vale = Math.min(vale, f.env.get(j));
    }
    if (!(v - vale >= SUBIDA)) continue;
    ultimo = k;
    const p = picoEm(f.amostras.leitor, k * H - H, k * H + 3 * H);
    const n = inicioAntes(
      f.amostras.leitor,
      p,
      0.5,
      Math.max(1, Math.round(0.0005 * taxa)),
      Math.round(0.02 * taxa),
    );
    out.push({ n, db: v });
  }
  return out;
}

const atrasoProprio = new Map<string, number>();

/**
 * Quanto o próprio filtro atrasa o início achado (amostras): o mesmo som, limpo, passado pela
 * mesma faixa (a página de teste fazia isso com o clique).
 */
function atrasoDoFiltro(taxa: number, qual: 'batida' | 'clique' | 'cliqueForte'): number {
  const chave = `${String(taxa)}:${qual}`;
  const guardado = atrasoProprio.get(chave);
  if (guardado !== undefined) return guardado;
  const pre = Math.round(0.005 * taxa);
  let sinal: Float32Array;
  let x: Float32Array;
  if (qual === 'batida') {
    sinal = batidaSintetica(taxa, 1);
    x = new Float32Array(pre + sinal.length + Math.round(0.02 * taxa));
    x.set(sinal, pre);
    const y = filtroBatida(taxa).filtrar(x);
    const ler: Leitor = (i) => y[i] ?? 0;
    const p = picoEm(ler, 0, y.length);
    const d = inicioAntes(ler, p, 0.25, Math.round(0.002 * taxa), Math.round(0.025 * taxa)) - pre;
    atrasoProprio.set(chave, d);
    return d;
  }
  sinal = soundSamples(taxa, qual);
  x = new Float32Array(pre + sinal.length + Math.round(0.01 * taxa));
  x.set(sinal, pre);
  const y = new FiltroClique(taxa, CLICK_TONES_HZ).filtrar(x);
  const ler: Leitor = (i) => y[i] ?? 0;
  const p = picoEm(ler, 0, y.length);
  const d =
    inicioAntes(ler, p, 0.5, Math.max(1, Math.round(0.0005 * taxa)), Math.round(0.02 * taxa)) - pre;
  atrasoProprio.set(chave, d);
  return d;
}

/**
 * Uma pancada de baqueta num pad, sintética: um baque amortecido (380 e 950 Hz, caindo em 4 a 6 ms)
 * com um pouco de ruído no ataque, subida de 0,3 ms. Serve para medir o atraso do filtro e para os
 * testes.
 */
export function batidaSintetica(taxa: number, amplitude: number, semente = 11): Float32Array {
  const n = Math.round(0.04 * taxa);
  const out = new Float32Array(n);
  let a = semente >>> 0;
  const rnd = () => {
    a = (a * 1664525 + 1013904223) >>> 0;
    return a / 2 ** 31 - 1;
  };
  const subida = Math.max(1, Math.round(0.0003 * taxa));
  for (let i = 0; i < n; i++) {
    const t = i / taxa;
    const baque =
      0.8 * Math.sin(2 * Math.PI * 380 * t) * Math.exp(-t / 0.006) +
      0.5 * Math.sin(2 * Math.PI * 950 * t) * Math.exp(-t / 0.004) +
      0.3 * rnd() * Math.exp(-t / 0.003);
    out[i] = baque * Math.min(1, (i + 1) / subida) * amplitude;
  }
  return out;
}

export interface Consenso {
  /** ms. */
  atraso: number;
  variacao: number;
  casados: number;
  /** Nível médio (mediana) do clique ouvido, em dB na faixa do clique. */
  nivel: number;
}

/**
 * O atraso do alto-falante ao microfone pelos cliques: cada par (clique, ataque ouvido depois dele)
 * propõe um atraso, e fica o que casa com mais cliques (no empate, o de ataques mais fortes e, entre
 * os de volume parecido, o menor). Com a contagem mais rápida que o atraso, o eco de um clique cai
 * depois do clique seguinte; o consenso não confunde. O som do rudimento no preparo (o enfeite antes
 * do clique) casa tão bem quanto o clique, mas bem mais fraco na faixa dele.
 */
export function consensoDoAtraso(
  cliques: readonly SomAgendado[],
  ataques: readonly { ms: number; db: number }[],
  atrasoFiltroMs: (tipo: TipoDeSom) => number,
): Consenso | null {
  const ouvido = (a: { ms: number }, c: SomAgendado) => a.ms - atrasoFiltroMs(c.tipo) - c.t;
  const candidatos: number[] = [];
  for (const c of cliques) {
    for (const a of ataques) {
      const d = ouvido(a, c);
      if (d > 5 && d < ATRASO_MAX_MS) candidatos.push(d);
    }
  }
  const avaliados = candidatos.map((L) => {
    const niveis: number[] = [];
    for (const c of cliques) {
      let achado: { d: number; db: number } | null = null;
      for (const a of ataques) {
        const d = Math.abs(ouvido(a, c) - L);
        if (d <= CASA_MS && (!achado || d < achado.d)) achado = { d, db: a.db };
      }
      if (achado) niveis.push(achado.db);
    }
    return { L, casados: niveis.length, nivel: niveis.length ? mediana(niveis) : -Infinity };
  });
  const maxCasados = Math.max(0, ...avaliados.map((a) => a.casados));
  const empatados = avaliados.filter((a) => a.casados === maxCasados);
  // O som do rudimento no preparo também passa pela faixa do clique, mais fraco: o enfeite antes do
  // clique casaria tão bem quanto ele, um pouco antes. Entre os empatados, só os de volume perto do
  // mais alto; deles, o menor atraso (o eco de um clique depois do seguinte tem o mesmo volume).
  const maisAlto = Math.max(-Infinity, ...empatados.map((a) => a.nivel));
  let melhor: { L: number; casados: number } | null = null;
  for (const a of empatados) {
    if (a.nivel < maisAlto - EMPATE_DB) continue;
    if (!melhor || a.L < melhor.L) melhor = a;
  }
  if (!melhor) return null;
  const desvios: number[] = [];
  const niveis: number[] = [];
  for (const c of cliques) {
    let achado: { d: number; db: number } | null = null;
    for (const a of ataques) {
      const d = ouvido(a, c);
      if (
        Math.abs(d - melhor.L) <= CASA_MS &&
        (!achado || Math.abs(d - melhor.L) < Math.abs(achado.d - melhor.L))
      ) {
        achado = { d, db: a.db };
      }
    }
    if (achado) {
      desvios.push(achado.d);
      niveis.push(achado.db);
    }
  }
  return {
    atraso: mediana(desvios),
    variacao: Math.round(desvio(desvios) * 10) / 10,
    casados: desvios.length,
    nivel: mediana(niveis),
  };
}

export interface OpcoesDetector {
  taxa: number;
  /** A agenda viva do que o app toca (cresce durante a tentativa). */
  sons: () => readonly SomAgendado[];
  perfil: PerfilMic;
  /**
   * Sem medir o atraso pelos cliques da contagem: usa o da calibração (o clique desligado, ou a
   * própria calibração).
   */
  atrasoFixo?: boolean;
}

/**
 * O detector em fluxo: recebe o áudio em pedaços (o quadro de cada pedaço no relógio do contexto)
 * e devolve as batidas que já dá para afirmar. Fica uns milissegundos atrás do áudio, e mais no
 * começo: as batidas só saem depois que o atraso foi medido nos cliques da contagem.
 */
export class DetectorMic {
  /** O atraso usado (medido na contagem ou o da calibração); `null` enquanto não decidiu. */
  latencia: Latencia | null = null;
  /** O clique ouvido nesta tentativa, em dB (`null` se não ouviu ou não mediu). */
  nivelClique: number | null = null;

  private readonly taxa: number;
  private readonly H: number;
  private readonly batida: Faixa;
  private clique: Faixa | null;
  private F0: number | null = null;
  private recebidas = 0;
  private k = 0;
  private piso: number | null = null;
  private ultimoPico = -Infinity;
  private ultimoNivel = -Infinity;
  private ultimoInicio = -Infinity;
  private ordenados: SomAgendado[] = [];
  private vistos = 0;
  private readonly atrasoBatida: number;
  private readonly limpa = new Fita(FITA_S * 1000);
  private readonly limiares = new Fita(FITA_S * 1000);

  constructor(private readonly opts: OpcoesDetector) {
    this.taxa = opts.taxa;
    this.H = amostrasPorMs(opts.taxa);
    this.batida = new Faixa(opts.taxa, this.H, filtroBatida(opts.taxa));
    this.clique = opts.atrasoFixo
      ? null
      : new Faixa(opts.taxa, this.H, new FiltroClique(opts.taxa, CLICK_TONES_HZ));
    this.atrasoBatida = atrasoDoFiltro(opts.taxa, 'batida');
    if (opts.atrasoFixo) this.fixarAtraso();
  }

  /** ms no relógio do contexto da amostra `n` (contada desde a primeira recebida). */
  private ms(n: number): number {
    return (((this.F0 ?? 0) + n) / this.taxa) * 1000;
  }

  /** Até onde o áudio já foi examinado, em ms no relógio do contexto (ainda com o atraso). */
  get examinadoAteMs(): number {
    return this.F0 === null ? -Infinity : this.ms(this.k * this.H);
  }

  alimentar(frame0: number, dados: Float32Array): BatidaMic[] {
    this.F0 ??= frame0;
    const esperado = this.F0 + this.recebidas;
    let x = dados;
    if (frame0 > esperado) {
      // Um buraco (o áudio engasgou): completa com silêncio para o relógio não escorregar.
      const buraco = Math.min(frame0 - esperado, Math.round(2 * this.taxa));
      this.entrar(new Float32Array(buraco));
    } else if (frame0 < esperado) {
      x = dados.subarray(Math.min(dados.length, esperado - frame0));
    }
    if (x.length) this.entrar(x);
    if (!this.latencia) this.decidirAtraso();
    return this.latencia ? this.detectar() : [];
  }

  private entrar(x: Float32Array): void {
    this.batida.push(x);
    this.clique?.push(x);
    this.recebidas += x.length;
  }

  // ------------------------------------------------------------------ atraso

  private fixarAtraso(): void {
    const p = this.opts.perfil;
    this.latencia = { ms: p.latencia, variacao: p.variacao };
    this.clique = null;
  }

  private atrasoFiltroMs = (tipo: TipoDeSom): number =>
    (atrasoDoFiltro(this.taxa, tipo === 'cliqueForte' ? 'cliqueForte' : 'clique') / this.taxa) *
    1000;

  private decidirAtraso(): void {
    const sons = this.opts.sons();
    // O som do rudimento no preparo (o compasso da contagem) não encerra a contagem.
    const primeiroOutro = sons.reduce(
      (min, s) => (ehClique(s.tipo) || s.preparo ? min : Math.min(min, s.t)),
      Infinity,
    );
    const contagem = sons
      .filter((s) => ehClique(s.tipo) && s.t < primeiroOutro - 100)
      .sort((a, b) => a.t - b.t);
    const agora = this.ms(this.recebidas);
    if (contagem.length === 0) {
      // Sem clique na contagem (o Clique desligado): o atraso da calibração, antes de o primeiro
      // som do rudimento chegar.
      if (Number.isFinite(primeiroOutro)) this.fixarAtraso();
      return;
    }
    const ultimo = contagem.at(-1)?.t ?? 0;
    if (agora < ultimo + 60 || !this.clique) return;
    const faixa = this.clique;
    const ataques = ataquesDoClique(faixa, this.taxa).map((a) => ({ ms: this.ms(a.n), db: a.db }));
    const c = consensoDoAtraso(contagem, ataques, this.atrasoFiltroMs);
    const todos = c !== null && c.casados === contagem.length;
    if (c && todos && agora >= ultimo + c.atraso + 40) {
      this.aceitarConsenso(c, contagem.length);
      return;
    }
    if (agora >= ultimo + ATRASO_MAX_MS) {
      if (c && c.casados >= Math.max(2, Math.ceil(0.6 * contagem.length))) {
        this.aceitarConsenso(c, contagem.length);
      } else this.fixarAtraso();
    }
  }

  private aceitarConsenso(c: Consenso, cliques: number): void {
    this.latencia = {
      ms: Math.round(c.atraso),
      variacao: c.variacao,
      batidas: c.casados,
      cliques,
    };
    this.nivelClique = c.nivel;
    this.clique = null;
  }

  // ------------------------------------------------------------------ batidas

  /** A agenda em ordem de tempo; a agenda só cresce, salvo um clique cortado (Clique desligado). */
  private sonsOrdenados(): SomAgendado[] {
    const sons = this.opts.sons();
    if (sons.length < this.vistos) {
      this.ordenados = [...sons].sort((a, b) => a.t - b.t);
    } else if (sons.length > this.vistos) {
      for (let i = this.vistos; i < sons.length; i++) {
        const s = sons[i];
        if (!s) continue;
        let lo = 0;
        let hi = this.ordenados.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if ((this.ordenados[mid]?.t ?? 0) <= s.t) lo = mid + 1;
          else hi = mid;
        }
        this.ordenados.splice(lo, 0, s);
      }
    }
    this.vistos = sons.length;
    return this.ordenados;
  }

  /**
   * A potência que os sons da agenda deixariam no instante gravado `tm` na faixa das batidas
   * (somados), já com a margem.
   */
  private vazamentoEm(tm: number, sons: readonly SomAgendado[], atraso: number): number {
    const p = this.opts.perfil;
    const ref = this.nivelClique ?? p.clique;
    // Os sons cujo eco cobre `tm`: s.t entre tm − atraso − DEPOIS e tm − atraso + ANTES.
    const de = tm - atraso - PERFIL_DEPOIS_MS - 1;
    let lo = 0;
    let hi = sons.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((sons[mid]?.t ?? 0) < de) lo = mid + 1;
      else hi = mid;
    }
    let potencia = 0;
    for (let i = lo; i < sons.length; i++) {
      const s = sons[i];
      if (!s) continue;
      const dt = Math.round(tm - (s.t + atraso));
      if (dt < -PERFIL_ANTES_MS - 1) break;
      const perfil = p.vazamento[s.tipo];
      // Folga de 1 ms para cada lado: o pico do vazamento pode cair num quadro vizinho.
      let nivel = -Infinity;
      for (let d = dt - 1; d <= dt + 1; d++) {
        const v = perfil[d + PERFIL_ANTES_MS];
        if (v !== undefined) nivel = Math.max(nivel, v);
      }
      if (Number.isFinite(nivel)) potencia += 10 ** ((ref + nivel) / 10);
    }
    return potencia * 10 ** (MARGEM / 10);
  }

  /**
   * O piso de ruído da faixa das batidas: a mediana do trecho antes do primeiro som do app chegar
   * (a contagem, com o clique quase sumido nessa faixa), mais 5 dB (a energia em 2 ms abaixo de
   * 700 Hz varia bastante de um quadro para outro). `null` enquanto esse trecho não foi gravado.
   */
  private medirPiso(sons: readonly SomAgendado[], atraso: number): number | null {
    const env = this.batida.env;
    const quadro = (ms: number) => Math.floor(((ms / 1000) * this.taxa - (this.F0 ?? 0)) / this.H);
    const primeiroOutro = sons.find((s) => !ehClique(s.tipo) && !s.preparo);
    const ate = primeiroOutro ? quadro(primeiroOutro.t + atraso - 20) : Infinity;
    const fim = Math.min(env.fim, ate);
    if (fim < env.fim || env.fim - env.inicio >= PISO_MAX_MS) {
      // O som do rudimento no preparo (e quem toca junto com ele) fica de fora: o piso é o que
      // sobra entre um som e outro, como era a contagem só com o clique.
      const fora: [number, number][] = sons
        .filter((s) => s.preparo)
        .map((s) => [
          quadro(s.t + atraso - PERFIL_ANTES_MS - 10),
          quadro(s.t + atraso + PERFIL_DEPOIS_MS + 20),
        ]);
      const todos: number[] = [];
      const livres: number[] = [];
      for (let k = Math.max(env.inicio, fim - PISO_MAX_MS); k < fim; k++) {
        const e = env.get(k);
        todos.push(e);
        if (!fora.some(([de, ate]) => k >= de && k <= ate)) livres.push(e);
      }
      const v = livres.length >= 50 ? livres : todos;
      if (v.length >= 50) return mediana(v) + 5;
      if (fim < env.fim) return v.length ? mediana(v) + 5 : null;
    }
    return null;
  }

  private detectar(): BatidaMic[] {
    const lat = this.latencia;
    if (!lat) return [];
    const env = this.batida.env;
    const amostras = this.batida.amostras;
    const H = this.H;
    const out: BatidaMic[] = [];
    const sons = this.sonsOrdenados();
    if (this.piso === null) {
      this.piso = this.medirPiso(sons, lat.ms);
      if (this.piso === null) return [];
    }
    const piso = this.piso;
    const limiar = piso + SENSIBILIDADE;
    // A energia sem o que o app tocou, quadro a quadro (no mínimo o piso).
    const limpa = this.limpa;
    if (limpa.fim < env.inicio) {
      limpa.saltar(env.inicio);
      this.limiares.saltar(env.inicio);
    }
    for (let k = limpa.fim; k < env.fim; k++) {
      const vaz = this.vazamentoEm(this.ms(k * H + H), sons, lat.ms);
      const resto = 10 ** (env.get(k) / 10) - vaz;
      limpa.push1(Math.max(piso, resto > 0 ? 10 * Math.log10(resto) : -Infinity));
      // E o que sobra tem de passar do próprio som do app: uma batida em cima do clique só vale
      // se for mais forte que ele.
      this.limiares.push1(Math.max(limiar, vaz > 0 ? 10 * Math.log10(vaz) : -Infinity));
    }
    if (this.k < env.inicio + 1) this.k = env.inicio + 1;
    for (; this.k + VIZINHOS_MS < limpa.fim; this.k++) {
      const k = this.k;
      const v = limpa.get(k);
      if (v < this.limiares.get(k)) continue;
      let max = true;
      for (let j = k - VIZINHOS_MS; j <= k + VIZINHOS_MS && max; j++) {
        if (j !== k && (limpa.get(j) > v || (limpa.get(j) === v && j < k))) max = false;
      }
      if (!max) continue;
      let vale = Infinity;
      let kv = k - 1;
      for (let j = Math.max(this.ultimoPico + 1, k - VALE_MS, limpa.inicio); j < k; j++) {
        const e = limpa.get(j);
        if (e < vale) {
          vale = e;
          kv = j;
        }
      }
      if (!(v - vale >= SUBIDA)) continue;
      // Logo depois de uma batida, só vale outra que passe do rabo dela (o que o som da batida
      // ainda tem ali, caindo devagar); o enfeite antes da principal é mais fraco e não sofre.
      const desde = k - this.ultimoPico;
      if (desde <= RABO_MS && v < this.ultimoNivel - RABO_QUEDA_DB_MS * desde + RABO_FOLGA_DB) {
        continue;
      }
      const p = picoEm(amostras.leitor, k * H - H, k * H + 3 * H);
      const inicio = inicioAntes(
        amostras.leitor,
        p,
        0.25,
        Math.round(0.002 * this.taxa),
        Math.round(0.025 * this.taxa),
        kv * H,
      );
      if (inicio - this.ultimoInicio < INTERVALO_MIN_MS * H) continue;
      this.ultimoPico = k;
      this.ultimoNivel = v;
      this.ultimoInicio = inicio;
      out.push({ t: this.ms(inicio - this.atrasoBatida) - lat.ms, db: v });
    }
    return out;
  }
}

// ---------------------------------------------------------------------- calibração

export class ErroCalibracaoMic extends Error {
  constructor(
    /** `clique`: não ouviu o próprio clique; `batidas`: não ouviu as batidas no pad. */
    readonly motivo: 'clique' | 'batidas',
    readonly encontradas: number,
    readonly total: number,
  ) {
    super(
      motivo === 'clique'
        ? `O microfone ouviu ${String(encontradas)} de ${String(total)} cliques.`
        : `O microfone ouviu ${String(encontradas)} de ${String(total)} batidas.`,
    );
    this.name = 'ErroCalibracaoMic';
  }
}

export interface ResultadoCalibracaoMic {
  perfil: PerfilMic;
  latencia: Latencia;
  /** Batidas ouvidas junto com os cliques do fim. */
  toques: number;
}

/** Batidas que a calibração precisa ouvir na parte de bater junto (de 8). */
export const TOQUES_MINIMO = 5;

/**
 * A calibração do microfone, sobre a gravação inteira: primeiro o app toca o clique e o som do
 * rudimento com a pessoa em silêncio (o atraso e quanto cada som aparece na faixa das batidas),
 * depois só o clique, com a pessoa batendo junto como uma nota normal (o volume de um toque, que é
 * a régua da força). Os cliques depois do último som do rudimento são os de bater junto.
 *
 * @param x a gravação, a partir do quadro `frame0` do contexto
 * @param sons tudo o que foi tocado, em ms no relógio do contexto
 */
export function analisarCalibracao(
  x: Float32Array,
  frame0: number,
  taxa: number,
  sons: readonly SomAgendado[],
): ResultadoCalibracaoMic {
  const ordenados = [...sons].sort((a, b) => a.t - b.t);
  let ultimoOutro = -1;
  ordenados.forEach((s, i) => {
    if (!ehClique(s.tipo)) ultimoOutro = i;
  });
  const ouvir = ordenados.slice(0, ultimoOutro + 1);
  const toques = ordenados.slice(ultimoOutro + 1).filter((s) => ehClique(s.tipo));
  const cliques = ouvir.filter((s) => ehClique(s.tipo));

  const H = amostrasPorMs(taxa);
  const ms = (n: number) => ((frame0 + n) / taxa) * 1000;
  const segundos = x.length / taxa + 1;
  const fClique = new Faixa(taxa, H, new FiltroClique(taxa, CLICK_TONES_HZ), segundos);
  const fBatida = new Faixa(taxa, H, filtroBatida(taxa), segundos);
  fClique.push(x);
  fBatida.push(x);

  const filtroMs = (tipo: TipoDeSom) =>
    (atrasoDoFiltro(taxa, tipo === 'cliqueForte' ? 'cliqueForte' : 'clique') / taxa) * 1000;
  const ataques = ataquesDoClique(fClique, taxa).map((a) => ({ ms: ms(a.n), db: a.db }));
  const c = consensoDoAtraso(cliques, ataques, filtroMs);
  if (!c || c.casados < Math.max(3, Math.ceil(0.6 * cliques.length))) {
    throw new ErroCalibracaoMic('clique', c?.casados ?? 0, cliques.length);
  }

  // Quanto cada som aparece na faixa das batidas, quadro a quadro em volta do eco (mediana das
  // vezes que tocou). O quadro k é a janela de 2 ms que começa na amostra kH: centro em kH + H.
  const quadro = (t: number) => Math.round(((t / 1000) * taxa - frame0 - H) / H);
  const largura = PERFIL_ANTES_MS + PERFIL_DEPOIS_MS + 1;
  const vazamento = {} as Record<TipoDeSom, number[]>;
  const amostrasDe: Record<TipoDeSom, number[][]> = {
    clique: [],
    cliqueForte: [],
    toque: [],
    acento: [],
    enfeite: [],
  };
  for (const s of ouvir) {
    const e = s.t + c.atraso;
    const linha: number[] = [];
    for (let d = 0; d < largura; d++) {
      linha.push(fBatida.env.get(quadro(e + d - PERFIL_ANTES_MS)) - c.nivel);
    }
    amostrasDe[s.tipo].push(linha);
  }
  const medidos = TIPOS.filter((t) => amostrasDe[t].length > 0);
  for (const t of TIPOS) {
    // Um som que não tocou na calibração fica com o pior perfil dos que tocaram.
    const fontes = amostrasDe[t].length ? [t] : medidos;
    vazamento[t] = Array.from({ length: largura }, (_, d) => {
      const v = Math.max(
        ...fontes.map((f) => mediana(amostrasDe[f].map((linha) => linha[d] ?? -120))),
      );
      return Number.isFinite(v) ? Math.round(v * 10) / 10 : -120;
    });
  }
  const perfil: PerfilMic = {
    latencia: Math.round(c.atraso),
    variacao: c.variacao,
    clique: Math.round(c.nivel * 10) / 10,
    vazamento,
    toque: null,
  };

  // As batidas junto com os cliques do fim, com o filtro do que o app toca já calibrado.
  const detector = new DetectorMic({ taxa, sons: () => ordenados, perfil, atrasoFixo: true });
  const batidas: BatidaMic[] = [];
  const PEDACO = 1024;
  for (let i = 0; i < x.length; i += PEDACO) {
    batidas.push(...detector.alimentar(frame0 + i, x.subarray(i, Math.min(x.length, i + PEDACO))));
  }
  const intervalo =
    toques.length > 1 ? ((toques.at(-1)?.t ?? 0) - (toques[0]?.t ?? 0)) / (toques.length - 1) : 600;
  const usados = new Set<BatidaMic>();
  const niveis: number[] = [];
  for (const k of toques) {
    let achada: BatidaMic | null = null;
    for (const b of batidas) {
      if (usados.has(b) || Math.abs(b.t - k.t) > intervalo * 0.4) continue;
      if (!achada || Math.abs(b.t - k.t) < Math.abs(achada.t - k.t)) achada = b;
    }
    if (achada) {
      usados.add(achada);
      niveis.push(achada.db);
    }
  }
  if (niveis.length < Math.min(TOQUES_MINIMO, toques.length)) {
    throw new ErroCalibracaoMic('batidas', niveis.length, toques.length);
  }
  perfil.toque = Math.round(mediana(niveis) * 10) / 10;
  return {
    perfil,
    latencia: {
      ms: perfil.latencia,
      variacao: perfil.variacao,
      batidas: c.casados,
      cliques: cliques.length,
    },
    toques: niveis.length,
  };
}

// ---------------------------------------------------------------------- força

/** A força de um toque normal na escala de 0 a 1 (60 de 127, o toque do protótipo). */
export const FORCA_TOQUE = 0.47;
/** Quanto a força sobe por dB acima do toque: 5 dB a mais passam do limiar do forte (0,66). */
export const FORCA_POR_DB = 0.04;

/** A força estimada pelo volume, normalizada pelo toque da calibração. */
export function forcaEstimada(dbBatida: number, toque: number): number {
  const f = FORCA_TOQUE + (dbBatida - toque) * FORCA_POR_DB;
  return Math.round(Math.max(0.01, Math.min(1, f)) * 100) / 100;
}
