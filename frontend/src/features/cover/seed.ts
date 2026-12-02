/** Maior nº da capa gerada (ADR 0025): o banco guarda só ele. */
export const SEED_MAX = 9999;

/** Sorteia um nº de 1 a 9999 diferente do atual ("Sortear de novo"). */
export function randomSeed(current?: number): number {
  for (;;) {
    const seed = 1 + Math.floor(Math.random() * SEED_MAX);
    if (seed !== current) return seed;
  }
}
