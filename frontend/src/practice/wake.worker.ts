/**
 * O despertador da tentativa (#333): avisa depois de `ms`, e um pedido novo troca o anterior. Num
 * Worker porque os temporizadores da página atrasam com ela ocupada ou fora da tela.
 */
let timer: ReturnType<typeof setTimeout> | undefined;

self.onmessage = (e: MessageEvent<{ id: number; ms: number }>) => {
  const { id, ms } = e.data;
  clearTimeout(timer);
  timer = setTimeout(() => {
    self.postMessage(id);
  }, ms);
};
