import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import { makeSession, sessionList } from '../test/fixtures';
import { setLandscape } from '../test/media';
import { renderApp } from '../test/render';
import { server } from '../test/server';

/**
 * Celular deitado (#84): as telas só adaptadas continuam as de em pé (a coluna centralizada é
 * CSS) e não quebram; ficam fora da família do mixer (`data-layout="wide"`), e as gavetas viram
 * o painel lateral (o mesmo diálogo, com ✕).
 */
describe('Telas só adaptadas, deitado', () => {
  beforeEach(() => {
    setLandscape(true);
  });

  const notWide = () => {
    expect(document.querySelector('[data-layout="wide"]')).toBeNull();
  };

  it('Biblioteca: abre, e o ⋯ da música vira painel lateral com ✕', async () => {
    const song = makeSession({ state: 'ready', title: 'Moanin’', artist: 'Art Blakey' });
    server.use(http.get('*/api/sessions', () => HttpResponse.json(sessionList([song]))));
    renderApp('/');
    await userEvent.click(await screen.findByRole('button', { name: 'Mais ações: Moanin’' }));
    const panel = screen.getByRole('dialog');
    await userEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(panel).not.toBeInTheDocument();
    notWide();
  });

  it('Adicionar abre na coluna', async () => {
    renderApp('/add');
    expect(await screen.findByRole('heading', { name: 'Adicionar' })).toBeInTheDocument();
    notWide();
  });

  it('Sobre abre em tela cheia na coluna', async () => {
    renderApp('/sobre');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Sobre o Stemma' }),
    ).toBeInTheDocument();
    notWide();
  });

  it.each([
    ['processando', makeSession({ state: 'queued', title: 'Trooper' }), 'Cancelar'],
    [
      'com falha',
      makeSession({ state: 'failed', title: 'Trooper', error_message: 'Vídeo indisponível.' }),
      'Tentar de novo',
    ],
    ['rascunho', makeSession({ state: 'draft', title: 'Trooper' }), 'Separar'],
  ])(
    'a música %s abre a tela de acompanhamento (ou o rascunho) na coluna',
    async (_, session, action) => {
      server.use(http.get('*/api/sessions/:id', () => HttpResponse.json(session)));
      renderApp(`/sessions/${session.id}`);
      expect(await screen.findByRole('button', { name: action })).toBeInTheDocument();
      await waitFor(notWide);
    },
  );
});
