import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import { queryKeys } from '../../app/queryKeys';
import { makeSession, sessionList, solidCover } from '../../test/fixtures';
import { renderApp } from '../../test/render';
import { server } from '../../test/server';
import { door } from './door';

const ready = makeSession({ title: 'Moanin’', cover: solidCover(9, 9, 9) });
const readyNoCover = makeSession({ title: 'Sem capa', cover: null });
const draft = makeSession({ title: 'Mama', state: 'draft', cover: solidCover(1, 1, 1) });
const panel = { cols: 48, rows: 48, rgb: btoa('\0'.repeat(48 * 48 * 3)) };

afterEach(() => {
  vi.restoreAllMocks();
});

function libraryWith(onPanel: (id: string) => Response | Promise<Response>) {
  const asked: string[] = [];
  server.use(
    http.get('*/api/sessions', () => HttpResponse.json(sessionList([ready, readyNoCover, draft]))),
    http.get('*/api/sessions/:id/cover.json', ({ params }) => {
      const id = String(params.id);
      asked.push(id);
      return onPanel(id);
    }),
  );
  return asked;
}

describe('pré-carregamento dos painéis da capa (#239)', () => {
  it('a Biblioteca busca o painel só das músicas prontas com capa, sem tocar em nada', async () => {
    const asked = libraryWith(() => HttpResponse.json(panel));
    const { client } = renderApp('/');
    await screen.findByText('Moanin’');
    await vi.waitFor(() => {
      expect(client.getQueryData(queryKeys.coverPanel(ready.id, ready.cover))).toMatchObject({
        cols: 48,
      });
    });
    expect(asked).toEqual([ready.id]);
  });

  it('com o painel no cache, a porta abre em 48×48 sem esperar a rede', async () => {
    libraryWith(() => HttpResponse.json(panel));
    const open = vi.spyOn(door, 'open').mockReturnValue(true);
    const { client } = renderApp('/');
    await vi.waitFor(() => {
      expect(client.getQueryData(queryKeys.coverPanel(ready.id, ready.cover))).toBeDefined();
    });
    // A partir daqui a rede não pode ser necessária: o painel vem do cache.
    server.use(http.get('*/api/sessions/:id/cover.json', () => HttpResponse.error()));
    await userEvent.click(await screen.findByText('Moanin’'));
    await vi.waitFor(() => {
      expect(open).toHaveBeenCalledTimes(1);
    });
    expect(open.mock.calls[0]?.[3]).toMatchObject({ cols: 48, rows: 48 });
  });

  it('erro no pré-carregamento é silencioso e o toque tenta de novo', async () => {
    let calls = 0;
    const asked = libraryWith(() => {
      calls += 1;
      return calls === 1
        ? HttpResponse.json({ error: 'x' }, { status: 500 })
        : HttpResponse.json(panel);
    });
    const open = vi.spyOn(door, 'open').mockReturnValue(true);
    renderApp('/');
    await vi.waitFor(() => {
      expect(asked).toHaveLength(1);
    });
    await userEvent.click(await screen.findByText('Moanin’'));
    await vi.waitFor(() => {
      expect(open).toHaveBeenCalledTimes(1);
    });
    expect(asked.length).toBeGreaterThanOrEqual(2);
    expect(open.mock.calls[0]?.[3]).toMatchObject({ cols: 48, rows: 48 });
  });
});
