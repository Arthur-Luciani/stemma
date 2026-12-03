import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import { stubAudioGlobals } from '../test/audio';
import { makeMix, makeSession, makeSystemUpdate } from '../test/fixtures';
import { renderApp } from '../test/render';
import { apiError, server } from '../test/server';
import { FakeWebSocket } from '../test/websocket';

describe('rotas e layout', () => {
  it('celular: a Biblioteca é a tela inicial, sem bottom nav; Adicionar no pé', async () => {
    renderApp('/');
    expect(await screen.findByRole('heading', { name: 'Biblioteca' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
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

  it('desktop: topbar sem abas, com logo para a Biblioteca e Adicionar', async () => {
    const session = makeSession({ state: 'draft', title: 'Do It', code: 'ST-042' });
    server.use(http.get('*/api/sessions/:id', () => HttpResponse.json(session)));
    renderApp(`/sessions/${session.id}`, { desktop: true });
    expect(await screen.findByRole('heading', { name: 'Do It' })).toBeInTheDocument();
    const topbar = screen.getByRole('banner');
    expect(within(topbar).queryByRole('navigation')).not.toBeInTheDocument();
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
    vi.restoreAllMocks();
  });
});
