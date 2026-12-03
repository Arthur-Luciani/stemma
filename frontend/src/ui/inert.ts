/**
 * `inert` no elemento (sem foco nem clique, fora da árvore de acessibilidade). O React 18 não
 * tipa o atributo; com a string vazia ele chega ao DOM.
 */
export const inertProps = (on: boolean): Record<string, string | undefined> => ({
  inert: on ? '' : undefined,
});
