import type { Location } from 'react-router';

import { player } from '../audio/player';
import { door } from '../features/door/door';

/**
 * Trocas de tela com View Transitions (#68, ADR 0024). O roteador (React Router 7) roda a
 * transição quando o link pede `viewTransition` e repete o par na volta (POP). Aqui só se diz
 * **qual** é a troca: o `data-vt` no `<html>` escolhe as animações em `viewTransitions.css`.
 * Sem `document.startViewTransition`, o roteador troca direto e nada disso aparece.
 */
export type TransitionKind =
  'add-open' | 'add-close' | 'bar-open' | 'bar-close' | 'return' | 'door' | 'none';

const SESSION_PATH = /^\/sessions\/([^/]+)$/;

function sessionOf(pathname: string): string | null {
  return SESSION_PATH.exec(pathname)?.[1] ?? null;
}

export interface TransitionContext {
  /** A música no player (a da barrinha), ou `null`. */
  playing: string | null;
  /** A porta está abrindo esta música agora. */
  dooring: (sessionId: string) => boolean;
  /** Como se entrou na tela de onde se está saindo (para o ‹ desfazer a mesma troca). */
  enteredBy: TransitionKind | undefined;
  pop: boolean;
}

export function classifyTransition(
  from: Pick<Location, 'pathname'>,
  to: Pick<Location, 'pathname'>,
  ctx: TransitionContext,
): TransitionKind {
  if (to.pathname === '/add' && from.pathname !== '/add') return 'add-open';
  if (from.pathname === '/add' && to.pathname !== '/add') return 'add-close';
  const fromSession = sessionOf(from.pathname);
  const toSession = sessionOf(to.pathname);
  if (toSession && toSession !== fromSession) {
    if (ctx.dooring(toSession)) return 'door';
    if (toSession === ctx.playing) return 'bar-open';
    return 'none';
  }
  if (fromSession && fromSession === ctx.playing) {
    // O ‹ de quem veio pela barrinha encolhe de volta; o resto (a porta, a fila) viaja até ela.
    return ctx.pop && ctx.enteredBy === 'bar-open' ? 'bar-close' : 'return';
  }
  return 'none';
}

interface RouterLike {
  state: { location: Location };
  subscribe: (
    fn: (
      state: { location: Location; historyAction: string },
      opts: { viewTransitionOpts?: unknown },
    ) => void,
  ) => () => void;
}

/** Retângulo da barrinha, para a tela crescer dela (e encolher até ela) no `clip-path`. */
function rememberBar(root: HTMLElement) {
  const bar = document.querySelector('[data-player-bar]');
  if (!bar) return;
  const rect = bar.getBoundingClientRect();
  const { innerWidth: w, innerHeight: h } = window;
  root.style.setProperty(
    '--vt-bar',
    `${String(rect.top)}px ${String(w - rect.right)}px ${String(h - rect.bottom)}px ${String(rect.left)}px`,
  );
}

/**
 * Registra o classificador no roteador. Tem que vir **antes** do `RouterProvider`: os inscritos
 * são chamados na ordem, e o `data-vt` precisa estar no `<html>` antes de a transição capturar
 * a tela velha.
 */
export function installViewTransitions(router: RouterLike): () => void {
  const root = document.documentElement;
  let last = router.state.location;
  // Como se entrou em cada entrada do histórico (pela `key`), para o ‹ desfazer a troca.
  const entered = new Map<string, TransitionKind>();
  return router.subscribe((state, opts) => {
    const from = last;
    const to = state.location;
    if (from.key === to.key) return;
    last = to;
    if (!opts.viewTransitionOpts) {
      delete root.dataset.vt;
      return;
    }
    const kind = classifyTransition(from, to, {
      playing: player.getSnapshot().sessionId,
      dooring: (id) => door.opening(id),
      enteredBy: entered.get(from.key),
      pop: state.historyAction === 'POP',
    });
    // Voltar descarta a entrada de onde se saiu: o mapa fica do tamanho do histórico.
    if (state.historyAction === 'POP') entered.delete(from.key);
    else entered.set(to.key, kind);
    if (kind === 'bar-open') rememberBar(root);
    root.dataset.vt = kind;
  });
}
