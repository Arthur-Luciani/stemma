/** Números à vista: todos até 7 páginas; acima disso, a 1ª, a última e a vizinhança da atual. */
export function pageItems(page: number, count: number): (number | 'gap')[] {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i + 1);
  const near = [page - 1, page, page + 1].filter((n) => n > 1 && n < count);
  const items: (number | 'gap')[] = [1];
  if ((near[0] ?? count) > 2) items.push('gap');
  items.push(...near);
  if ((near[near.length - 1] ?? 1) < count - 1) items.push('gap');
  items.push(count);
  return items;
}
