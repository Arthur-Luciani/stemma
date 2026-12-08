import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import {
  makeCloudLibrary,
  makeCloudStatus,
  makeDiskUsage,
  makeSession,
  sessionList,
} from '../../test/fixtures';
import { renderApp } from '../../test/render';
import { server } from '../../test/server';

const GB = 1_000_000_000;

function connected(library = {}) {
  return makeCloudStatus({
    state: 'connected',
    account_email: 'pessoa@gmail.com',
    library: makeCloudLibrary(library),
  });
}

describe('Limite de espaço no PC (#175)', () => {
  it('/nuvem mostra o uso no PC, o que está só na nuvem e leva à tela do limite', async () => {
    server.use(
      http.get('*/api/cloud', () =>
        HttpResponse.json(
          connected({
            budget_bytes: 2 * GB,
            cloud_only_sessions: 3,
            cloud_only_bytes: 900_000_000,
          }),
        ),
      ),
      http.get('*/api/system/disk', () =>
        HttpResponse.json(makeDiskUsage({ local_bytes: 1_500_000_000 })),
      ),
    );
    const { router } = renderApp('/nuvem');

    const section = await screen.findByRole('region', { name: 'Espaço no PC' });
    expect(await within(section).findByText(/1,5 GB de 2,0 GB/)).toBeVisible();
    expect(within(section).getByText('3 músicas · 900,0 MB')).toBeVisible();

    await userEvent.click(within(section).getByRole('button', { name: 'Alterar o limite' }));
    expect(router.state.location.pathname).toBe('/nuvem/orcamento');
    expect(await screen.findByRole('heading', { name: 'Limite de espaço no PC' })).toBeVisible();
  });

  it('salva o limite escolhido em bytes e volta para /nuvem', async () => {
    const bodies: unknown[] = [];
    server.use(
      http.get('*/api/cloud', () => HttpResponse.json(connected())),
      http.put('*/api/cloud/budget', async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json(connected({ budget_bytes: 5 * GB }));
      }),
    );
    const { router } = renderApp('/nuvem');
    await userEvent.click(await screen.findByRole('button', { name: 'Alterar o limite' }));
    await userEvent.click(await screen.findByRole('button', { name: '5 GB' }));
    await userEvent.click(screen.getByRole('button', { name: 'Salvar limite' }));

    await waitFor(() => {
      expect(bodies).toEqual([{ bytes: 5 * GB }]);
    });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/nuvem');
    });
  });

  it('valor inválido não salva', async () => {
    server.use(http.get('*/api/cloud', () => HttpResponse.json(connected())));
    renderApp('/nuvem/orcamento');
    const field = await screen.findByLabelText('Outro valor (GB)');
    await userEvent.clear(field);
    await userEvent.type(field, 'abc');
    expect(screen.getByRole('alert')).toHaveTextContent('Informe um número de GB');
    expect(screen.getByRole('button', { name: 'Salvar limite' })).toBeDisabled();
  });

  it('limite suspenso avisa e "Voltar a usar o limite" regrava o valor atual', async () => {
    const bodies: unknown[] = [];
    server.use(
      http.get('*/api/cloud', () =>
        HttpResponse.json(connected({ budget_suspended: true, budget_bytes: 3 * GB })),
      ),
      http.put('*/api/cloud/budget', async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json(connected({ budget_bytes: 3 * GB }));
      }),
    );
    renderApp('/nuvem');
    expect(await screen.findByText('O limite está suspenso: nada é liberado do PC.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Voltar a usar o limite' }));
    await waitFor(() => {
      expect(bodies).toEqual([{ bytes: 3 * GB }]);
    });
    await waitFor(() => {
      expect(screen.queryByText(/O limite está suspenso/)).not.toBeInTheDocument();
    });
  });

  it('desconectar com músicas só na nuvem oferece "Trazer tudo para o PC"', async () => {
    const calls: string[] = [];
    server.use(
      http.get('*/api/cloud', () =>
        HttpResponse.json(connected({ cloud_only_sessions: 2, cloud_only_bytes: 80_000_000 })),
      ),
      http.post('*/api/cloud/bring-all', () => {
        calls.push('bring-all');
        return HttpResponse.json(connected({ cloud_only_sessions: 2, fetching_sessions: 2 }));
      }),
      http.post('*/api/cloud/disconnect', () => {
        calls.push('disconnect');
        return HttpResponse.json(makeCloudStatus());
      }),
    );
    renderApp('/nuvem');
    await userEvent.click(await screen.findByRole('button', { name: 'Desconectar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Há músicas só na nuvem' });
    expect(within(dialog).queryByRole('button', { name: 'Desconectar' })).not.toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Trazer tudo para o PC' }));
    await waitFor(() => {
      expect(calls).toEqual(['bring-all']);
    });
  });
});

describe('Manter no PC (#175)', () => {
  it('o menu da música fixa no PC com PATCH pinned', async () => {
    const session = makeSession({ pinned: false });
    const bodies: unknown[] = [];
    server.use(
      http.get('*/api/cloud', () => HttpResponse.json(connected())),
      http.get('*/api/sessions', () => HttpResponse.json(sessionList([session]))),
      http.patch('*/api/sessions/:id', async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ ...session, pinned: true });
      }),
    );
    renderApp('/', { desktop: true });
    await userEvent.click(await screen.findByRole('button', { name: 'Mais ações' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Manter no PC' }));
    await waitFor(() => {
      expect(bodies).toEqual([{ pinned: true }]);
    });
  });
});

describe('Deixar o repertório no PC (#175)', () => {
  it('o editor liga a opção com PUT keep-local', async () => {
    const detail = { id: 'rep-sab', name: 'Sábado', keep_local: false, sessions: [] };
    const bodies: unknown[] = [];
    server.use(
      http.get('*/api/cloud', () => HttpResponse.json(connected())),
      http.get('*/api/sessions', () => HttpResponse.json(sessionList([]))),
      http.get('*/api/setlists', () =>
        HttpResponse.json({
          items: [
            { id: detail.id, name: detail.name, count: 0, contains: null, keep_local: false },
          ],
          library_total: 0,
        }),
      ),
      http.get('*/api/setlists/:id', () => HttpResponse.json(detail)),
      http.put('*/api/setlists/:id/keep-local', async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ ...detail, keep_local: true });
      }),
    );
    renderApp(`/?rep=${detail.id}&editar=${detail.id}`, { desktop: true });
    const toggle = await screen.findByRole('switch', { name: 'Deixar o repertório no PC' });
    await userEvent.click(toggle);
    await waitFor(() => {
      expect(bodies).toEqual([{ keep_local: true }]);
    });
    await waitFor(() => {
      expect(toggle).toBeChecked();
    });
  });
});

describe('Sem conta conectada (#175)', () => {
  it('o menu da música não oferece "Manter no PC"', async () => {
    const session = makeSession();
    server.use(http.get('*/api/sessions', () => HttpResponse.json(sessionList([session]))));
    renderApp('/', { desktop: true });
    await userEvent.click(await screen.findByRole('button', { name: 'Mais ações' }));
    expect(await screen.findByRole('menuitem', { name: 'Reprocessar' })).toBeVisible();
    expect(screen.queryByRole('menuitem', { name: 'Manter no PC' })).not.toBeInTheDocument();
  });
});
