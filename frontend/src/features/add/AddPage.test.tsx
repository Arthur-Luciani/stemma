import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import type { SessionCreate } from '../../api/types';
import { makeJob, makeResult, makeSession, sessionList } from '../../test/fixtures';
import { nth } from '../../test/helpers';
import { renderApp } from '../../test/render';
import { apiError, server } from '../../test/server';

const results = [
  makeResult(),
  makeResult({
    source_url: 'https://www.youtube.com/watch?v=live',
    source_title: 'Green Day – Basket Case (Live at Woodstock 1994)',
    duration_s: 225,
  }),
];

function searchReturns(items = results) {
  server.use(http.get('*/api/search', () => HttpResponse.json({ items })));
}

async function search(text: string) {
  await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar música' }), `${text}{Enter}`);
}

describe('Adicionar', () => {
  it('celular: abre pelo Adicionar da Biblioteca; buscar não empilha e o back volta', async () => {
    searchReturns();
    const { router } = renderApp('/');
    await userEvent.click(await screen.findByRole('link', { name: 'Adicionar' }));
    expect(await screen.findByRole('heading', { name: 'Adicionar' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/add');

    await search('basket case');
    await screen.findByRole('list', { name: 'Resultados da busca' });
    await userEvent.clear(screen.getByRole('searchbox', { name: 'Buscar música' }));
    await search('trooper');
    await waitFor(() => {
      expect(router.state.location.search).toBe('?q=trooper');
    });

    // Back do Android: uma vez só, direto para a Biblioteca.
    await router.navigate(-1);
    expect(router.state.location.pathname).toBe('/');
    expect(router.state.location.search).toBe('');
  });

  it('celular: o ‹ volta para a Biblioteca', async () => {
    const { router } = renderApp('/');
    await userEvent.click(await screen.findByRole('link', { name: 'Adicionar' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Voltar para a biblioteca' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/');
    });
    expect(router.state.historyAction).toBe('POP');
  });

  it('celular: aberto direto, o ‹ volta para a Biblioteca mesmo depois de buscar', async () => {
    searchReturns();
    // BrowserRouter: a primeira entrada do app tem idx 0 (o replace da busca não muda isso).
    window.history.replaceState({ idx: 0 }, '');
    const { router } = renderApp('/add');
    await search('basket case');
    await screen.findByRole('list', { name: 'Resultados da busca' });
    await userEvent.click(screen.getByRole('button', { name: 'Voltar para a biblioteca' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/');
    });
    expect(router.state.historyAction).toBe('REPLACE');
    window.history.replaceState(null, '');
  });

  it('celular: aberto direto (sem histórico), o ‹ troca o /add pela Biblioteca', async () => {
    const direct = renderApp('/add').router;
    await userEvent.click(await screen.findByRole('button', { name: 'Voltar para a biblioteca' }));
    await waitFor(() => {
      expect(direct.state.location.pathname).toBe('/');
    });
    expect(direct.state.historyAction).toBe('REPLACE');
  });

  it('celular: buscar → escolher → confirmar no sheet → Separar', async () => {
    searchReturns();
    const created: SessionCreate[] = [];
    const session = makeSession({ state: 'draft', code: 'ST-046' });
    server.use(
      http.get('*/api/artists', () =>
        HttpResponse.json([
          { name: 'Green Day', sessions: 3 },
          { name: 'Green River', sessions: 1 },
        ]),
      ),
      http.post('*/api/sessions', async ({ request }) => {
        created.push((await request.json()) as SessionCreate);
        return HttpResponse.json(session, { status: 201 });
      }),
      http.post('*/api/sessions/:id/process', () =>
        HttpResponse.json(
          makeJob({ state: 'queued', position: 1 }, { ...session, state: 'queued' }),
          {
            status: 201,
          },
        ),
      ),
      http.get('*/api/jobs', () =>
        HttpResponse.json({ items: [makeJob({ eta_s: 95 }, { title: 'Tom Sawyer' })] }),
      ),
      http.get('*/api/sessions/:id', () => HttpResponse.json({ ...session, state: 'queued' })),
    );
    const { router } = renderApp('/');
    await userEvent.click(await screen.findByRole('link', { name: 'Adicionar' }));

    await search('basket case');
    expect(router.state.location.search).toBe('?q=basket+case');
    const list = await screen.findByRole('list', { name: 'Resultados da busca' });
    expect(screen.getByText('2 resultados · toque para escolher')).toBeInTheDocument();

    await userEvent.click(nth(within(list).getAllByRole('button'), 1));
    const sheet = await screen.findByRole('dialog', { name: 'Confirme artista e título' });
    expect(within(sheet).getByText(/Live at Woodstock/)).toBeInTheDocument();
    expect(within(sheet).getByText('1 job na frente · começa em ~2 min')).toBeInTheDocument();

    // Autocomplete: escolher "Green River" troca o artista.
    const artist = within(sheet).getByRole('combobox', { name: 'Artista' });
    await userEvent.clear(artist);
    await userEvent.type(artist, 'Green');
    const option = await within(sheet).findByRole('option', { name: /Green River/ });
    expect(option).toHaveTextContent('1 sessão');
    await userEvent.click(option);
    expect(artist).toHaveValue('Green River');

    await userEvent.click(within(sheet).getByRole('button', { name: 'Separar' }));
    expect(await screen.findByText('ST-046 entrou na fila')).toBeInTheDocument();
    expect(created).toEqual([
      expect.objectContaining({
        artist: 'Green River',
        title: 'Basket Case',
        source_url: 'https://www.youtube.com/watch?v=live',
      }),
    ]);
    // Separar abre a tela da música no lugar do Adicionar (ADR 0020), sem "Acompanhar".
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/sessions/${session.id}`);
    });
    expect(screen.queryByRole('link', { name: 'Acompanhar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // O back volta direto para a Biblioteca (o pick e o /add saíram do histórico).
    await router.navigate(-1);
    expect(router.state.location.pathname).toBe('/');
  });

  it('desktop: o 1º já vem escolhido, com o chip "já usado"; fila livre começa agora', async () => {
    searchReturns();
    server.use(
      http.get('*/api/artists', () => HttpResponse.json([{ name: 'Green Day', sessions: 3 }])),
    );
    renderApp('/add?q=basket', { desktop: true });
    const list = await screen.findByRole('list', { name: 'Resultados da busca' });
    expect(await screen.findByText('Green Day · já usado em 3 sessões')).toBeInTheDocument();
    expect(screen.getByText('Fila livre · começa agora')).toBeInTheDocument();
    expect(within(list).getAllByRole('button')[0]).toHaveAttribute('aria-pressed', 'true');
  });

  it('link colado já vem escolhido', async () => {
    searchReturns([makeResult()]);
    renderApp('/add?q=https%3A%2F%2Fyoutu.be%2Fabc', { desktop: true });
    expect(
      await screen.findByRole('heading', { name: 'Confirme artista e título' }),
    ).toBeInTheDocument();
  });

  it('regressão: link colado no celular — fechar o sheet não reabre sozinho', async () => {
    searchReturns([makeResult()]);
    const { router } = renderApp('/add?q=https%3A%2F%2Fyoutu.be%2Fabc');
    expect(
      await screen.findByRole('dialog', { name: 'Confirme artista e título' }),
    ).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => {
      expect(router.state.location.search).not.toContain('pick');
    });
    // Dá tempo para um efeito reabrir, se houvesse.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('regressão: depois de Separar um link, o card não volta (sem sessão duplicada)', async () => {
    searchReturns([makeResult()]);
    let created = 0;
    const session = makeSession({ state: 'draft', code: 'ST-060' });
    server.use(
      http.post('*/api/sessions', () => {
        created += 1;
        return HttpResponse.json(session, { status: 201 });
      }),
      http.post('*/api/sessions/:id/process', () =>
        HttpResponse.json(makeJob({ state: 'queued', position: 1 }, session), { status: 201 }),
      ),
    );
    const { router } = renderApp('/add?q=https%3A%2F%2Fyoutu.be%2Fabc', { desktop: true });
    await userEvent.click(await screen.findByRole('button', { name: 'Separar' }));
    expect(await screen.findByText('ST-060 entrou na fila')).toBeInTheDocument();
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/sessions/${session.id}`);
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole('dialog', { name: 'Adicionar música' })).not.toBeInTheDocument();
    expect(created).toBe(1);
  });

  it('se o process falhar, a sessão fica como rascunho com "Continuar"', async () => {
    searchReturns();
    const session = makeSession({ state: 'draft', code: 'ST-050' });
    server.use(
      http.post('*/api/sessions', () => HttpResponse.json(session, { status: 201 })),
      http.post('*/api/sessions/:id/process', () =>
        apiError(409, 'session_not_draft', 'A sessão não é mais um rascunho.'),
      ),
    );
    renderApp('/add?q=basket', { desktop: true });
    const list = await screen.findByRole('list', { name: 'Resultados da busca' });
    await userEvent.click(nth(within(list).getAllByRole('button'), 0));
    await userEvent.click(await screen.findByRole('button', { name: 'Separar' }));
    expect(
      await screen.findByText('ST-050 ficou como rascunho. A sessão não é mais um rascunho.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Continuar' })).toHaveAttribute(
      'href',
      `/sessions/${session.id}`,
    );
    // Rascunho: fica no Adicionar (o toast leva para a sessão).
    expect(screen.getByRole('heading', { name: 'Adicionar' })).toBeInTheDocument();
  });

  it('nenhum resultado', async () => {
    searchReturns([]);
    renderApp('/add?q=basket%20cse');
    expect(await screen.findByText('Nada para “basket cse”')).toBeInTheDocument();
  });

  it('YouTube fora do ar → Tentar de novo refaz a busca', async () => {
    let calls = 0;
    server.use(
      http.get('*/api/search', () => {
        calls += 1;
        return calls === 1
          ? apiError(502, 'youtube_unavailable', 'YouTube indisponível.')
          : HttpResponse.json({ items: results });
      }),
    );
    renderApp('/add?q=basket');
    expect(await screen.findByText('YouTube indisponível')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByRole('list', { name: 'Resultados da busca' })).toBeInTheDocument();
  });

  it('link inválido mostra a mensagem do backend, sem "Tentar de novo"', async () => {
    server.use(
      http.get('*/api/search', () => apiError(422, 'video_unavailable', 'Vídeo indisponível.')),
    );
    renderApp('/add?q=https%3A%2F%2Fyoutu.be%2Fx');
    expect(await screen.findByText('Vídeo indisponível.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tentar de novo' })).not.toBeInTheDocument();
  });

  describe('PC: painel sobre a Biblioteca (#115)', () => {
    function libraryReturns() {
      server.use(
        http.get('*/api/sessions', ({ request }) => {
          const states = new URL(request.url).searchParams.getAll('state');
          const all = [
            makeSession({ code: 'ST-001', title: 'Moanin', state: 'ready' }),
            makeSession({ code: 'ST-002', title: 'Mama', state: 'failed' }),
          ];
          const items = states.length ? all.filter((x) => states.includes(x.state)) : all;
          return HttpResponse.json(sessionList(items));
        }),
      );
    }

    it('abre do + Adicionar como diálogo, com a Biblioteca (e o filtro) por trás; Esc volta', async () => {
      libraryReturns();
      searchReturns();
      const { router } = renderApp('/?f=failed', { desktop: true });
      await screen.findByText('Mama');
      await userEvent.click(screen.getByRole('link', { name: 'Adicionar' }));

      const dialog = await screen.findByRole('dialog', { name: 'Adicionar música' });
      expect(router.state.location.pathname).toBe('/add');
      // A Biblioteca de trás é a que estava aberta (só Falhou), e não recebe foco.
      const behind = screen.getByText('Mama').closest('[inert]');
      expect(behind).not.toBeNull();
      expect(screen.queryByText('Moanin')).not.toBeInTheDocument();
      expect(within(dialog).getByRole('searchbox', { name: 'Buscar música' })).toHaveFocus();

      // Buscar troca a URL do Adicionar, mas a Biblioteca de trás continua a mesma.
      searchReturns();
      await search('basket');
      await screen.findByRole('list', { name: 'Resultados da busca' });
      expect(screen.getByText('Mama')).toBeInTheDocument();
      expect(screen.queryByText('Moanin')).not.toBeInTheDocument();

      await userEvent.keyboard('{Escape}');
      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/');
      });
      expect(router.state.location.search).toBe('?f=failed');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('o ✕ fecha; aberto direto, volta para a Biblioteca', async () => {
      libraryReturns();
      const { router } = renderApp('/add', { desktop: true });
      const dialog = await screen.findByRole('dialog', { name: 'Adicionar música' });
      await userEvent.click(within(dialog).getByRole('button', { name: /Fechar/ }));
      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/');
      });
    });

    it('↑↓ trocam o escolhido fora dos campos; Enter separa e abre a música', async () => {
      libraryReturns();
      searchReturns();
      const session = makeSession({ state: 'draft', code: 'ST-070' });
      const created: SessionCreate[] = [];
      server.use(
        http.post('*/api/sessions', async ({ request }) => {
          created.push((await request.json()) as SessionCreate);
          return HttpResponse.json(session, { status: 201 });
        }),
        http.post('*/api/sessions/:id/process', () =>
          HttpResponse.json(makeJob({ state: 'queued', position: 1 }, session), { status: 201 }),
        ),
      );
      const { router } = renderApp('/add?q=basket', { desktop: true });
      const list = await screen.findByRole('list', { name: 'Resultados da busca' });
      const options = within(list).getAllByRole('button');
      await waitFor(() => {
        expect(nth(options, 0)).toHaveAttribute('aria-pressed', 'true');
      });

      // Dentro da busca, a seta é do campo.
      await userEvent.click(screen.getByRole('searchbox', { name: 'Buscar música' }));
      await userEvent.keyboard('{ArrowDown}');
      expect(nth(options, 0)).toHaveAttribute('aria-pressed', 'true');

      nth(options, 0).focus();
      await userEvent.keyboard('{ArrowDown}');
      await waitFor(() => {
        expect(nth(options, 1)).toHaveAttribute('aria-pressed', 'true');
      });
      expect(nth(options, 1)).toHaveFocus();
      expect(
        screen.getByText(/Live at Woodstock/, { selector: 'span[class*=pickedTitle]' }),
      ).toBeInTheDocument();

      await userEvent.keyboard('{Enter}');
      await waitFor(() => {
        expect(router.state.location.pathname).toBe(`/sessions/${session.id}`);
      });
      expect(created).toHaveLength(1);
      expect(created[0]?.source_url).toBe('https://www.youtube.com/watch?v=live');
    });

    it('artista novo ganha o chip tracejado', async () => {
      libraryReturns();
      searchReturns();
      server.use(http.get('*/api/artists', () => HttpResponse.json([])));
      renderApp('/add?q=basket', { desktop: true });
      expect(await screen.findByText('Artista novo na biblioteca')).toBeInTheDocument();
    });
  });
});
