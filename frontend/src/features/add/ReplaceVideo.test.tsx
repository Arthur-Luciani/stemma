import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import type { Session, SessionSourceReplace } from '../../api/types';
import { makeJob, makeResult, makeSession } from '../../test/fixtures';
import { nth } from '../../test/helpers';
import { renderApp } from '../../test/render';
import { server } from '../../test/server';

const other = makeResult({
  source_url: 'https://www.youtube.com/watch?v=outro',
  source_title: 'Pink Floyd - Echoes (2011 Remaster)',
  source_channel: 'Pink Floyd - Topic',
  artist: 'Pink Floyd - Topic',
  title: 'Echoes (2011 Remaster)',
});

/** Música que falhou no download, a busca e o `POST /source`; depois da troca ela fica na fila. */
function backend(failed: Session) {
  let current = failed;
  const replaced: SessionSourceReplace[] = [];
  const created: unknown[] = [];
  const searched: string[] = [];
  server.use(
    http.get('*/api/sessions/:id', () => HttpResponse.json(current)),
    http.get('*/api/jobs', () =>
      HttpResponse.json({
        items: current.state === 'failed' ? [makeJob({ state: 'failed' }, current)] : [],
      }),
    ),
    http.get('*/api/search', ({ request }) => {
      searched.push(new URL(request.url).searchParams.get('q') ?? '');
      return HttpResponse.json({ items: [other] });
    }),
    http.post('*/api/sessions', async ({ request }) => {
      created.push(await request.json());
      return HttpResponse.json(makeSession(), { status: 201 });
    }),
    http.post('*/api/sessions/:id/source', async ({ request }) => {
      const body = (await request.json()) as SessionSourceReplace;
      replaced.push(body);
      current = {
        ...current,
        ...body,
        state: 'queued',
        error_message: null,
        error_code: null,
        cover: null,
      };
      return HttpResponse.json(makeJob({ state: 'queued', position: 1 }, current), {
        status: 201,
      });
    }),
  );
  return { replaced, created, searched };
}

const failedSong = () =>
  makeSession({
    state: 'failed',
    code: 'ST-044',
    artist: 'Pink Floyd',
    title: 'Echoes',
    error_message: 'O YouTube pediu login para este vídeo.',
  });

describe('Escolher outro vídeo (#82)', () => {
  it('celular: da falha, abre o Adicionar buscando; o vídeo novo substitui e volta para a música', async () => {
    const failed = failedSong();
    const api = backend(failed);
    const { router } = renderApp('/');
    await screen.findByRole('heading', { name: 'Biblioteca' });
    await act(() => router.navigate(`/sessions/${failed.id}`));

    await userEvent.click(await screen.findByRole('link', { name: 'Escolher outro vídeo' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/add');
    });
    const params = new URLSearchParams(router.state.location.search);
    expect(params.get('q')).toBe('Pink Floyd Echoes');
    expect(params.get('troca')).toBe(failed.id);
    expect(router.state.historyAction).toBe('PUSH');

    // A busca já vem pronta, com a faixa da troca.
    const banner = await screen.findByRole('status');
    expect(banner).toHaveTextContent('Trocando o vídeo de');
    expect(banner).toHaveTextContent('Pink Floyd — Echoes');
    const list = await screen.findByRole('list', { name: 'Resultados da busca' });
    expect(api.searched).toEqual(['Pink Floyd Echoes']);

    // A confirmação vem com o artista e o título da música, não os do vídeo.
    await userEvent.click(nth(within(list).getAllByRole('button'), 0));
    const sheet = await screen.findByRole('dialog', { name: 'Confirme artista e título' });
    expect(within(sheet).getByRole('combobox', { name: 'Artista' })).toHaveValue('Pink Floyd');
    expect(within(sheet).getByRole('textbox', { name: 'Título' })).toHaveValue('Echoes');
    expect(within(sheet).queryByRole('button', { name: 'Separar' })).not.toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole('button', { name: 'Trocar e separar' }));

    expect(await screen.findByText('ST-044 entrou na fila')).toBeInTheDocument();
    expect(api.replaced).toEqual([
      expect.objectContaining({
        source_url: 'https://www.youtube.com/watch?v=outro',
        source_title: 'Pink Floyd - Echoes (2011 Remaster)',
        artist: 'Pink Floyd',
        title: 'Echoes',
      }),
    ]);
    // Não cria outra música.
    expect(api.created).toEqual([]);
    // Volta para a música, que já está na fila.
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/sessions/${failed.id}`);
    });
    expect(await screen.findByText(/^(1º na fila|Na fila)$/)).toBeInTheDocument();
    expect(screen.queryByText('Falhou')).not.toBeInTheDocument();
    // O histórico ficou Biblioteca → música: o back volta para a Biblioteca.
    await act(() => router.navigate(-1));
    expect(router.state.location.pathname).toBe('/');
  });

  it('celular: o back do Android no Adicionar volta para a música que falhou', async () => {
    const failed = failedSong();
    backend(failed);
    const { router } = renderApp(`/sessions/${failed.id}`);
    await userEvent.click(await screen.findByRole('link', { name: 'Escolher outro vídeo' }));
    await screen.findByRole('list', { name: 'Resultados da busca' });

    await act(() => router.navigate(-1));

    expect(router.state.location.pathname).toBe(`/sessions/${failed.id}`);
    expect(await screen.findByText('Falhou')).toBeInTheDocument();
  });

  it('PC: pela fila, o painel troca o vídeo (Trocar e separar) e volta para a Biblioteca', async () => {
    const failed = failedSong();
    const api = backend(failed);
    const { router } = renderApp('/', { desktop: true });
    const dock = await screen.findByRole('region', { name: 'Processamento' });
    await userEvent.click(within(dock).getByRole('button', { name: 'Expandir processamento' }));
    await userEvent.click(screen.getByRole('link', { name: 'Escolher outro vídeo' }));

    const dialog = await screen.findByRole('dialog', { name: 'Adicionar música' });
    const banner = (await within(dialog).findByText('Trocando o vídeo de')).closest(
      '[role="status"]',
    );
    expect(banner).toHaveTextContent('Pink Floyd — Echoes');
    expect(await within(dialog).findByRole('combobox', { name: 'Artista' })).toHaveValue(
      'Pink Floyd',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Trocar e separar' }));
    expect(await screen.findByText('ST-044 entrou na fila')).toBeInTheDocument();
    expect(api.replaced).toHaveLength(1);
    expect(api.created).toEqual([]);
    // Fechou o painel voltando no histórico (de onde se veio: a Biblioteca).
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/');
    });
  });

  it('o ✕ da faixa volta ao Adicionar normal, mantendo a busca', async () => {
    const failed = failedSong();
    const api = backend(failed);
    const { router } = renderApp(`/add?q=Pink+Floyd+Echoes&troca=${failed.id}`, {
      desktop: true,
    });
    await screen.findByText('Trocando o vídeo de');
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar como música nova' }));
    await waitFor(() => {
      expect(router.state.location.search).not.toContain('troca');
      expect(new URLSearchParams(router.state.location.search).get('q')).toBe('Pink Floyd Echoes');
    });
    expect(screen.queryByText('Trocando o vídeo de')).not.toBeInTheDocument();

    const list = await screen.findByRole('list', { name: 'Resultados da busca' });
    await userEvent.click(nth(within(list).getAllByRole('button'), 0));
    expect(await screen.findByRole('button', { name: 'Separar' })).toBeInTheDocument();
    expect(api.replaced).toEqual([]);
  });

  it('com uma música que não está mais em Falhou, o Adicionar segue normal', async () => {
    const ready = makeSession({ state: 'ready', artist: 'Pink Floyd', title: 'Echoes' });
    backend(ready);
    renderApp(`/add?q=Pink+Floyd+Echoes&troca=${ready.id}`, { desktop: true });
    const list = await screen.findByRole('list', { name: 'Resultados da busca' });
    await userEvent.click(nth(within(list).getAllByRole('button'), 0));
    expect(await screen.findByRole('button', { name: 'Separar' })).toBeInTheDocument();
    expect(screen.queryByText('Trocando o vídeo de')).not.toBeInTheDocument();
  });
});
