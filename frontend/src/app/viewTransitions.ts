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
  'add-open' | 'add-close' | 'bar-open' | 'bar-close' | 'return' | 'door' | 'screen' | 'none';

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

/** O parâmetro `view` da tela da música (`trechos`, `presets`, `mixagem`), ou `null`. */
function viewOf(search: string | undefined): string | null {
  return new URLSearchParams(search).get('view');
}

/**
 * Telas que trocam o corpo do mixer (Presets). A Mixagem e os Trechos são estados do mesmo
 * `SimpleMixer` e animam por dentro (R19, #247).
 */
const SWAPPED_VIEWS = new Set(['presets']);

export function classifyTransition(
  from: Pick<Location, 'pathname'> & { search?: string },
  to: Pick<Location, 'pathname'> & { search?: string },
  ctx: TransitionContext,
): TransitionKind {
  if (to.pathname === '/add' && from.pathname !== '/add') return 'add-open';
  if (from.pathname === '/add' && to.pathname !== '/add') return 'add-close';
  const fromSession = sessionOf(from.pathname);
  const toSession = sessionOf(to.pathname);
  // Mixagem, Trechos e Presets da mesma música (#230): fade curto, sem mexer no áudio.
  if (toSession && toSession === fromSession) {
    const [a, b] = [viewOf(from.search), viewOf(to.search)];
    return a !== b && (SWAPPED_VIEWS.has(a ?? '') || SWAPPED_VIEWS.has(b ?? ''))
      ? 'screen'
      : 'none';
  }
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

/** Até quantas entradas do histórico se lembra como se entrou (o ‹ desfaz a mesma troca). */
const ENTERED_MAX = 50;

/**
 * Retângulo da barrinha, para a tela crescer dela (`bar-open`) e encolher até ela (`bar-close`)
 * no `clip-path`. No mixer ela está escondida: o encolher usa o retângulo guardado, se a janela
 * não mudou de tamanho (girou); senão, encolhe para a borda de baixo.
 */
function trackBar(root: HTMLElement) {
  let size = '';
  return (kind: TransitionKind) => {
    const now = `${String(window.innerWidth)}x${String(window.innerHeight)}`;
    if (kind === 'bar-open') {
      const rect = document.querySelector('[data-player-bar]')?.getBoundingClientRect();
      if (!rect) return;
      size = now;
      root.style.setProperty(
        '--vt-bar',
        `${String(rect.top)}px ${String(window.innerWidth - rect.right)}px ${String(window.innerHeight - rect.bottom)}px ${String(rect.left)}px`,
      );
    } else if (kind === 'bar-close' && size !== now) {
      root.style.removeProperty('--vt-bar');
    }
  };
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
  const bar = trackBar(root);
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
    if (state.historyAction !== 'POP') {
      entered.set(to.key, kind);
      // As mais antigas saem primeiro (o Map guarda a ordem de inserção).
      if (entered.size > ENTERED_MAX) entered.delete(entered.keys().next().value ?? '');
    }
    bar(kind);
    root.dataset.vt = kind;
  });
}
