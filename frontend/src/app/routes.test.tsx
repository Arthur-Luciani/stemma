import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import { stubAudioGlobals } from '../test/audio';
import { makeMix, makeSession, makeSystemUpdate } from '../test/fixtures';
import { renderApp } from '../test/render';
import { apiError, server } from '../test/server';
import { FakeWebSocket } from '../test/websocket';

describe('rotas e layout', () => {
  it('celular: a Biblioteca é a tela inicial, com as abas no pé; Adicionar no pé', async () => {
    renderApp('/');
    expect(await screen.findByRole('heading', { name: 'Biblioteca' })).toBeInTheDocument();
    const tabs = screen.getByRole('navigation', { name: 'Seções' });
    expect(within(tabs).getByRole('link', { name: 'Músicas' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.queryByRole('link', { name: 'Mixer' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Descobrir' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Adicionar' })).toHaveAttribute('href', '/add');
    expect(screen.queryByRole('banner')).not.toBeInTheDocument();
  });

  it('celular: o Adicionar só aparece na Biblioteca', async () => {
    const session = makeSession({ title: 'Do It', state: 'draft' });
    server.use(http.get('*/api/sessions/:id', () => HttpResponse.json(session)));
    renderApp(`/sessions/${session.id}`);
    expect(await screen.findByRole('heading', { name: 'Do It' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Adicionar' })).not.toBeInTheDocument();
  });

  it('desktop: topbar com as abas ao lado do logo, a Biblioteca e Adicionar', async () => {
    const session = makeSession({ state: 'draft', title: 'Do It', code: 'ST-042' });
    server.use(http.get('*/api/sessions/:id', () => HttpResponse.json(session)));
    renderApp(`/sessions/${session.id}`, { desktop: true });
    expect(await screen.findByRole('heading', { name: 'Do It' })).toBeInTheDocument();
    const topbar = screen.getByRole('banner');
    const tabs = within(topbar).getByRole('navigation', { name: 'Seções' });
    // A música é da seção Músicas, mesmo em tela cheia.
    expect(within(tabs).getByRole('link', { name: 'Músicas' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(tabs).getByRole('link', { name: 'Prática' })).toHaveAttribute('href', '/pratica');
    expect(within(topbar).queryByRole('link', { name: 'Mixer' })).not.toBeInTheDocument();
    expect(
      within(topbar).getByRole('link', { name: 'Stemma: ir para a Biblioteca' }),
    ).toHaveAttribute('href', '/');
    expect(within(topbar).getByRole('link', { name: 'Adicionar' })).toHaveAttribute('href', '/add');
  });

  it('/sessions (a Biblioteca antiga) vai para / mantendo busca, filtro e ordem', async () => {
    const { router } = renderApp('/sessions?f=ready&q=nelly&sort=title');
    expect(await screen.findByRole('heading', { name: 'Biblioteca' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
    expect(router.state.location.search).toBe('?f=ready&q=nelly&sort=title');
    expect(router.state.historyAction).toBe('REPLACE');
  });

  it('celular: o chip de versão nova e o ⓘ ficam só no cabeçalho da Biblioteca', async () => {
    server.use(
      http.get('*/api/system/update', () =>
        HttpResponse.json(makeSystemUpdate({ latest_version: '1.5.1', available: true })),
      ),
    );
    const { router } = renderApp('/');
    expect(await screen.findByRole('link', { name: 'v1.5.1 disponível' })).toBeInTheDocument();
    await router.navigate('/add');
    expect(await screen.findByRole('heading', { name: 'Adicionar' })).toBeInTheDocument();
    expect(screen.queryByText(/v1.5.1 disponível/)).not.toBeInTheDocument();
  });

  it('abre o /ws uma vez', async () => {
    renderApp('/');
    await screen.findByRole('heading', { name: 'Biblioteca' });
    expect(FakeWebSocket.instances.filter((s) => !s.closed)).toHaveLength(1);
    expect(FakeWebSocket.latest().url).toMatch(/\/ws$/);
  });

  it('rota inexistente mostra 404 com volta para a Biblioteca', async () => {
    renderApp('/nada/aqui');
    expect(await screen.findByText('Página não encontrada')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Ir para a Biblioteca' }));
    expect(await screen.findByRole('heading', { name: 'Biblioteca' })).toBeInTheDocument();
  });

  it('sessão que não existe mostra 404', async () => {
    server.use(
      http.get('*/api/sessions/:id', () => apiError(404, 'session_not_found', 'Não existe.')),
    );
    renderApp('/sessions/00000000-0000-4000-8000-000000000999');
    expect(await screen.findByText('Página não encontrada')).toBeInTheDocument();
  });

  it('celular: o mixer é tela cheia, sem a linha de pé (Adicionar)', async () => {
    stubAudioGlobals();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const session = makeSession({ title: 'Do It', code: 'ST-042' });
    server.use(
      http.get('*/api/sessions/:id', () => HttpResponse.json(session)),
      http.get('*/api/sessions/:id/mix', () => HttpResponse.json(makeMix())),
      http.get('*/api/sessions/:id/peaks/*', () =>
        HttpResponse.json({ duration_s: 182, peaks: [0.5] }),
      ),
    );
    renderApp(`/sessions/${session.id}`);
    // Espera o mixer de verdade: o cabeçalho mínimo também tem o título e é trocado por ele.
    expect(await screen.findByRole('radiogroup', { name: 'Presets' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Do It' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Adicionar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Seções' })).not.toBeInTheDocument();
    vi.restoreAllMocks();
  });
});

describe('abas das seções (ADR 0038)', () => {
  const tab = (name: string) =>
    within(screen.getByRole('navigation', { name: 'Seções' })).getByRole('link', { name });

  it('cada aba tem URL e marca a ativa pelo caminho', async () => {
    renderApp('/partituras');
    expect(await screen.findByRole('heading', { name: 'Partituras' })).toBeInTheDocument();
    expect(screen.getByText('Ainda não há partituras')).toBeInTheDocument();
    expect(tab('Partituras')).toHaveAttribute('aria-current', 'page');
    expect(tab('Músicas')).not.toHaveAttribute('aria-current');
    expect(tab('Músicas')).toHaveAttribute('href', '/');
    expect(tab('Prática')).toHaveAttribute('href', '/pratica');
  });

  it('tocar em outra aba empilha a raiz dela, e o back volta para onde se estava', async () => {
    const { router } = renderApp('/');
    await screen.findByRole('heading', { name: 'Biblioteca' });
    await userEvent.click(tab('Prática'));
    expect(await screen.findByRole('heading', { name: 'Prática' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/pratica');
    expect(router.state.historyAction).toBe('PUSH');
    expect(tab('Prática')).toHaveAttribute('aria-current', 'page');

    await userEvent.click(tab('Partituras'));
    expect(await screen.findByRole('heading', { name: 'Partituras' })).toBeInTheDocument();

    await router.navigate(-1);
    expect(await screen.findByRole('heading', { name: 'Prática' })).toBeInTheDocument();
    await router.navigate(-1);
    expect(await screen.findByRole('heading', { name: 'Biblioteca' })).toBeInTheDocument();
    expect(tab('Músicas')).toHaveAttribute('aria-current', 'page');
  });

  it('a mesma aba, numa subtela, volta para a raiz trocando a entrada', async () => {
    const { router } = renderApp('/');
    await screen.findByRole('heading', { name: 'Biblioteca' });
    await router.navigate('/add');
    expect(await screen.findByRole('heading', { name: 'Adicionar' })).toBeInTheDocument();
    // O Adicionar é da seção Músicas.
    expect(tab('Músicas')).toHaveAttribute('aria-current', 'page');
    await userEvent.click(tab('Músicas'));
    expect(await screen.findByRole('heading', { name: 'Biblioteca' })).toBeInTheDocument();
    expect(router.state.historyAction).toBe('REPLACE');
  });

  it('na raiz, tocar de novo na aba não faz nada', async () => {
    const { router } = renderApp('/pratica');
    await screen.findByRole('heading', { name: 'Prática' });
    const before = router.state.location.key;
    await userEvent.click(tab('Prática'));
    expect(router.state.location.key).toBe(before);
    expect(router.state.historyAction).toBe('POP');
  });

  it('o Sobre é tela cheia, sem as abas', async () => {
    renderApp('/sobre');
    expect(await screen.findByRole('heading', { name: 'Sobre o Stemma' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Seções' })).not.toBeInTheDocument();
  });

  it('desktop: as abas da topbar levam à Prática e às Partituras', async () => {
    renderApp('/', { desktop: true });
    await screen.findAllByRole('heading', { name: 'Biblioteca' });
    await userEvent.click(tab('Partituras'));
    expect(await screen.findByRole('heading', { name: 'Partituras' })).toBeInTheDocument();
    expect(tab('Partituras')).toHaveAttribute('aria-current', 'page');
  });
});
