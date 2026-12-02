import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import type { Job } from '../../api/types';
import { makeJob } from '../../test/fixtures';
import { nth } from '../../test/helpers';
import { renderApp } from '../../test/render';
import { server } from '../../test/server';
import { FakeWebSocket } from '../../test/websocket';

function jobsReturn(items: Job[]) {
  server.use(http.get('*/api/jobs', () => HttpResponse.json({ items })));
}

const running = makeJob(
  { eta_s: 40, progress: 62 },
  { title: 'Basket Case', artist: 'Green Day', code: 'ST-043' },
);
const queued = makeJob(
  { state: 'queued', stage: null, position: 1, eta_s: 300, progress: 0 },
  { title: 'Tom Sawyer', artist: 'Rush', state: 'queued', code: 'ST-044' },
);
const failed = makeJob(
  {
    state: 'failed',
    stage: 'downloading',
    eta_s: null,
    error_code: 'youtube_login_required',
    error_message: 'YouTube pediu login. Atualize os cookies.',
  },
  { title: 'Everlong', artist: 'Foo Fighters', state: 'failed', code: 'ST-045' },
);
const done = makeJob(
  { state: 'done', eta_s: null, finished_at: new Date().toISOString() },
  { title: 'Do It', artist: 'Nelly Furtado', state: 'ready', code: 'ST-042' },
);

describe('Processamento', () => {
  it('celular: o ícone do cabeçalho resume o job atual e abre o sheet com etapas, fila, falha e pronto', async () => {
    jobsReturn([done, failed, queued, running]);
    const { router } = renderApp('/');
    const button = await screen.findByRole('button', {
      name: 'Abrir processamento: Separando · 62% · ~40s',
    });
    // Selo com a quantidade; o anel mostra o progresso (62 de 100).
    expect(button).toHaveTextContent('4');
    expect(button.querySelector('circle[stroke-dasharray]')).toHaveAttribute(
      'stroke-dasharray',
      '62 100',
    );
    // Cabeçalho: ao lado do ⓘ, e fora da linha de pé (só o Adicionar fica no pé).
    expect(button.parentElement).toContainElement(
      screen.getByRole('link', { name: 'Sobre o Stemma' }),
    );
    expect(button.closest('[class*="footRow"]')).toBeNull();

    const pill = button;
    await userEvent.click(pill);
    expect(router.state.location.search).toBe('?jobs=1');
    const sheet = screen.getByRole('dialog', { name: 'Processamento' });
    const items = within(sheet).getAllByRole('listitem');
    // Ordem: rodando, fila, falhou, pronto.
    expect(items.map((li) => li.textContent)).toEqual([
      expect.stringContaining('Green Day — Basket Case'),
      expect.stringContaining('Rush — Tom Sawyer'),
      expect.stringContaining('Foo Fighters — Everlong'),
      expect.stringContaining('Nelly Furtado — Do It'),
    ]);
    expect(within(nth(items, 0)).getByText('Baixado')).toBeInTheDocument();
    expect(within(nth(items, 0)).getByText('Separando 62%')).toBeInTheDocument();
    expect(within(nth(items, 0)).getByText('~40s restantes')).toBeInTheDocument();
    // O 1º da fila começa quando o job atual terminar.
    expect(within(nth(items, 1)).getByText('Na fila · começa em ~40s')).toBeInTheDocument();
    expect(
      within(nth(items, 2)).getByText('YouTube pediu login. Atualize os cookies.'),
    ).toBeInTheDocument();
    expect(within(nth(items, 3)).getByRole('link', { name: 'Abrir mixer' })).toHaveAttribute(
      'href',
      `/sessions/${done.session_id}`,
    );
  });

  it('celular: o ícone só existe na Biblioteca, e some sem jobs', async () => {
    jobsReturn([running]);
    const { router } = renderApp('/add');
    await screen.findByRole('searchbox', { name: 'Buscar música' });
    expect(screen.queryByRole('button', { name: /^Abrir processamento/ })).not.toBeInTheDocument();
    await act(() => router.navigate('/'));
    expect(await screen.findByRole('button', { name: /^Abrir processamento/ })).toBeInTheDocument();
  });

  it('Cancelar, Tentar de novo e Descartar chamam as rotas certas', async () => {
    jobsReturn([failed, running]);
    const calls: string[] = [];
    server.use(
      http.delete('*/api/jobs/:id', ({ params }) => {
        calls.push(`cancel ${String(params.id)}`);
        return new HttpResponse(null, { status: 204 });
      }),
      http.post('*/api/jobs/:id/discard', ({ params }) => {
        calls.push(`discard ${String(params.id)}`);
        return new HttpResponse(null, { status: 204 });
      }),
      http.post('*/api/sessions/:id/reprocess', ({ params }) => {
        calls.push(`reprocess ${String(params.id)}`);
        return HttpResponse.json(makeJob({ state: 'queued', position: 1 }), { status: 201 });
      }),
    );
    renderApp('/?jobs=1');
    const sheet = await screen.findByRole('dialog', { name: 'Processamento' });
    await userEvent.click(within(sheet).getByRole('button', { name: 'Cancelar' }));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Tentar de novo' }));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Descartar' }));
    await waitFor(() => {
      expect(calls).toEqual([
        `cancel ${running.id}`,
        `reprocess ${failed.session_id}`,
        `discard ${failed.id}`,
      ]);
    });
  });

  it('desktop: dock recolhido, expande e acompanha o /ws ao vivo', async () => {
    jobsReturn([running, queued]);
    renderApp('/', { desktop: true });
    const dock = await screen.findByRole('region', { name: 'Processamento' });
    expect(dock).toHaveTextContent('Separando 62% · falta ~40s');
    expect(dock).toHaveTextContent('Green Day — Basket Case · 1 na fila');

    act(() => {
      FakeWebSocket.latest().open();
      FakeWebSocket.latest().receive({
        type: 'job.updated',
        data: { job: { ...running, progress: 90, eta_s: 8 } },
      });
    });
    expect(await within(dock).findByText('Separando 90% · falta ~8s')).toBeInTheDocument();

    await userEvent.click(within(dock).getByRole('button', { name: 'Expandir processamento' }));
    const expanded = screen.getByRole('region', { name: 'Processamento' });
    expect(within(expanded).getByRole('heading', { name: 'Fila · 2' })).toBeInTheDocument();
    expect(within(expanded).getByText('Separando 90%')).toBeInTheDocument();
  });

  it('desktop: a fila aberta tem Cancelar, Remover, Tentar de novo, Escolher outro vídeo e Ver em andamento', async () => {
    jobsReturn([running, queued, failed, done]);
    const calls: string[] = [];
    server.use(
      http.delete('*/api/jobs/:id', ({ params }) => {
        calls.push(`cancel:${String(params.id)}`);
        return new HttpResponse(null, { status: 204 });
      }),
      http.post('*/api/sessions/:id/reprocess', ({ params }) => {
        calls.push(`reprocess:${String(params.id)}`);
        return HttpResponse.json(failed, { status: 202 });
      }),
      http.post('*/api/jobs/:id/discard', ({ params }) => {
        calls.push(`discard:${String(params.id)}`);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { router } = renderApp('/', { desktop: true });
    const dock = await screen.findByRole('region', { name: 'Processamento' });
    await userEvent.click(within(dock).getByRole('button', { name: 'Expandir processamento' }));
    const queue = screen.getByRole('region', { name: 'Processamento' });

    expect(within(queue).getByText('Green Day · falta ~40s')).toBeInTheDocument();
    expect(within(queue).getByText('1º')).toBeInTheDocument();
    expect(within(queue).getByText(/Rush · aguardando · começa em/)).toBeInTheDocument();
    expect(
      within(queue).getByText('Falhou · YouTube pediu login. Atualize os cookies.'),
    ).toBeInTheDocument();
    expect(within(queue).getByRole('link', { name: 'Abrir mixer' })).toHaveAttribute(
      'href',
      `/sessions/${done.session_id}`,
    );

    await userEvent.click(within(queue).getByRole('button', { name: 'Cancelar' }));
    await userEvent.click(
      within(queue).getByRole('button', { name: 'Remover Tom Sawyer da fila' }),
    );
    await userEvent.click(within(queue).getByRole('button', { name: 'Tentar de novo' }));
    await userEvent.click(
      within(queue).getByRole('button', { name: 'Descartar Everlong da fila' }),
    );
    await waitFor(() => {
      expect(calls).toEqual([
        `cancel:${running.id}`,
        `cancel:${queued.id}`,
        `reprocess:${failed.session_id}`,
        `discard:${failed.id}`,
      ]);
    });

    const other = within(queue).getByRole('link', { name: 'Escolher outro vídeo' });
    expect(other.getAttribute('href')).toContain(`troca=${failed.session_id}`);

    await userEvent.click(within(queue).getByRole('button', { name: 'Ver em andamento na lista' }));
    await waitFor(() => {
      expect(router.state.location.search).toBe('?f=active');
    });
    // Recolhe a fila para a lista ficar à vista.
    expect(
      await screen.findByRole('button', { name: 'Expandir processamento' }),
    ).toBeInTheDocument();
  });

  it('desktop: sem nada na fila, o cabeçalho é só "Fila"', async () => {
    jobsReturn([failed]);
    renderApp('/', { desktop: true });
    const dock = await screen.findByRole('region', { name: 'Processamento' });
    await userEvent.click(within(dock).getByRole('button', { name: 'Expandir processamento' }));
    expect(screen.getByRole('heading', { name: 'Fila' })).toBeInTheDocument();
  });

  it('regressão: descartar o último job fecha o sheet e limpa a URL', async () => {
    let items: Job[] = [failed];
    server.use(
      http.get('*/api/jobs', () => HttpResponse.json({ items })),
      http.post('*/api/jobs/:id/discard', () => {
        items = [];
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { router } = renderApp('/');
    await userEvent.click(await screen.findByRole('button', { name: /^Abrir processamento/ }));
    const sheet = screen.getByRole('dialog', { name: 'Processamento' });
    await userEvent.click(within(sheet).getByRole('button', { name: 'Descartar' }));
    await waitFor(() => {
      expect(router.state.location.search).toBe('');
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Um job novo chegando não abre o sheet sozinho.
    act(() => {
      FakeWebSocket.latest().open();
      FakeWebSocket.latest().receive({ type: 'job.updated', data: { job: running } });
    });
    expect(await screen.findByRole('button', { name: /^Abrir processamento/ })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('sem jobs, nada aparece', async () => {
    renderApp('/', { desktop: true });
    await screen.findByRole('heading', { name: 'Biblioteca' });
    expect(screen.queryByRole('region', { name: 'Processamento' })).not.toBeInTheDocument();
  });
});
