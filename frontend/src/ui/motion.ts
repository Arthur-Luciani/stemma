/**
 * Duração de um token de movimento (`--dur-*`, tokens.css) em ms, para os poucos casos em que o
 * JS precisa esperar uma animação (a porta, a virada do processando). Sem o token (jsdom), 0.
 */
export function durationMs(token: string, element: Element = document.documentElement): number {
  const value = getComputedStyle(element).getPropertyValue(token).trim();
  const number = parseFloat(value);
  if (Number.isNaN(number)) return 0;
  return value.endsWith('ms') ? number : number * 1000;
}
