import { act, render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';

import { usePresetsNav } from './presetsNav';

type Nav = ReturnType<typeof usePresetsNav>;

/** Monta o hook numa rota e devolve a navegação e, a cada troca, se pediu View Transition. */
function setup(where: 'screen' | 'panel', initial: string) {
  let nav: Nav | undefined;
  function Probe() {
    nav = usePresetsNav(where);
    return null;
  }
  const router = createMemoryRouter([{ path: '/sessions/:id', element: <Probe /> }], {
    initialEntries: [initial],
  });
  const transitions: boolean[] = [];
  router.subscribe((_state, opts) => {
    transitions.push(Boolean(opts.viewTransitionOpts));
  });
  render(<RouterProvider router={router} />);
  return {
    router,
    transitions,
    nav: () => {
      if (!nav) throw new Error('hook não montou');
      return nav;
    },
  };
}

describe('usePresetsNav: View Transition (#244, ADR 0024)', () => {
  it('no celular, abrir e fechar a lista pedem viewTransition', async () => {
    const t = setup('screen', '/sessions/a');
    await act(() => {
      t.nav().open();
      return Promise.resolve();
    });
    expect(t.router.state.location.search).toBe('?view=presets');
    await act(() => {
      t.nav().closeList();
      return Promise.resolve();
    });
    expect(t.router.state.location.search).toBe('');
    expect(t.transitions).toEqual([true, true]);
  });

  it('no painel do PC, abrir e fechar seguem secos', async () => {
    const t = setup('panel', '/sessions/a');
    await act(() => {
      t.nav().open();
      return Promise.resolve();
    });
    await act(() => {
      t.nav().closeList();
      return Promise.resolve();
    });
    expect(t.transitions).toEqual([false, false]);
  });
});
