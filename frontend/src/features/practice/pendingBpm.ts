/**
 * O andamento que o resultado pede ao voltar para a tela de praticar (#296): "Subir para 86" volta
 * no histórico (o back do Android não empilha a tela de praticar duas vezes) e deixa o BPM aqui;
 * a tela de praticar, ao montar, troca o `?bpm=` da URL por ele. Vale uma vez.
 */
let pending: { n: number; bpm: number } | null = null;

export function setPendingBpm(n: number, bpm: number): void {
  pending = { n, bpm };
}

export function takePendingBpm(n: number): number | null {
  const p = pending;
  pending = null;
  return p?.n === n ? p.bpm : null;
}
