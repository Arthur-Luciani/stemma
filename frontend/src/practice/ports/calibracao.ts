import type { AgendaDeSom } from '../types';
import type { Latencia, PlanoDeCalibracao } from './types';

/**
 * A calibração (#294, ADR 0039): tocar junto com alguns cliques e medir quanto as batidas chegam
 * depois deles. O atraso típico (mediana) é o que a porta desconta; o desvio diz quanto ele varia.
 */

/** Andamento dos cliques da calibração: devagar, para cada batida casar com um clique só. */
export const CALIB_BPM = 80;
/** Um compasso de contagem antes de medir. */
export const CALIB_CONTAGEM = 4;
/** Cliques medidos. */
export const CALIB_CLIQUES = 12;
/** Batidas que precisam casar com um clique para a medida valer. */
export const CALIB_MINIMO = 8;
/** Acima disto (ms) o atraso varia demais: a tela sugere medir de novo. */
export const VARIACAO_ALTA = 25;

/** O plano padrão (MIDI): um compasso de contagem e 12 cliques medidos, a 80 BPM. */
export function planoPadrao(): PlanoDeCalibracao {
  const beatS = 60 / CALIB_BPM;
  return {
    bpm: CALIB_BPM,
    folgaS: 0.15,
    caudaS: 0.6 * beatS,
    passos: Array.from({ length: CALIB_CONTAGEM + CALIB_CLIQUES }, (_, k) => ({
      batida: k,
      tipo: k % CALIB_CONTAGEM === 0 ? ('cliqueForte' as const) : ('clique' as const),
      fase: k < CALIB_CONTAGEM ? ('count' as const) : ('measure' as const),
      medir: k >= CALIB_CONTAGEM,
    })),
  };
}

export class ErroCalibracao extends Error {
  constructor(
    readonly encontradas: number,
    readonly cliques: number,
  ) {
    super(`Só ${String(encontradas)} de ${String(cliques)} batidas casaram com o clique.`);
    this.name = 'ErroCalibracao';
  }
}

function mediana(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? (s[m] ?? 0) : ((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2;
}

function desvio(v: number[]): number {
  if (v.length < 2) return 0;
  const m = v.reduce((a, b) => a + b, 0) / v.length;
  return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1));
}

/** Os cliques de uma agenda, em ms. */
export function cliquesDaAgenda(agenda: AgendaDeSom): number[] {
  return agenda.sons
    .filter((s) => s.tipo === 'clique' || s.tipo === 'cliqueForte')
    .map((s) => s.t)
    .sort((a, b) => a - b);
}

/**
 * Casa cada clique com a batida mais perto ainda livre, dentro de meio intervalo entre cliques
 * para cada lado, e mede o atraso. `null` se menos de `minimo` batidas casaram.
 *
 * @param batidas instantes das batidas sem latência descontada, em ms no relógio do contexto
 * @param cliques instantes dos cliques, em ms no mesmo relógio
 */
export function medirLatencia(
  batidas: readonly number[],
  cliques: readonly number[],
  minimo = CALIB_MINIMO,
): Latencia | null {
  if (cliques.length === 0) return null;
  let intervalo = Infinity;
  for (let i = 1; i < cliques.length; i++) {
    intervalo = Math.min(intervalo, (cliques[i] ?? 0) - (cliques[i - 1] ?? 0));
  }
  const janela = Number.isFinite(intervalo) ? intervalo / 2 : 250;
  const usadas = new Set<number>();
  const atrasos: number[] = [];
  for (const c of cliques) {
    let melhor = -1;
    let melhorD = Infinity;
    batidas.forEach((b, i) => {
      const d = b - c;
      if (!usadas.has(i) && Math.abs(d) < janela && Math.abs(d) < Math.abs(melhorD)) {
        melhor = i;
        melhorD = d;
      }
    });
    if (melhor >= 0) {
      usadas.add(melhor);
      atrasos.push(melhorD);
    }
  }
  if (atrasos.length < Math.min(minimo, cliques.length)) return null;
  return {
    ms: Math.round(mediana(atrasos)),
    variacao: Math.round(desvio(atrasos) * 10) / 10,
    batidas: atrasos.length,
    cliques: cliques.length,
  };
}
