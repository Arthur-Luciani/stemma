import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import type { Session } from '../../api/types';
import { player } from '../../audio/player';
import { stubAudioGlobals } from '../../test/audio';
import { makeJob, makeMix, makeSession } from '../../test/fixtures';
import { renderApp } from '../../test/render';
import { server } from '../../test/server';
import { FakeWebSocket } from '../../test/websocket';

/** Backend falso de uma música e da fila; `mix` e `peaks` atendem quando ela fica pronta. */
function backend(session: Session, jobs = [makeJob({}, session)]) {
  const calls: string[] = [];
  server.use(
    http.get('*/api/sessions/:id', () => HttpResponse.json(session)),
    http.get('*/api/jobs', () => HttpResponse.json({ items: jobs })),
    http.get('*/api/sessions/:id/mix', () => {
      calls.push('mix');
      return HttpResponse.json(makeMix());
    }),
    http.get('*/api/sessions/:id/peaks/*', () =>
      HttpResponse.json({ duration_s: 182, peaks: [0.2, 0.8] }),
    ),
    http.delete('*/api/jobs/:id', ({ params }) => {
      calls.push(`cancel ${String(params.id)}`);
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return calls;
}

describe('Tela da música (#92)', () => {
  let audio: ReturnType<typeof stubAudioGlobals>;

  beforeEach(() => {
    audio = stubAudioGlobals();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });

  it('rascunho: confere a identidade, salva se mudou e manda separar', async () => {
    const draft = makeSession({ state: 'draft', code: 'ST-040', title: 'Trooper' });
    const calls: string[] = [];
    server.use(
      http.get('*/api/sessions/:id', () => HttpResponse.json(draft)),
      http.patch('*/api/sessions/:id', async ({ request }) => {
        calls.push(`patch ${JSON.stringify(await request.json())}`);
        return HttpResponse.json({ ...draft, title: 'The Trooper' });
      }),
      http.post('*/api/sessions/:id/process', () => {
        calls.push('process');
        return HttpResponse.json(
          makeJob({ state: 'queued', position: 1 }, { ...draft, state: 'queued' }),
          { status: 201 },
        );
      }),
    );
    renderApp(`/sessions/${draft.id}`);
    const title = await screen.findByLabelText('Título');
    await userEvent.clear(title);
    await userEvent.type(title, 'The Trooper');
    await userEvent.click(screen.getByRole('button', { name: 'Separar' }));
    expect(await screen.findByText('ST-040 entrou na fila')).toBeInTheDocument();
    expect(calls).toEqual([
      `patch ${JSON.stringify({ artist: 'Green Day', title: 'The Trooper' })}`,
      'process',
    ]);
    // Na fila, a mesma tela vira o esqueleto do mixer.
    expect(await screen.findByText(/^(1º na fila|Na fila)$/)).toBeInTheDocument();
  });

  it('processando: o esqueleto do mixer, sem tocar no player', async () => {
    const session = makeSession({ state: 'separating', progress: 62, title: 'Basket Case' });
    const job = makeJob({ progress: 62, eta_s: 40 }, session);
    const next = makeJob(
      { state: 'queued', position: 1, stage: null, progress: 0 },
      { state: 'queued', title: 'Lady Fantasy', artist: 'Camel' },
    );
    const calls = backend(session, [job, next]);
    renderApp(`/sessions/${session.id}`);

    expect(await screen.findByText('62%')).toBeInTheDocument();
    expect(await screen.findByText('falta ~40s')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '62');
    expect(screen.getByText('Separando 62%')).toBeInTheDocument();
    // Presets tracejados com o Na Mixagem de verdade, sem ação.
    expect(screen.getByText('ficam prontos quando terminar')).toBeInTheDocument();
    const presets = screen.getByRole('list', { name: 'Presets' });
    expect(
      within(presets)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Original', 'Sem voz', 'Sem bateria']);
    expect(screen.queryByRole('radiogroup', { name: 'Presets' })).not.toBeInTheDocument();
    expect(screen.getByText('Os trechos que você marcar aparecem aqui')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Trechos e loop' })).not.toBeInTheDocument();
    expect(screen.getByText(/Depois desta: Camel — Lady Fantasy\./)).toBeInTheDocument();
    // Sem linha de pé (tela cheia) e sem engine.
    expect(screen.queryByRole('button', { name: /^Abrir processamento/ })).not.toBeInTheDocument();
    expect(player.getSnapshot().sessionId).toBeNull();
    expect(audio.contexts).toHaveLength(0);
    expect(calls).not.toContain('mix');

    await userEvent.click(screen.getByRole('button', { name: 'Cancelar separação' }));
    await waitFor(() => {
      expect(calls).toContain(`cancel ${job.id}`);
    });
  });

  it('na fila: a posição e quando começa, com as etapas pendentes', async () => {
    const session = makeSession({ state: 'queued' });
    const running = makeJob({ eta_s: 90 });
    const job = makeJob({ state: 'queued', position: 2, stage: null, progress: 0 }, session);
    backend(session, [running, job]);
    renderApp(`/sessions/${session.id}`);
    expect(await screen.findByText('2º na fila')).toBeInTheDocument();
    expect(screen.getByText('começa em ~2 min')).toBeInTheDocument();
  });

  it('ao ficar pronta, a mesma tela vira o mixer, sem navegação, toque nem tocar sozinho', async () => {
    const session = makeSession({ state: 'separating', progress: 90, title: 'Basket Case' });
    backend(session, [makeJob({ progress: 90 }, session)]);
    const { router } = renderApp(`/sessions/${session.id}`);
    expect(await screen.findByText('90%')).toBeInTheDocument();
    const entries = router.state.location.key;

    const ready = { ...session, state: 'ready' as const, progress: 100 };
    server.use(http.get('*/api/sessions/:id', () => HttpResponse.json(ready)));
    act(() => {
      FakeWebSocket.latest().receive({ type: 'session.updated', data: { session: ready } });
    });

    expect(await screen.findByRole('radiogroup', { name: 'Presets' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Trechos e loop' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/sessions/${session.id}`);
    expect(router.state.location.key).toBe(entries);
    // O player abriu esta música, mas nada toca até o play.
    expect(player.getSnapshot().sessionId).toBe(session.id);
    await waitFor(() => {
      expect(audio.media).toHaveLength(4);
    });
    expect(audio.media.every((el) => el.paused)).toBe(true);
    expect(await screen.findByRole('button', { name: 'Tocar' })).toBeInTheDocument();
  });

  it('pronta aberta por qualquer caminho: descarta o job "Pronta" dela, e só o dela (#124)', async () => {
    const ready = makeSession({ state: 'ready', title: 'Basket Case' });
    const done = makeJob({ state: 'done', stage: null, progress: 100 }, ready);
    const other = makeJob({ state: 'done', stage: null, progress: 100 }, { title: 'Outra' });
    const seen = makeJob({ state: 'done', stage: null, progress: 100, dismissed_at: 'x' }, ready);
    const calls = backend(ready, [done, other, seen]);
    const discarded: string[] = [];
    server.use(
      http.post('*/api/jobs/:id/discard', ({ params }) => {
        discarded.push(String(params.id));
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderApp(`/sessions/${ready.id}`);
    expect(await screen.findByRole('radiogroup', { name: 'Presets' })).toBeInTheDocument();
    await waitFor(() => {
      expect(discarded).toEqual([done.id]);
    });
    expect(calls).toContain('mix');
  });

  it('pronta aberta com o job já descartado em outro aparelho: sem toast de erro', async () => {
    const ready = makeSession({ state: 'ready', title: 'Basket Case' });
    const done = makeJob({ state: 'done', stage: null, progress: 100 }, ready);
    backend(ready, [done]);
    let attempts = 0;
    server.use(
      http.post('*/api/jobs/:id/discard', () => {
        attempts += 1;
        return HttpResponse.json(
          { error: { code: 'job_not_dismissable', message: 'Só dá para descartar.' } },
          { status: 409 },
        );
      }),
    );
    renderApp(`/sessions/${ready.id}`);
    expect(await screen.findByRole('radiogroup', { name: 'Presets' })).toBeInTheDocument();
    await waitFor(() => {
      expect(attempts).toBe(1);
    });
    expect(screen.queryByText('Só dá para descartar.')).not.toBeInTheDocument();
  });

  it('falhou: o esqueleto com "Falhou", o motivo e a etapa; Tentar de novo', async () => {
    const failed = makeSession({
      state: 'failed',
      error_message: 'YouTube pediu login. Atualize os cookies.',
    });
    const job = makeJob({ state: 'failed', stage: 'downloading' }, failed);
    let reprocessed = false;
    backend(failed, [job]);
    server.use(
      http.post('*/api/sessions/:id/reprocess', () => {
        reprocessed = true;
        return HttpResponse.json(
          makeJob({ state: 'queued', position: 1 }, { ...failed, state: 'queued' }),
          { status: 201 },
        );
      }),
    );
    renderApp(`/sessions/${failed.id}`);
    expect(await screen.findByText('Falhou')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'YouTube pediu login. Atualize os cookies.',
    );
    expect(await screen.findByText('Baixando')).toBeInTheDocument();
    expect(screen.queryByText('ficam prontos quando terminar')).not.toBeInTheDocument();
    expect(screen.queryByText('Os trechos que você marcar aparecem aqui')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() => {
      expect(reprocessed).toBe(true);
    });
    expect(await screen.findByText(/^(1º na fila|Na fila)$/)).toBeInTheDocument();
  });

  it('cancelada na separação: a etapa marcada é a da separação', async () => {
    const failed = makeSession({ state: 'failed', error_message: 'Processamento cancelado.' });
    backend(failed, [makeJob({ state: 'cancelled', stage: 'separating' }, failed)]);
    renderApp(`/sessions/${failed.id}`);
    expect(await screen.findByText('Baixado')).toBeInTheDocument();
    expect(screen.getByText('Separando')).toBeInTheDocument();
  });

  it('falhou: Descartar confirma, exclui e volta para a Biblioteca', async () => {
    const failed = makeSession({ state: 'failed', code: 'ST-044', title: 'Echoes' });
    let deleted = false;
    backend(failed, []);
    server.use(
      http.delete('*/api/sessions/:id', () => {
        deleted = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { router } = renderApp('/');
    await screen.findByRole('heading', { name: 'Biblioteca' });
    await act(() => router.navigate(`/sessions/${failed.id}`));
    await userEvent.click(await screen.findByRole('button', { name: 'Descartar' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Excluir' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/');
    });
    expect(deleted).toBe(true);
    expect(await screen.findByText('ST-044 excluída')).toBeInTheDocument();
  });

  it('o ⋯ do esqueleto só tem Editar artista e título', async () => {
    const session = makeSession({ state: 'separating' });
    backend(session);
    const { router } = renderApp(`/sessions/${session.id}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Mais ações' }));
    const sheet = screen.getByRole('dialog', { name: 'Mais ações' });
    expect(
      within(sheet).queryByRole('button', { name: 'Exportar mixagem' }),
    ).not.toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole('button', { name: 'Editar artista e título' }));
    expect(router.state.location.search).toBe('?edit=1');
    expect(screen.getByRole('dialog', { name: 'Editar artista e título' })).toBeInTheDocument();
  });

  it('o ‹ e o back do Android voltam para a Biblioteca', async () => {
    const session = makeSession({ state: 'separating' });
    backend(session);
    const { router } = renderApp('/');
    await screen.findByRole('heading', { name: 'Biblioteca' });
    await act(() => router.navigate(`/sessions/${session.id}`));
    await userEvent.click(await screen.findByRole('button', { name: 'Voltar' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/');
    });
    expect(router.state.historyAction).toBe('POP');

    await act(() => router.navigate(`/sessions/${session.id}`));
    await screen.findByRole('button', { name: 'Cancelar separação' });
    await act(() => router.navigate(-1));
    expect(router.state.location.pathname).toBe('/');
  });

  it('aberta direto (link, PWA), o ‹ troca a entrada pela Biblioteca', async () => {
    const session = makeSession({ state: 'separating' });
    backend(session);
    const { router } = renderApp(`/sessions/${session.id}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Voltar' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/');
    });
    expect(router.state.historyAction).toBe('REPLACE');
  });

  describe('PC: o esqueleto do mixer do PC (#116)', () => {
    it('processando: % grande, Cancelar no transporte, etapas e faixas tracejadas', async () => {
      const job = makeJob({ progress: 30, eta_s: 40 }, { title: 'Basket Case' });
      const calls = backend(job.session, [job]);
      renderApp(`/sessions/${job.session_id}`, { desktop: true });
      expect(await screen.findByText('30%')).toBeInTheDocument();
      expect(screen.getByText('falta ~40s')).toBeInTheDocument();
      expect(screen.getByText('Separando 30%')).toBeInTheDocument();
      for (const name of ['Voz', 'Bateria', 'Baixo', 'Outros'])
        expect(screen.getByRole('region', { name })).toBeInTheDocument();
      expect(screen.getByRole('complementary', { name: 'Trechos' })).toHaveTextContent(
        'aparecem aqui quando a música ficar pronta',
      );
      await userEvent.click(screen.getByRole('button', { name: 'Cancelar separação' }));
      await waitFor(() => {
        expect(calls).toContain(`cancel ${job.id}`);
      });
    });

    it('na fila: a posição no lugar da %', async () => {
      const job = makeJob(
        { state: 'queued', stage: null, position: 2, progress: 0 },
        { state: 'queued', title: 'Tom Sawyer' },
      );
      backend(job.session, [job]);
      renderApp(`/sessions/${job.session_id}`, { desktop: true });
      expect(await screen.findByText('2º na fila')).toBeInTheDocument();
    });

    it('com falha: o motivo, Tentar de novo, Escolher outro vídeo e Descartar', async () => {
      const failed = makeSession({
        state: 'failed',
        title: 'Echoes',
        artist: 'Pink Floyd',
        error_message: 'O YouTube pediu login para este vídeo.',
      });
      backend(failed, [makeJob({ state: 'failed', stage: 'downloading' }, failed)]);
      const { router } = renderApp(`/sessions/${failed.id}`, { desktop: true });
      expect(await screen.findByRole('alert')).toHaveTextContent('O YouTube pediu login');
      expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: 'Escolher outro vídeo' }).getAttribute('href'),
      ).toContain(`troca=${failed.id}`);
      await userEvent.click(screen.getByRole('button', { name: 'Descartar' }));
      expect(await screen.findByRole('dialog')).toBeInTheDocument();
      expect(router.state.location.search).toBe('?descartar=1');
    });
  });

  it('/sessions/:id/mix (link antigo) redireciona mantendo a query', async () => {
    const session = makeSession({ state: 'separating' });
    backend(session);
    const { router } = renderApp(`/sessions/${session.id}/mix?view=mixagem`);
    await screen.findByRole('button', { name: 'Cancelar separação' });
    expect(router.state.location.pathname).toBe(`/sessions/${session.id}`);
    expect(router.state.location.search).toBe('?view=mixagem');
    expect(router.state.historyAction).toBe('REPLACE');
  });
});
