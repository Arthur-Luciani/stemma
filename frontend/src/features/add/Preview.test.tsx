import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';

import { stubAudioGlobals, type FakeMedia } from '../../test/audio';
import { makeResult, sessionList } from '../../test/fixtures';
import { nth } from '../../test/helpers';
import { renderApp } from '../../test/render';
import { server } from '../../test/server';

const results = [
  makeResult({ kind: 'album', source_title: 'Basket Case', source_channel: 'Green Day - Topic' }),
  makeResult({
    source_url: 'https://www.youtube.com/watch?v=live',
    source_title: 'Green Day – Basket Case (Live at Woodstock 1994)',
    kind: 'live',
  }),
  makeResult({
    source_url: 'https://www.youtube.com/watch?v=cover',
    source_title: 'Basket Case - drum cover',
    kind: 'cover',
  }),
];

/** Prévia que só responde quando o teste manda (`release`). */
function previewApi() {
  const created: string[] = [];
  const deleted: string[] = [];
  let release: () => void = () => undefined;
  const gate = () =>
    new Promise<void>((resolve) => {
      release = resolve;
    });
  server.use(
    http.get('*/api/search', () => HttpResponse.json({ items: results })),
    http.get('*/api/sessions', () => HttpResponse.json(sessionList([]))),
    http.post('*/api/previews', async ({ request }) => {
      const body = (await request.json()) as { source_url: string };
      created.push(body.source_url);
      await gate();
      return HttpResponse.json({ id: `p${String(created.length)}` }, { status: 201 });
    }),
    http.delete('*/api/previews/:id', ({ params }) => {
      deleted.push(String(params.id));
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return {
    created,
    deleted,
    release: () => {
      release();
    },
  };
}

describe('Prévia de 30 s e etiqueta no Adicionar', () => {
  let media: FakeMedia[];

  beforeEach(() => {
    media = stubAudioGlobals().media;
  });

  it('a etiqueta do tipo de vídeo aparece em todos os resultados', async () => {
    previewApi();
    renderApp('/add?q=basket');
    const list = await screen.findByRole('list', { name: 'Resultados da busca' });

    expect(within(list).getByText('Áudio do álbum · provável estúdio')).toBeInTheDocument();
    expect(within(list).getByText('Ao vivo')).toBeInTheDocument();
    expect(within(list).getByText('Cover')).toBeInTheDocument();
  });

  it('celular: ▶ baixa (LEDs e aviso), toca sem escolher e tocar de novo para', async () => {
    const api = previewApi();
    const { router } = renderApp('/add?q=basket');
    await screen.findByRole('list', { name: 'Resultados da busca' });

    await userEvent.click(
      screen.getByRole('button', { name: 'Ouvir 30 segundos de Basket Case - drum cover' }),
    );
    const cancel = screen.getByRole('button', {
      name: 'Cancelar a prévia de Basket Case - drum cover',
    });
    expect(cancel).toHaveAttribute('data-preview', 'loading');
    expect(screen.getByRole('status')).toHaveTextContent('Baixando os primeiros 30 s…');
    // Ouvir não escolhe: o sheet não abre.
    expect(router.state.location.search).toBe('?q=basket');
    await waitFor(() => {
      expect(api.created).toEqual(['https://www.youtube.com/watch?v=cover']);
    });

    api.release();
    const stop = await screen.findByRole('button', {
      name: 'Parar a prévia de Basket Case - drum cover',
    });
    const audio = nth(media, 0);
    expect(audio.src).toBe('/api/previews/p1/audio');
    expect(audio.playCalls).toBe(1);
    act(() => {
      audio.currentTime = 12.3;
      audio.fire('timeupdate');
    });
    expect(screen.getByRole('status')).toHaveTextContent('Prévia · 0:12 / 0:30');

    await userEvent.click(stop);
    expect(
      screen.getByRole('button', { name: 'Ouvir 30 segundos de Basket Case - drum cover' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(audio.paused).toBe(true);
  });

  it('busca nova para a prévia', async () => {
    const api = previewApi();
    const { router } = renderApp('/add?q=basket');
    await screen.findByRole('list', { name: 'Resultados da busca' });
    await userEvent.click(screen.getByRole('button', { name: 'Ouvir 30 segundos de Basket Case' }));
    api.release();
    await screen.findByRole('button', { name: 'Parar a prévia de Basket Case' });

    await act(() => router.navigate('/add?q=trooper', { replace: true }));

    await waitFor(() => {
      expect(nth(media, 0).paused).toBe(true);
    });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('tocar de novo enquanto baixa cancela', async () => {
    const api = previewApi();
    renderApp('/add?q=basket');
    await screen.findByRole('list', { name: 'Resultados da busca' });

    await userEvent.click(screen.getByRole('button', { name: 'Ouvir 30 segundos de Basket Case' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar a prévia de Basket Case' }));

    expect(
      screen.getByRole('button', { name: 'Ouvir 30 segundos de Basket Case' }),
    ).toHaveAttribute('data-preview', 'idle');
    api.release();
    await delay(10);
    expect(media.every((el) => el.playCalls === 0)).toBe(true);
  });

  it('sair do Adicionar apaga as prévias baixadas', async () => {
    const api = previewApi();
    const { router } = renderApp('/add?q=basket');
    await screen.findByRole('list', { name: 'Resultados da busca' });
    await userEvent.click(screen.getByRole('button', { name: 'Ouvir 30 segundos de Basket Case' }));
    api.release();
    await screen.findByRole('button', { name: 'Parar a prévia de Basket Case' });

    await act(() => router.navigate('/'));

    await waitFor(() => {
      expect(api.deleted).toEqual(['p1']);
    });
    expect(nth(media, 0).paused).toBe(true);
  });

  it('PC: Espaço ouve o escolhido e o tempo aparece na thumb grande', async () => {
    const api = previewApi();
    renderApp('/add?q=basket', { desktop: true });
    const list = await screen.findByRole('list', { name: 'Resultados da busca' });
    await waitFor(() => {
      expect(within(list).getAllByRole('button', { pressed: true })).toHaveLength(1);
    });

    // Com o foco no escolhido (como depois das setas), Espaço é da prévia.
    const dialog = screen.getByRole('dialog', { name: 'Adicionar música' });
    nth(within(list).getAllByRole('button', { pressed: true }), 0).focus();
    await userEvent.keyboard(' ');

    await waitFor(() => {
      expect(api.created).toEqual(['https://www.youtube.com/watch?v=abc']);
    });
    expect(within(dialog).getAllByText('Baixando os primeiros 30 s…')).toHaveLength(1);
    api.release();
    await waitFor(() => {
      expect(within(dialog).getByText('0:00 / 0:30')).toBeInTheDocument();
    });
  });
});
