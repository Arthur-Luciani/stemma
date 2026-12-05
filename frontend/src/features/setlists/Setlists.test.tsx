import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import type { Session, SetlistSave } from '../../api/types';
import { makeSession, sessionList } from '../../test/fixtures';
import { renderApp } from '../../test/render';
import { apiError, server } from '../../test/server';

const songs = [
  makeSession({ title: 'Tom Sawyer', artist: 'Rush', duration_s: 276 }),
  makeSession({ title: 'Everlong', artist: 'Foo Fighters', duration_s: 250 }),
  makeSession({ title: 'Do It', artist: 'Nelly Furtado', duration_s: 200 }),
];
const [sawyer, everlong, doIt] = songs as [Session, Session, Session];

interface FakeSetlist {
  id: string;
  name: string;
  ids: string[];
}

/** Um backend de repertórios em memória: o bastante para a Biblioteca e o editor. */
function fakeBackend(initial: FakeSetlist[] = []) {
  const setlists = initial.map((s) => ({ ...s, ids: [...s.ids] }));
  const calls: { method: string; path: string; body?: unknown }[] = [];
  const out = (s: FakeSetlist, sessionId?: string | null) => ({
    id: s.id,
    name: s.name,
    count: s.ids.length,
    contains: sessionId ? s.ids.includes(sessionId) : null,
  });
  const find = (id: unknown) => setlists.find((s) => s.id === id);
  server.use(
    http.get('*/api/sessions', ({ request }) => {
      const url = new URL(request.url);
      const rep = url.searchParams.get('setlist');
      if (!rep) return HttpResponse.json(sessionList(songs));
      const setlist = find(rep);
      if (!setlist) return apiError(404, 'setlist_not_found', 'Repertório não encontrado.');
      const items = setlist.ids.map((id) => songs.find((s) => s.id === id) as Session);
      return HttpResponse.json({
        ...sessionList(items),
        show_order: Object.fromEntries(setlist.ids.map((id, i) => [id, i + 1])),
      });
    }),
    http.get('*/api/setlists', ({ request }) => {
      const sessionId = new URL(request.url).searchParams.get('session_id');
      return HttpResponse.json({
        items: setlists.map((s) => out(s, sessionId)),
        library_total: songs.length,
      });
    }),
    http.get('*/api/setlists/:id', ({ params }) => {
      const setlist = find(params.id);
      if (!setlist) return apiError(404, 'setlist_not_found', 'Repertório não encontrado.');
      return HttpResponse.json({
        id: setlist.id,
        name: setlist.name,
        sessions: setlist.ids.map((id) => songs.find((s) => s.id === id)),
      });
    }),
    http.post('*/api/setlists', async ({ request }) => {
      const body = (await request.json()) as SetlistSave;
      calls.push({ method: 'POST', path: '/setlists', body });
      const created = { id: `rep-${String(setlists.length + 1)}`, name: body.name, ids: [] };
      created.ids = [...body.session_ids] as never;
      setlists.push(created);
      return HttpResponse.json(out(created), { status: 201 });
    }),
    http.put('*/api/setlists/:id', async ({ params, request }) => {
      const body = (await request.json()) as SetlistSave;
      calls.push({ method: 'PUT', path: `/setlists/${String(params.id)}`, body });
      const setlist = find(params.id) as FakeSetlist;
      setlist.name = body.name;
      setlist.ids = [...body.session_ids];
      return HttpResponse.json(out(setlist));
    }),
    http.delete('*/api/setlists/:id', ({ params }) => {
      calls.push({ method: 'DELETE', path: `/setlists/${String(params.id)}` });
      setlists.splice(setlists.indexOf(find(params.id) as FakeSetlist), 1);
      return new HttpResponse(null, { status: 204 });
    }),
    http.put('*/api/setlists/:id/sessions/:sessionId', ({ params }) => {
      calls.push({ method: 'PUT', path: `/setlists/${String(params.id)}/sessions` });
      const setlist = find(params.id) as FakeSetlist;
      if (!setlist.ids.includes(String(params.sessionId)))
        setlist.ids.push(String(params.sessionId));
      return HttpResponse.json(out(setlist, String(params.sessionId)));
    }),
    http.delete('*/api/setlists/:id/sessions/:sessionId', ({ params }) => {
      calls.push({ method: 'DELETE', path: `/setlists/${String(params.id)}/sessions` });
      const setlist = find(params.id) as FakeSetlist;
      setlist.ids = setlist.ids.filter((id) => id !== params.sessionId);
      return HttpResponse.json(out(setlist, String(params.sessionId)));
    }),
  );
  return { setlists, calls };
}

const saturday = (): FakeSetlist => ({
  id: 'rep-sab',
  name: 'Show de sábado',
  ids: [everlong.id, sawyer.id],
});

describe('Repertórios (#77)', () => {
  it('PC: a barra lateral lista os repertórios; escolher um mostra a ordem do show', async () => {
    fakeBackend([saturday()]);
    const { router } = renderApp('/', { desktop: true });
    const side = await screen.findByRole('navigation', { name: 'Biblioteca' });
    await waitFor(() => {
      expect(within(side).getByRole('link', { name: /Todas as músicas/ })).toHaveTextContent('3');
    });

    await userEvent.click(await within(side).findByRole('link', { name: /Show de sábado/ }));
    expect(router.state.location.search).toBe('?rep=rep-sab');
    expect(await screen.findByRole('heading', { name: 'Show de sábado' })).toBeInTheDocument();
    const table = screen.getByRole('table');
    await waitFor(() => {
      expect(within(table).queryByText('Do It')).not.toBeInTheDocument();
    });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringMatching(/^1.*Everlong/),
      expect.stringMatching(/^2.*Tom Sawyer/),
    ]);
  });

  it('PC: + Novo cria o repertório com as músicas na ordem e passa a mostrá-lo', async () => {
    const { calls } = fakeBackend();
    const { router } = renderApp('/', { desktop: true });
    const side = await screen.findByRole('navigation', { name: 'Biblioteca' });
    await userEvent.click(within(side).getByRole('button', { name: 'Novo repertório' }));
    expect(router.state.location.search).toBe('?editar=novo');

    const editor = await screen.findByRole('dialog', { name: 'Novo repertório' });
    const save = within(editor).getByRole('button', { name: 'Salvar' });
    expect(save).toBeDisabled();
    await userEvent.type(within(editor).getByRole('textbox', { name: /Nome/ }), '  Ensaio  ');

    const picker = within(editor).getByRole('region', { name: 'Adicionar músicas' });
    await userEvent.click(await within(picker).findByRole('button', { name: /Tom Sawyer/ }));
    await userEvent.click(within(picker).getByRole('button', { name: /Do It/ }));
    expect(within(editor).getByText(/Ordem do show · 2/)).toHaveTextContent('Duração total 7:56');
    // ↑ troca a ordem no PC.
    await userEvent.click(within(editor).getByRole('button', { name: 'Subir Do It' }));

    await userEvent.click(save);
    await waitFor(() => {
      expect(router.state.location.search).toBe('?rep=rep-1');
    });
    expect(calls).toEqual([
      {
        method: 'POST',
        path: '/setlists',
        body: { name: 'Ensaio', session_ids: [doIt.id, sawyer.id] },
      },
    ]);
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Novo repertório' })).not.toBeInTheDocument();
    });
  });

  it('celular: o editor arrasta com as setas, tira com × e o "Adicionar músicas" fica na URL', async () => {
    const { calls } = fakeBackend([saturday()]);
    const { router } = renderApp('/?rep=rep-sab&editar=rep-sab');
    const editor = await screen.findByRole('dialog', { name: 'Editar repertório' });
    expect(await within(editor).findByDisplayValue('Show de sábado')).toBeInTheDocument();

    // Teclado na alça: a seta para baixo leva Everlong para o 2º lugar.
    const grip = within(editor).getByRole('button', { name: /Arrastar Everlong/ });
    fireEvent.keyDown(grip, { key: 'ArrowDown' });
    expect(
      within(editor).getByRole('button', { name: /Arrastar Everlong.*posição 2/ }),
    ).toBeTruthy();

    await userEvent.click(within(editor).getByRole('button', { name: 'Adicionar músicas' }));
    expect(router.state.location.search).toBe('?rep=rep-sab&editar=rep-sab&musicas=1');
    const sheet = screen.getByRole('region', { name: 'Adicionar músicas' });
    await userEvent.click(await within(sheet).findByRole('button', { name: /Do It/ }));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Pronto · 3 músicas' }));
    await waitFor(() => {
      expect(router.state.location.search).toBe('?rep=rep-sab&editar=rep-sab');
    });

    await userEvent.click(
      within(editor).getByRole('button', { name: 'Tirar Tom Sawyer do repertório' }),
    );
    await userEvent.click(within(editor).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => {
      expect(router.state.location.search).toBe('?rep=rep-sab');
    });
    expect(calls).toEqual([
      {
        method: 'PUT',
        path: '/setlists/rep-sab',
        body: { name: 'Show de sábado', session_ids: [everlong.id, doIt.id] },
      },
    ]);
  });

  it('reabrir o editor busca de novo: o que entrou pelo ⋯ não se perde no Salvar', async () => {
    const { calls } = fakeBackend([saturday()]);
    const { router } = renderApp('/?editar=rep-sab');
    let editor = await screen.findByRole('dialog', { name: 'Editar repertório' });
    await within(editor).findByDisplayValue('Show de sábado');
    await act(() => router.navigate(-1));
    await act(() => router.navigate('/'));

    await userEvent.click(await screen.findByRole('button', { name: 'Mais ações: Do It' }));
    const menu = screen.getByRole('dialog', { name: 'Do It' });
    await userEvent.click(within(menu).getByRole('button', { name: 'Adicionar a repertório' }));
    const sheet = await screen.findByRole('dialog', { name: 'Repertórios de “Do It”' });
    await userEvent.click(await within(sheet).findByRole('button', { name: 'Show de sábado · 2' }));
    await waitFor(() => {
      expect(calls).toHaveLength(1);
    });

    await act(() => router.navigate('/?editar=rep-sab'));
    editor = await screen.findByRole('dialog', { name: 'Editar repertório' });
    expect(await within(editor).findByText('3 músicas · na ordem do show')).toBeInTheDocument();
    await userEvent.click(within(editor).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => {
      expect(calls.at(-1)?.body).toEqual({
        name: 'Show de sábado',
        session_ids: [everlong.id, sawyer.id, doIt.id],
      });
    });
  });

  it('arrastar rápido (dois passos antes do render) leva a linha certa', async () => {
    fakeBackend([
      { id: 'rep-sab', name: 'Show de sábado', ids: [sawyer.id, everlong.id, doIt.id] },
    ]);
    renderApp('/?editar=rep-sab');
    const editor = await screen.findByRole('dialog', { name: 'Editar repertório' });
    await within(editor).findByDisplayValue('Show de sábado');
    const grip = within(editor).getByRole('button', { name: /Arrastar Tom Sawyer/ });
    act(() => {
      fireEvent.pointerDown(grip, { clientY: 100, pointerId: 1 });
    });
    // Duas linhas para baixo em dois eventos, sem render no meio.
    act(() => {
      fireEvent.pointerMove(grip, { clientY: 160, pointerId: 1 });
      fireEvent.pointerMove(grip, { clientY: 216, pointerId: 1 });
      fireEvent.pointerUp(grip, { pointerId: 1 });
    });
    const titles = within(editor)
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(titles).toEqual([
      expect.stringContaining('Everlong'),
      expect.stringContaining('Do It'),
      expect.stringContaining('Tom Sawyer'),
    ]);
  });

  it('o back do Android fecha o "Adicionar músicas" antes do editor', async () => {
    fakeBackend([saturday()]);
    const { router } = renderApp('/?editar=rep-sab');
    const editor = await screen.findByRole('dialog', { name: 'Editar repertório' });
    await within(editor).findByDisplayValue('Show de sábado');
    await userEvent.click(within(editor).getByRole('button', { name: 'Adicionar músicas' }));
    await act(() => router.navigate(-1));
    expect(screen.queryByRole('region', { name: 'Adicionar músicas' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Editar repertório' })).toBeInTheDocument();
  });

  it('excluir pede confirmação e volta para todas as músicas', async () => {
    const { calls, setlists } = fakeBackend([saturday()]);
    const { router } = renderApp('/?rep=rep-sab&editar=rep-sab', { desktop: true });
    const editor = await screen.findByRole('dialog', { name: 'Editar repertório' });
    await within(editor).findByDisplayValue('Show de sábado');
    await userEvent.click(within(editor).getByRole('button', { name: 'Excluir repertório' }));
    expect(within(editor).getByRole('alert')).toHaveTextContent('Excluir “Show de sábado”?');
    await userEvent.click(within(editor).getByRole('button', { name: 'Excluir de vez' }));
    await waitFor(() => {
      expect(router.state.location.search).toBe('');
    });
    expect(calls).toEqual([{ method: 'DELETE', path: '/setlists/rep-sab' }]);
    expect(setlists).toEqual([]);
  });

  it('"Adicionar a repertório" no ⋯ marca e desmarca na hora', async () => {
    const { calls } = fakeBackend([saturday(), { id: 'rep-ens', name: 'Ensaio', ids: [] }]);
    renderApp('/');
    await userEvent.click(await screen.findByRole('button', { name: 'Mais ações: Do It' }));
    const menu = screen.getByRole('dialog', { name: 'Do It' });
    await userEvent.click(within(menu).getByRole('button', { name: 'Adicionar a repertório' }));
    const sheet = await screen.findByRole('dialog', { name: 'Repertórios de “Do It”' });
    const ensaio = await within(sheet).findByRole('button', { name: 'Ensaio · 0' });
    expect(ensaio).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(ensaio);
    await waitFor(() => {
      expect(within(sheet).getByRole('button', { name: 'Ensaio · 1' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    });
    await userEvent.click(within(sheet).getByRole('button', { name: 'Ensaio · 1' }));
    await waitFor(() => {
      expect(within(sheet).getByRole('button', { name: 'Ensaio · 0' })).toHaveAttribute(
        'aria-pressed',
        'false',
      );
    });
    expect(calls).toEqual([
      { method: 'PUT', path: '/setlists/rep-ens/sessions' },
      { method: 'DELETE', path: '/setlists/rep-ens/sessions' },
    ]);
  });

  it('"Novo repertório" a partir da música já começa com ela', async () => {
    const { calls } = fakeBackend();
    server.use(http.get('*/api/sessions/:id', () => HttpResponse.json(doIt)));
    const { router } = renderApp('/');
    await userEvent.click(await screen.findByRole('button', { name: 'Mais ações: Do It' }));
    const menu = screen.getByRole('dialog', { name: 'Do It' });
    await userEvent.click(within(menu).getByRole('button', { name: 'Adicionar a repertório' }));
    const sheet = await screen.findByRole('dialog', { name: 'Repertórios de “Do It”' });
    await userEvent.click(within(sheet).getByRole('button', { name: 'Novo repertório' }));
    expect(router.state.location.search).toBe(`?editar=novo%3A${doIt.id}`);
    const editor = await screen.findByRole('dialog', { name: 'Novo repertório' });
    expect(await within(editor).findByText('1 música · na ordem do show')).toBeInTheDocument();
    await userEvent.type(within(editor).getByRole('textbox', { name: /Nome/ }), 'Bis');
    await userEvent.click(within(editor).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => {
      expect(calls).toEqual([
        { method: 'POST', path: '/setlists', body: { name: 'Bis', session_ids: [doIt.id] } },
      ]);
    });
  });

  it('celular: a pílula Repertório abre a gaveta e escolhe', async () => {
    fakeBackend([saturday()]);
    const { router } = renderApp('/');
    await screen.findByText('Do It');
    const bar = screen.getByRole('group', { name: 'Filtros' });
    await userEvent.click(within(bar).getByRole('button', { name: /Repertório/ }));
    const sheet = screen.getByRole('dialog', { name: 'Repertório' });
    await userEvent.click(within(sheet).getByRole('button', { name: 'Show de sábado · 2' }));
    await waitFor(() => {
      expect(router.state.location.search).toBe('?rep=rep-sab');
    });
    expect(await within(bar).findByRole('button', { name: /Show de sábado/ })).toBeInTheDocument();
  });

  it('link de um repertório que não existe mais oferece voltar para todas as músicas', async () => {
    fakeBackend();
    const { router } = renderApp('/?rep=sumiu');
    expect(await screen.findByText('Repertório não encontrado.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Todas as músicas' }));
    await waitFor(() => {
      expect(router.state.location.search).toBe('');
    });
    expect(await screen.findByText('Do It')).toBeInTheDocument();
  });
});
