import { createMemoryRouter } from 'react-router';

import {
  classifyTransition,
  installViewTransitions,
  type TransitionContext,
} from './viewTransitions';

const at = (pathname: string) => ({ pathname });
const ctx = (over: Partial<TransitionContext> = {}): TransitionContext => ({
  playing: null,
  dooring: () => false,
  enteredBy: undefined,
  pop: false,
  ...over,
});

describe('classifyTransition', () => {
  it('Adicionar sobe e desce', () => {
    expect(classifyTransition(at('/'), at('/add'), ctx())).toBe('add-open');
    expect(classifyTransition(at('/add'), at('/'), ctx({ pop: true }))).toBe('add-close');
  });

  it('a música do player abre pela barrinha; outra, pela porta ou seco', () => {
    expect(classifyTransition(at('/'), at('/sessions/a'), ctx({ playing: 'a' }))).toBe('bar-open');
    expect(
      classifyTransition(at('/'), at('/sessions/b'), ctx({ playing: 'a', dooring: () => true })),
    ).toBe('door');
    expect(classifyTransition(at('/'), at('/sessions/b'), ctx({ playing: 'a' }))).toBe('none');
  });

  it('sair do mixer volta para a barrinha; o ‹ de quem veio por ela encolhe', () => {
    expect(classifyTransition(at('/sessions/a'), at('/'), ctx({ playing: 'a' }))).toBe('return');
    expect(
      classifyTransition(
        at('/sessions/a'),
        at('/'),
        ctx({ playing: 'a', pop: true, enteredBy: 'bar-open' }),
      ),
    ).toBe('bar-close');
    expect(
      classifyTransition(at('/sessions/a'), at('/'), ctx({ playing: 'a', enteredBy: 'door' })),
    ).toBe('return');
  });

  it('Presets troca com fade; a Mixagem, os Trechos e outros parâmetros ficam secos (animam por dentro)', () => {
    const on = (search: string) => ({ pathname: '/sessions/a', search });
    expect(classifyTransition(on(''), on('?view=presets'), ctx({ playing: 'a' }))).toBe('screen');
    expect(classifyTransition(on(''), on('?view=trechos'), ctx({ playing: 'a' }))).toBe('none');
    expect(classifyTransition(on('?view=trechos'), on(''), ctx({ playing: 'a', pop: true }))).toBe(
      'none',
    );
    expect(
      classifyTransition(on('?view=trechos'), on('?view=presets'), ctx({ playing: 'a' })),
    ).toBe('screen');
    expect(classifyTransition(on('?view=presets'), on(''), ctx({ playing: 'a', pop: true }))).toBe(
      'screen',
    );
    expect(classifyTransition(on(''), on('?view=mixagem'), ctx({ playing: 'a' }))).toBe('none');
    expect(classifyTransition(on(''), on('?treino=1'), ctx({ playing: 'a' }))).toBe('none');
  });

  it('a tela de outra música (processando) sai seco', () => {
    expect(classifyTransition(at('/sessions/b'), at('/'), ctx({ playing: 'a' }))).toBe('none');
    expect(classifyTransition(at('/'), at('/sobre'), ctx())).toBe('none');
  });
});

describe('installViewTransitions', () => {
  afterEach(() => {
    delete document.documentElement.dataset.vt;
  });

  const routes = [
    { path: '/', element: null },
    { path: '/add', element: null },
    { path: '/sobre', element: null },
  ];

  it('marca o <html> só nas trocas que pediram View Transition', async () => {
    const router = createMemoryRouter(routes, { initialEntries: ['/'] });
    const stop = installViewTransitions(router);

    await router.navigate('/sobre');
    expect(document.documentElement.dataset.vt).toBeUndefined();

    await router.navigate('/add', { viewTransition: true });
    expect(document.documentElement.dataset.vt).toBe('add-open');

    // O back repete o par ao contrário (o roteador guarda que a ida foi com transição).
    await router.navigate(-1);
    expect(document.documentElement.dataset.vt).toBe('add-close');
    expect(router.state.location.pathname).toBe('/sobre');

    // Uma troca sem transição não deixa o tipo anterior no <html>.
    await router.navigate('/');
    expect(document.documentElement.dataset.vt).toBeUndefined();
    stop();
    router.dispose();
  });

  it('sem document.startViewTransition (jsdom), a navegação acontece normalmente', async () => {
    expect('startViewTransition' in document).toBe(false);
    const router = createMemoryRouter(routes, { initialEntries: ['/'] });
    installViewTransitions(router);
    await router.navigate('/add', { viewTransition: true });
    expect(router.state.location.pathname).toBe('/add');
    router.dispose();
  });
});
