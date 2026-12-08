import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import { stubAudioGlobals } from '../../test/audio';
import { makeMix, makeSession } from '../../test/fixtures';
import { renderApp } from '../../test/render';
import { apiError, server } from '../../test/server';

describe('Abrir música que só está na nuvem (#175)', () => {
  beforeEach(() => {
    stubAudioGlobals();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });

  it('pede o download ao abrir e mostra o andamento no lugar do mixer', async () => {
    const cloudOnly = makeSession({ storage: 'cloud_only' });
    const downloading = makeSession({
      id: cloudOnly.id,
      storage: 'downloading',
      fetch_progress: 42,
    });
    let opened = 0;
    server.use(
      http.get('*/api/sessions/:id', () => HttpResponse.json(downloading)),
      http.post('*/api/sessions/:id/open', () => {
        opened += 1;
        return HttpResponse.json(downloading);
      }),
    );
    renderApp(`/sessions/${cloudOnly.id}`);

    expect(await screen.findByText('Baixando da nuvem · 42%')).toBeVisible();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '42');
    expect(opened).toBe(1);
    // Ainda não é o mixer.
    expect(screen.queryByRole('button', { name: /Tocar|Reproduzir/ })).not.toBeInTheDocument();
  });

  it('sem conta conectada (409), avisa e leva ao armazenamento na nuvem', async () => {
    const cloudOnly = makeSession({ storage: 'cloud_only' });
    server.use(
      http.get('*/api/sessions/:id', () => HttpResponse.json(cloudOnly)),
      http.post('*/api/sessions/:id/open', () =>
        apiError(409, 'cloud_not_connected', 'Conecte o Google Drive para abrir esta música.'),
      ),
    );
    const { router } = renderApp(`/sessions/${cloudOnly.id}`);

    expect(
      await screen.findByText('Conecte o Google Drive para trazer esta música de volta.'),
    ).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Abrir o armazenamento na nuvem' }));
    expect(router.state.location.pathname).toBe('/nuvem');
  });

  it('quando o download termina, o mixer abre sozinho', async () => {
    const id = makeSession().id;
    let storage: 'downloading' | 'local' = 'downloading';
    server.use(
      http.get('*/api/sessions/:id', () =>
        HttpResponse.json(
          makeSession({ id, storage, fetch_progress: storage === 'local' ? null : 90 }),
        ),
      ),
      http.post('*/api/sessions/:id/open', () =>
        HttpResponse.json(makeSession({ id, storage: 'downloading', fetch_progress: 90 })),
      ),
      http.get('*/api/sessions/:id/mix', () => HttpResponse.json(makeMix())),
      http.get('*/api/sessions/:id/peaks/*', () =>
        HttpResponse.json({ duration_s: 182, peaks: [0.2, 0.8] }),
      ),
    );
    const { client } = renderApp(`/sessions/${id}`);
    expect(await screen.findByText('Baixando da nuvem · 90%')).toBeVisible();

    storage = 'local';
    await client.invalidateQueries({ queryKey: ['sessions', 'detail', id] });
    await waitFor(() => {
      expect(screen.queryByText(/Baixando da nuvem/)).not.toBeInTheDocument();
    });
  });

  it('o download falhou (volta para só na nuvem): texto próprio e "Tentar de novo" pede de novo', async () => {
    const id = makeSession().id;
    let storage: 'downloading' | 'cloud_only' = 'downloading';
    let opened = 0;
    server.use(
      http.get('*/api/sessions/:id', () =>
        HttpResponse.json(makeSession({ id, storage, fetch_progress: 10 })),
      ),
      http.post('*/api/sessions/:id/open', () => {
        opened += 1;
        return HttpResponse.json(makeSession({ id, storage, fetch_progress: 10 }));
      }),
    );
    const { client } = renderApp(`/sessions/${id}`);
    expect(await screen.findByText('Baixando da nuvem · 10%')).toBeVisible();

    storage = 'cloud_only';
    await client.invalidateQueries({ queryKey: ['sessions', 'detail', id] });
    expect(await screen.findByText(/O download não terminou/)).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() => {
      expect(opened).toBe(2);
    });
  });
});
