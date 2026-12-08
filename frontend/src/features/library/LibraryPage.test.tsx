import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import type { SessionPatch } from '../../api/types';
import type { AudioEngine } from '../../audio/AudioEngine';
import { player } from '../../audio/player';
import {
  makeCloudStatus,
  makeJob,
  makeResult,
  makeSession,
  sessionList,
  solidCover,
} from '../../test/fixtures';
import { withText } from '../../test/helpers';
import { renderApp } from '../../test/render';
import { apiError, server } from '../../test/server';

const ready = makeSession({ code: 'ST-042', title: 'Do It', artist: 'Nelly Furtado' });
const separating = makeSession({
  code: 'ST-043',
  title: 'Basket Case',
  state: 'separating',
  progress: 62,
});
const queued = makeSession({
  code: 'ST-044',
  title: 'Tom Sawyer',
  artist: 'Rush',
  state: 'queued',
});
const draft = makeSession({ code: 'ST-040', title: 'The Trooper', state: 'draft' });
const failed = makeSession({ code: 'ST-036', title: 'Everlong', state: 'failed' });
const all = [separating, queued, ready, draft, failed];

function libraryReturns(spy?: (url: URL) => void) {
  server.use(
    http.get('*/api/sessions', ({ request }) => {
      const url = new URL(request.url);
      spy?.(url);
      const states = url.searchParams.getAll('state');
      const items = states.length ? all.filter((s) => states.includes(s.state)) : all;
      return HttpResponse.json({ ...sessionList(items), counts: sessionList(all).counts });
    }),
    http.get('*/api/setlists', () => HttpResponse.json({ items: [], library_total: all.length })),
    http.get('*/api/jobs', () =>
      HttpResponse.json({
        items: [
          makeJob({ state: 'queued', position: 1, stage: null }, { ...queued }),
          makeJob({}, { ...separating }),
        ],
      }),
    ),
  );
}

describe('Biblioteca', () => {
  it('celular: cada linha tem a capa em LED, em cor pronta e acendendo separando', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const cover = solidCover(200, 30, 40);
    server.use(
      http.get('*/api/sessions', () =>
        HttpResponse.json(
          sessionList([
            { ...separating, cover },
            { ...ready, cover },
            { ...draft, cover: null },
          ]),
        ),
      ),
    );
    renderApp('/');
    const item = async (title: string) =>
      (await screen.findByText(title)).closest('li') as HTMLElement;

    const sep = (await item('Basket Case')).querySelector('[data-mode]');
    expect(sep).toHaveAttribute('data-mode', 'gray');
    expect(sep).toHaveAttribute('data-lit', String(Math.round(0.62 * 256)));
    expect((await item('Do It')).querySelector('[data-mode]')).toHaveAttribute(
      'data-mode',
      'color',
    );
    // Sem capa: o ícone do app, sem canvas.
    const noCover = await item('The Trooper');
    expect(noCover.querySelector('canvas')).toBeNull();
    expect(noCover.querySelectorAll('rect')).toHaveLength(4);
    vi.restoreAllMocks();
  });

  it('desktop: tabela com chip, posição na fila e ação principal contextual', async () => {
    libraryReturns();
    renderApp('/', { desktop: true });
    const table = await screen.findByRole('table');
    expect(screen.getByText('5 sessões')).toBeInTheDocument();
    const rows = within(table).getAllByRole('row').slice(1);
    const row = (code: string) => withText(rows, code);

    expect(within(row('ST-043')).getByText('Separando 62%')).toBeInTheDocument();
    expect(within(row('ST-044')).getByText('Na fila · 1º')).toBeInTheDocument();
    expect(within(row('ST-042')).getByRole('link', { name: 'Abrir mixer' })).toHaveAttribute(
      'href',
      `/sessions/${ready.id}`,
    );
    expect(within(row('ST-043')).getByRole('link', { name: 'Acompanhar' })).toHaveAttribute(
      'href',
      `/sessions/${separating.id}`,
    );
    expect(within(row('ST-040')).getByRole('link', { name: 'Continuar' })).toBeInTheDocument();
    expect(
      within(row('ST-036')).getByRole('button', { name: 'Tentar de novo' }),
    ).toBeInTheDocument();
  });

  it('filtro "Em andamento" mostra a contagem e manda os 3 estados; a URL guarda o filtro', async () => {
    const seen: string[][] = [];
    libraryReturns((url) => seen.push(url.searchParams.getAll('state')));
    const { router } = renderApp('/', { desktop: true });
    const active = await screen.findByRole('radio', { name: 'Em andamento · 2' });
    await userEvent.click(active);
    await waitFor(() => {
      expect(seen.at(-1)).toEqual(['queued', 'downloading', 'separating']);
    });
    expect(router.state.location.search).toBe('?f=active');
    await waitFor(() => {
      expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(3);
    });
  });

  it('busca com debounce vai para a URL; "/" foca a busca no desktop', async () => {
    const seen: (string | null)[] = [];
    libraryReturns((url) => seen.push(url.searchParams.get('q')));
    const { router } = renderApp('/', { desktop: true });
    await screen.findByRole('table');
    await userEvent.keyboard('/');
    const input = screen.getByRole('searchbox', { name: 'Buscar na biblioteca' });
    expect(input).toHaveFocus();
    await userEvent.type(input, 'queen');
    await waitFor(
      () => {
        expect(router.state.location.search).toBe('?q=queen');
        // O GET com a busca sai depois da troca de URL: espera por ele também.
        expect(seen.at(-1)).toBe('queen');
      },
      { timeout: 3000 },
    );
  });

  it('regressão: pausar depois de um espaço não come o espaço do campo', async () => {
    libraryReturns();
    const { router } = renderApp('/', { desktop: true });
    await screen.findByRole('table');
    const input = screen.getByRole('searchbox', { name: 'Buscar na biblioteca' });
    await userEvent.type(input, 'the ');
    await waitFor(
      () => {
        expect(router.state.location.search).toBe('?q=the');
      },
      { timeout: 3000 },
    );
    expect(input).toHaveValue('the ');
    await userEvent.type(input, 'b');
    expect(input).toHaveValue('the b');
  });

  it('regressão: Reprocessar pelo sheet do celular fecha o sheet', async () => {
    libraryReturns();
    server.use(
      http.post('*/api/sessions/:id/reprocess', () =>
        HttpResponse.json(makeJob({ state: 'queued', position: 1 }, ready), { status: 201 }),
      ),
    );
    const { router } = renderApp('/');
    await userEvent.click(await screen.findByRole('button', { name: 'Mais ações: Do It' }));
    const sheet = screen.getByRole('dialog', { name: 'Do It' });
    await userEvent.click(within(sheet).getByRole('button', { name: 'Reprocessar' }));
    expect(await screen.findByText('ST-042 voltou para a fila')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(router.state.location.search).toBe('');
  });

  it('ordenação pelo menu', async () => {
    const seen: (string | null)[] = [];
    libraryReturns((url) => seen.push(url.searchParams.get('sort')));
    renderApp('/', { desktop: true });
    await screen.findByRole('table');
    await userEvent.click(screen.getByRole('button', { name: 'Ordenar' }));
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Artista' }));
    await waitFor(() => {
      expect(seen.at(-1)).toBe('artist');
    });
  });

  it('editar artista e título pelo menu ⋯', async () => {
    libraryReturns();
    let patch: SessionPatch | undefined;
    server.use(
      http.patch('*/api/sessions/:id', async ({ request }) => {
        patch = (await request.json()) as SessionPatch;
        return HttpResponse.json({ ...ready, ...patch });
      }),
    );
    renderApp('/', { desktop: true });
    const table = await screen.findByRole('table');
    const row = withText(within(table).getAllByRole('row'), 'ST-042');
    await userEvent.click(within(row).getByRole('button', { name: 'Mais ações' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Editar artista e título' }));
    const dialog = screen.getByRole('dialog', { name: 'Editar artista e título' });
    const title = within(dialog).getByLabelText('Título');
    await userEvent.clear(title);
    await userEvent.type(title, 'Do It (Remix)');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('Artista e título atualizados')).toBeInTheDocument();
    expect(patch).toEqual({ artist: 'Nelly Furtado', title: 'Do It (Remix)' });
  });

  it('celular: ⋯ abre o sheet de ações; excluir em processamento mostra o 409', async () => {
    libraryReturns();
    server.use(
      http.delete('*/api/sessions/:id', () =>
        apiError(409, 'session_busy', 'Cancele o processamento antes de excluir.'),
      ),
    );
    const { router } = renderApp('/');
    await userEvent.click(await screen.findByRole('button', { name: 'Mais ações: Basket Case' }));
    const sheet = screen.getByRole('dialog', { name: 'Basket Case' });
    // Em processamento não dá para reprocessar.
    expect(within(sheet).queryByRole('button', { name: 'Reprocessar' })).not.toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole('button', { name: 'Excluir…' }));
    const dialog = screen.getByRole('dialog', { name: 'Excluir “Basket Case”?' });
    expect(dialog).toHaveTextContent('ST-043');
    expect(router.state.location.search).toBe(`?act=delete%3A${separating.id}`);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Excluir' }));
    expect(
      await screen.findByText('Cancele o processamento antes de excluir.'),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('excluir com sucesso some com a sessão', async () => {
    let deleted = false;
    server.use(
      http.get('*/api/sessions', () => HttpResponse.json(sessionList(deleted ? [] : [ready]))),
      http.delete('*/api/sessions/:id', () => {
        deleted = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderApp('/');
    await userEvent.click(await screen.findByRole('button', { name: 'Mais ações: Do It' }));
    await userEvent.click(screen.getByRole('button', { name: 'Excluir…' }));
    await userEvent.click(screen.getByRole('button', { name: 'Excluir' }));
    expect(await screen.findByText('ST-042 excluída')).toBeInTheDocument();
    expect(await screen.findByText('Nenhuma sessão ainda')).toBeInTheDocument();
  });

  it('busca sem resultado oferece buscar no YouTube (ponte para o Adicionar)', async () => {
    server.use(
      http.get('*/api/sessions', ({ request }) => {
        const q = new URL(request.url).searchParams.get('q');
        return HttpResponse.json({
          ...sessionList(q ? [] : all),
          counts: sessionList(q ? [] : all).counts,
        });
      }),
    );
    renderApp('/?q=owner%20of');
    expect(await screen.findByText('Nenhuma sessão aqui')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Buscar “owner of” no YouTube' })).toHaveAttribute(
      'href',
      '/add?q=owner+of',
    );
  });

  it('colar um link na busca leva para o Adicionar com o vídeo escolhido', async () => {
    libraryReturns();
    server.use(http.get('*/api/search', () => HttpResponse.json({ items: [makeResult()] })));
    const { router } = renderApp('/');
    const input = await screen.findByRole('searchbox', { name: 'Buscar na biblioteca' });
    await userEvent.click(input);
    await userEvent.paste('https://youtu.be/abc');
    expect(
      await screen.findByRole('dialog', { name: 'Confirme artista e título' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/add');
    expect(router.state.location.search).toContain('q=https%3A%2F%2Fyoutu.be%2Fabc');
  });

  it('digitar uma URL letra a letra não sai da Biblioteca no meio', async () => {
    libraryReturns();
    const { router } = renderApp('/');
    const input = await screen.findByRole('searchbox', { name: 'Buscar na biblioteca' });
    await userEvent.type(input, 'https://you');
    expect(router.state.location.pathname).toBe('/');
    expect(input).toHaveValue('https://you');
  });

  it('vazia convida a adicionar', async () => {
    renderApp('/');
    expect(await screen.findByText('Nenhuma sessão ainda')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Adicionar música' })).toHaveAttribute('href', '/add');
  });

  it('erro ao carregar → Tentar de novo', async () => {
    let calls = 0;
    server.use(
      http.get('*/api/sessions', () => {
        calls += 1;
        return calls === 1
          ? apiError(500, 'internal_error', 'Erro interno.')
          : HttpResponse.json(sessionList([ready]));
      }),
    );
    renderApp('/');
    expect(await screen.findByText('Erro interno.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('Do It')).toBeInTheDocument();
  });

  describe('filtros compactos e páginas (#78)', () => {
    const many = Array.from({ length: 16 }, (_, i) =>
      makeSession({ code: `ST-${String(300 + i)}`, title: `Canção ${String(i + 1)}` }),
    );

    function pagedReturns(seen: URL[] = []) {
      server.use(
        http.get('*/api/sessions', ({ request }) => {
          const url = new URL(request.url);
          seen.push(url);
          const offset = Number(url.searchParams.get('offset'));
          const limit = Number(url.searchParams.get('limit'));
          return HttpResponse.json({
            ...sessionList(many),
            items: many.slice(offset, offset + limit),
          });
        }),
      );
    }

    it('celular: 10 de cada vez, sem paginação; "Mostrar mais" traz os próximos', async () => {
      const seen: URL[] = [];
      pagedReturns(seen);
      const { router } = renderApp('/');
      expect(await screen.findByText('Canção 10')).toBeInTheDocument();
      expect(screen.queryByText('Canção 11')).not.toBeInTheDocument();
      expect(seen.at(-1)?.searchParams.get('limit')).toBe('10');
      expect(screen.queryByRole('navigation', { name: 'Páginas' })).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Mostrar mais' }));
      expect(await screen.findByText('Canção 16')).toBeInTheDocument();
      expect(screen.getByText('Canção 1')).toBeInTheDocument();
      expect(seen.at(-1)?.searchParams.get('offset')).toBe('10');
      // Acabou a lista: sem botão.
      await waitFor(() => {
        expect(screen.queryByRole('button', { name: 'Mostrar mais' })).not.toBeInTheDocument();
      });
      expect(router.state.location.search).toBe('');
    });

    it('celular: uma linha de filtros; Estado abre a gaveta com as contagens e o back fecha', async () => {
      const seen: string[][] = [];
      libraryReturns((url) => seen.push(url.searchParams.getAll('state')));
      const { router } = renderApp('/?q=a');
      await screen.findByText('Do It');
      const bar = screen.getByRole('group', { name: 'Filtros' });
      expect(
        within(bar)
          .getAllByRole('button')
          .map((b) => b.textContent),
      ).toEqual([
        expect.stringContaining('Repertório'),
        expect.stringContaining('Artista'),
        expect.stringContaining('Estado'),
        expect.stringContaining('Mais recentes'),
      ]);

      await userEvent.click(within(bar).getByRole('button', { name: /Estado/ }));
      let sheet = screen.getByRole('dialog', { name: 'Estado' });
      expect(router.state.location.search).toBe('?q=a&filtro=estado');
      expect(within(sheet).getByRole('button', { name: 'Todas · 5' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      // O back do Android fecha a gaveta sem mexer no filtro.
      await act(() => router.navigate(-1));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      await userEvent.click(within(bar).getByRole('button', { name: /Estado/ }));
      sheet = screen.getByRole('dialog', { name: 'Estado' });
      await userEvent.click(within(sheet).getByRole('button', { name: 'Em andamento · 2' }));
      await waitFor(() => {
        expect(router.state.location.search).toBe('?q=a&f=active');
      });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      await waitFor(() => {
        expect(seen.at(-1)).toEqual(['queued', 'downloading', 'separating']);
      });
      expect(within(bar).getByRole('button', { name: /Em andamento/ })).toBeInTheDocument();
    });

    it('celular: Artista busca no servidor e filtra; a ordenação também tem gaveta', async () => {
      const seen: URL[] = [];
      const artistQueries: (string | null)[] = [];
      libraryReturns((url) => seen.push(url));
      server.use(
        http.get('*/api/artists', ({ request }) => {
          const q = new URL(request.url).searchParams.get('q');
          artistQueries.push(q);
          const all = [
            { name: 'Rush', sessions: 3 },
            { name: 'Nelly Furtado', sessions: 1 },
          ];
          return HttpResponse.json(all.filter((a) => !q || a.name.toLowerCase().includes(q)));
        }),
      );
      const { router } = renderApp('/');
      await screen.findByText('Do It');
      const bar = screen.getByRole('group', { name: 'Filtros' });

      await userEvent.click(within(bar).getByRole('button', { name: /Artista/ }));
      const sheet = screen.getByRole('dialog', { name: 'Artista' });
      expect(await within(sheet).findByRole('button', { name: 'Rush · 3' })).toBeInTheDocument();
      await userEvent.type(within(sheet).getByRole('searchbox', { name: 'Buscar artista' }), 'nel');
      await waitFor(() => {
        expect(within(sheet).queryByRole('button', { name: 'Rush · 3' })).not.toBeInTheDocument();
      });
      expect(artistQueries.at(-1)).toBe('nel');
      await userEvent.click(within(sheet).getByRole('button', { name: 'Nelly Furtado · 1' }));
      await waitFor(() => {
        expect(router.state.location.search).toBe('?artist=Nelly+Furtado');
      });
      await waitFor(() => {
        expect(seen.at(-1)?.searchParams.get('artist')).toBe('Nelly Furtado');
      });
      expect(within(bar).getByRole('button', { name: /Nelly Furtado/ })).toBeInTheDocument();

      await userEvent.click(within(bar).getByRole('button', { name: /Mais recentes/ }));
      const sorts = screen.getByRole('dialog', { name: 'Ordenar por' });
      await userEvent.click(within(sorts).getByRole('button', { name: 'Título' }));
      await waitFor(() => {
        expect(router.state.location.search).toBe('?artist=Nelly+Furtado&sort=title');
      });
    });

    it('PC: Artista ▾ abre o popover e filtra; clicar no artista da linha filtra por ele', async () => {
      const seen: URL[] = [];
      libraryReturns((url) => seen.push(url));
      server.use(
        http.get('*/api/artists', () => HttpResponse.json([{ name: 'Rush', sessions: 1 }])),
      );
      const { router } = renderApp('/', { desktop: true });
      const table = await screen.findByRole('table');

      await userEvent.click(screen.getByRole('button', { name: 'Artista' }));
      const popover = screen.getByRole('dialog', { name: 'Artista' });
      expect(within(popover).getByRole('searchbox', { name: 'Buscar artista' })).toHaveFocus();
      await userEvent.click(await within(popover).findByRole('button', { name: 'Rush · 1' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(router.state.location.search).toBe('?artist=Rush');
      expect(screen.getByRole('button', { name: 'Rush' })).toHaveAttribute('aria-haspopup');

      await act(() => router.navigate('/'));
      const row = withText(within(table).getAllByRole('row').slice(1), 'ST-042');
      await userEvent.click(within(row).getByRole('button', { name: 'Filtrar por Nelly Furtado' }));
      expect(router.state.location.search).toBe('?artist=Nelly+Furtado');
      await waitFor(() => {
        expect(seen.at(-1)?.searchParams.get('artist')).toBe('Nelly Furtado');
      });
    });
  });

  describe('PC (#114)', () => {
    const many = Array.from({ length: 19 }, (_, i) =>
      makeSession({ code: `ST-${String(200 + i)}`, title: `Faixa ${String(i + 1)}` }),
    );

    function pagedReturns(seen: URL[] = []) {
      server.use(
        http.get('*/api/sessions', ({ request }) => {
          const url = new URL(request.url);
          seen.push(url);
          const offset = Number(url.searchParams.get('offset'));
          const limit = Number(url.searchParams.get('limit'));
          const list = sessionList(many, { failed: 0 });
          return HttpResponse.json({ ...list, items: many.slice(offset, offset + limit) });
        }),
      );
    }

    it('8 por página com paginação numerada; a página vai para a URL e volta a 1 ao filtrar', async () => {
      const seen: URL[] = [];
      pagedReturns(seen);
      const { router } = renderApp('/', { desktop: true });

      const table = await screen.findByRole('table');
      expect(within(table).getAllByRole('row')).toHaveLength(9);
      expect(seen.at(-1)?.searchParams.get('limit')).toBe('8');
      const pages = screen.getByRole('navigation', { name: 'Páginas' });
      expect(within(pages).getByText('1–8 de 19')).toBeInTheDocument();
      expect(within(pages).getByRole('button', { name: 'Página anterior' })).toBeDisabled();
      expect(within(pages).getByRole('button', { name: 'Página 1' })).toHaveAttribute(
        'aria-current',
        'page',
      );

      await userEvent.click(within(pages).getByRole('button', { name: 'Página 3' }));
      expect(await screen.findByText('Faixa 17')).toBeInTheDocument();
      expect(router.state.location.search).toBe('?p=3');
      expect(seen.at(-1)?.searchParams.get('offset')).toBe('16');
      expect(within(pages).getByText('17–19 de 19')).toBeInTheDocument();
      expect(within(pages).getByRole('button', { name: 'Próxima página' })).toBeDisabled();

      await userEvent.click(within(pages).getByRole('button', { name: 'Página anterior' }));
      expect(await screen.findByText('Faixa 9')).toBeInTheDocument();
      expect(router.state.location.search).toBe('?p=2');
      // Trocar de página empilha: o back volta para a anterior.
      await act(() => router.navigate(-1));
      expect(router.state.location.search).toBe('?p=3');

      await userEvent.click(screen.getByRole('radio', { name: 'Prontas · 19' }));
      await waitFor(() => {
        expect(router.state.location.search).toBe('?f=ready');
      });
      expect(seen.at(-1)?.searchParams.get('offset')).toBe('0');
    });

    it('página além do fim cai para a última', async () => {
      pagedReturns();
      const { router } = renderApp('/?p=9', { desktop: true });
      await waitFor(() => {
        expect(router.state.location.search).toBe('?p=3');
      });
      expect(await screen.findByText('Faixa 17')).toBeInTheDocument();
    });

    it('todas as pílulas de estado com a contagem, e a barra lateral com Todas as músicas', async () => {
      libraryReturns();
      renderApp('/', { desktop: true });
      await screen.findByRole('table');
      for (const name of [
        'Todas · 5',
        'Prontas · 1',
        'Em andamento · 2',
        'Rascunhos · 1',
        'Falhou · 1',
      ]) {
        expect(screen.getByRole('radio', { name })).toBeInTheDocument();
      }
      const side = screen.getByRole('navigation', { name: 'Biblioteca' });
      expect(within(side).getByRole('link', { name: /Todas as músicas/ })).toHaveTextContent('5');
    });

    it('a música da barrinha aparece como "Tocando"', async () => {
      // O suficiente para a barrinha também: ela lê a posição num quadro de animação, que pode
      // rodar depois do teste (antes faltava `getPosition`, e o CI acusava um erro solto).
      const engine = {
        state: 'playing',
        duration: 60,
        on: () => () => undefined,
        getPosition: () => 0,
        play: () => undefined,
        pause: () => undefined,
        toggle: () => undefined,
      };
      const snapshot = {
        ...player.getSnapshot(),
        sessionId: ready.id,
        engine: engine as unknown as AudioEngine,
      };
      vi.spyOn(player, 'getSnapshot').mockReturnValue(snapshot);
      libraryReturns();
      renderApp('/', { desktop: true });
      const table = await screen.findByRole('table');
      const row = withText(within(table).getAllByRole('row').slice(1), 'ST-042');
      expect(within(row).getByText('Tocando')).toBeInTheDocument();
      expect(within(table).queryAllByText('Tocando')).toHaveLength(1);
      vi.restoreAllMocks();
    });

    it('celular continua sem barra lateral', async () => {
      libraryReturns();
      renderApp('/');
      expect(await screen.findByText('Do It')).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /Todas as músicas/ })).not.toBeInTheDocument();
    });
  });
});

describe('Biblioteca: onde a música está (#174)', () => {
  const local = makeSession({ code: 'ST-050', title: 'Song 2', artist: 'Blur', storage: 'local' });
  const sending = makeSession({
    code: 'ST-051',
    title: 'Creep',
    artist: 'Radiohead',
    storage: 'uploading',
  });
  const onlyPc = makeSession({ code: 'ST-052', title: 'Zombie', storage: 'local_only' });

  function serve(cloud: Parameters<typeof makeCloudStatus>[0]) {
    server.use(
      http.get('*/api/sessions', () => HttpResponse.json(sessionList([local, sending, onlyPc]))),
      http.get('*/api/cloud', () => HttpResponse.json(makeCloudStatus(cloud))),
    );
  }

  it('celular: só o ícone na linha, com o texto completo para leitores de tela', async () => {
    serve({ state: 'connected' });
    renderApp('/');
    const row = async (title: string) =>
      (await screen.findByText(title)).closest('li') as HTMLElement;

    await waitFor(async () => {
      expect((await row('Song 2')).querySelector('[data-storage="local"]')).not.toBeNull();
    });
    expect(
      within(await row('Song 2')).getByText('No PC e com cópia conferida no Google Drive'),
    ).toBeInTheDocument();
    expect(
      within(await row('Creep')).getByText('Enviando para o Google Drive'),
    ).toBeInTheDocument();
    expect(
      within(await row('Zombie')).getByText('Ainda sem cópia no Google Drive'),
    ).toBeInTheDocument();
  });

  it('PC: ícone e texto curto abaixo do estado', async () => {
    serve({ state: 'paused' });
    renderApp('/', { desktop: true });
    const row = (await screen.findByText('Creep')).closest('tr') as HTMLElement;
    await waitFor(() => {
      expect(within(row).getByText('Enviando')).toBeVisible();
    });
    const other = (await screen.findByText('Song 2')).closest('tr') as HTMLElement;
    expect(within(other).getByText('Na nuvem')).toBeVisible();
  });

  it('sem conta na nuvem, nenhuma marca', async () => {
    serve({ state: 'disconnected' });
    renderApp('/');
    await screen.findByText('Song 2');
    await waitFor(() => {
      expect(document.querySelector('[data-storage]')).toBeNull();
    });
    expect(screen.queryByText('Ainda sem cópia no Google Drive')).toBeNull();
  });
});
