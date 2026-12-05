/** Move o item de `from` para `to` (índices da lista original), sem mudar a lista recebida. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const next = items.slice();
  if (from < 0 || from >= next.length) return next;
  const target = Math.max(0, Math.min(next.length - 1, to));
  const [item] = next.splice(from, 1) as [T];
  next.splice(target, 0, item);
  return next;
}

/** Duração total em segundos (as músicas sem duração ficam de fora). */
export function totalDuration(items: readonly { duration_s?: number | null }[]): number {
  return items.reduce((sum, item) => sum + (item.duration_s ?? 0), 0);
}

/** Texto para buscar sem acento nem caixa (a lista de repertórios é filtrada no cliente). */
export function searchKey(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function matchesSearch(text: string, q: string): boolean {
  const key = searchKey(text);
  return searchKey(q)
    .split(' ')
    .every((token) => key.includes(token));
}
