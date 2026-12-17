import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import type { Session } from '../../api/types';
import { player } from '../../audio/player';
import { stubAudioGlobals } from '../../test/audio';
import { makeJob, makeMix, makeSession, solidCover, solidPanel } from '../../test/fixtures';
import { renderApp } from '../../test/render';
import { server } from '../../test/server';
import { setReducedMotion } from '../../test/media';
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
    // Na fila, a mesma tela vira a de acompanhamento.
    expect(await screen.findByText(/^(1ª na fila|Na fila)$/)).toBeInTheDocument();
  });

  it('separando: a capa grande, a %, a fita e Cancelar, sem tocar no player', async () => {
    const session = makeSession({
      state: 'separating',
      progress: 62,
      title: 'Basket Case',
      duration_s: 268,
    });
    const job = makeJob({ progress: 62, eta_s: 40 }, session);
    const next = makeJob(
      { state: 'queued', position: 1, stage: null, progress: 0 },
      { state: 'queued', title: 'Lady Fantasy', artist: 'Camel' },
    );
    const calls = backend(session, [job, next]);
    renderApp(`/sessions/${session.id}`);

    const stage = await screen.findByText('Separando');
    const status = stage.closest<HTMLElement>('[role="status"]');
    if (!status) throw new Error('sem role=status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(await within(status).findByText('62%')).toBeInTheDocument();
    expect(within(status).getByText('Falta ~40s')).toBeInTheDocument();
    // A fita: "0:00 · agora em 3:05 · 4:28" (62% da separação = 69% da música).
    expect(screen.getByText('agora em 3:05')).toBeInTheDocument();
    expect(screen.getByText('4:28', { selector: 'span' })).toBeInTheDocument();
    // Painel e fita são decorativos; o estado vai em texto.
    expect(document.querySelector('[data-led-tape]')).toHaveAttribute('aria-hidden', 'true');
    expect(document.querySelector('canvas')?.closest('[data-led]')).toHaveAttribute(
      'aria-hidden',
      'true',
    );
    expect(screen.getByText(/Depois desta: Camel — Lady Fantasy\./)).toBeInTheDocument();
    // Nada do mixer: sem presets, trechos, engine nem mix.
    expect(screen.queryByRole('radiogroup', { name: 'Presets' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Abrir processamento/ })).not.toBeInTheDocument();
    expect(player.getSnapshot().sessionId).toBeNull();
    expect(audio.contexts).toHaveLength(0);
    expect(calls).not.toContain('mix');

    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => {
      expect(calls).toContain(`cancel ${job.id}`);
    });
  });

  it('stems gravados: cada um entra no texto e na legenda da fita', async () => {
    const session = makeSession({ state: 'separating', progress: 95 });
    backend(session, [makeJob({ progress: 95, stems_done: 2 }, session)]);
    renderApp(`/sessions/${session.id}`);
    expect(await screen.findByText('Voz, Bateria… gravando baixo')).toBeInTheDocument();
    expect(screen.getByText('2 de 4 stems')).toBeInTheDocument();
  });

  it('baixando: conectando sem %, chegando com %, procurando a capa', async () => {
    const session = makeSession({ state: 'downloading', progress: 0 });
    const job = makeJob({ stage: 'downloading', progress: 0 }, session);
    backend(session, [job]);
    renderApp(`/sessions/${session.id}`);
    expect(await screen.findByText('Conectando ao YouTube…')).toBeInTheDocument();
    const pct = document.querySelector('[data-track-percent]');
    expect(pct?.textContent).toBe('');

    const arriving = { ...job, progress: 100, session: { ...session, progress: 100 } };
    act(() => {
      FakeWebSocket.latest().receive({ type: 'job.updated', data: { job: arriving } });
    });
    expect(
      await screen.findByText('Áudio baixado · procurando a capa do álbum…'),
    ).toBeInTheDocument();
    expect(screen.getByText('Baixando')).toBeInTheDocument();
  });

  it('na fila: a posição, quando começa e o cartão "Separando agora"', async () => {
    const session = makeSession({ state: 'queued' });
    const running = makeJob({ eta_s: 90, progress: 72 }, { title: 'Roundabout', artist: 'Yes' });
    const job = makeJob({ state: 'queued', position: 2, stage: null, progress: 0 }, session);
    backend(session, [running, job]);
    renderApp(`/sessions/${session.id}`);
    expect(await screen.findByText('2ª na fila')).toBeInTheDocument();
    expect(screen.getByText('Começa em ~2 min')).toBeInTheDocument();
    expect(screen.getByText('Separando agora')).toBeInTheDocument();
    expect(screen.getByText('Yes — Roundabout')).toBeInTheDocument();
    expect(screen.getByText('72%')).toBeInTheDocument();
  });

  it('ao ficar pronta, mostra "Pronta" e só vira o mixer no toque, sem navegação', async () => {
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

    expect(await screen.findByText('Pronta')).toBeInTheDocument();
    expect(screen.getByText('Voz, bateria, baixo e outros separados.')).toBeInTheDocument();
    // Não vira o mixer sozinha: nada de engine até o toque.
    expect(screen.queryByRole('radiogroup', { name: 'Presets' })).not.toBeInTheDocument();
    expect(player.getSnapshot().sessionId).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Abrir mixer' }));
    expect(await screen.findByRole('radiogroup', { name: 'Presets' })).toBeInTheDocument();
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

  describe('passagem Pronta → mixer (#129 PR 4)', () => {
    /** A música separando com a tela aberta fica pronta pelo `/ws`. */
    async function becomeReady(session: Session) {
      expect(await screen.findByText('90%')).toBeInTheDocument();
      const ready = { ...session, state: 'ready' as const, progress: 100 };
      server.use(http.get('*/api/sessions/:id', () => HttpResponse.json(ready)));
      act(() => {
        FakeWebSocket.latest().receive({ type: 'session.updated', data: { session: ready } });
      });
      expect(await screen.findByText('Pronta')).toBeInTheDocument();
    }
    const separating = () => makeSession({ state: 'separating', progress: 90, title: 'Trooper' });

    afterEach(() => {
      setReducedMotion(false);
      document.documentElement.style.removeProperty('--dur-open-mixer');
    });

    it('o acompanhamento não remonta: nem ao ficar pronta, nem até o mixer pousar', async () => {
      const session = separating();
      backend(session, [makeJob({ progress: 90 }, session)]);
      renderApp(`/sessions/${session.id}`);
      const title = await screen.findByRole('heading', { name: 'Trooper' });
      await becomeReady(session);
      expect(screen.getByRole('heading', { name: 'Trooper' })).toBe(title);

      await userEvent.click(screen.getByRole('button', { name: 'Abrir mixer' }));
      // O mesmo nó segue na tela enquanto o mixer monta por baixo; sai só no pouso.
      expect(title.isConnected).toBe(true);
      expect(await screen.findByRole('radiogroup', { name: 'Presets' })).toBeInTheDocument();
      await waitFor(() => {
        expect(title.isConnected).toBe(false);
      });
    });

    /** Canvas falso que guarda o que foi copiado para a camada da passagem. */
    function fakeCanvas() {
      const drawImage = vi.fn();
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
        drawImage,
        fillRect: vi.fn(),
        putImageData: vi.fn(),
        createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      } as unknown as CanvasRenderingContext2D);
      return drawImage;
    }
    const withCover = () =>
      makeSession({
        state: 'separating',
        progress: 90,
        title: 'Trooper',
        cover: solidCover(200, 60, 40),
      });

    it('a capa parte do painel de 48×48 e o ícone de 16×16 espera por cima, para pousar (#146)', async () => {
      document.documentElement.style.setProperty('--dur-open-mixer', '60000ms');
      const drawImage = fakeCanvas();
      const session = withCover();
      backend(session, [makeJob({ progress: 90 }, session)]);
      server.use(
        http.get('*/api/sessions/:id/cover.json', () => HttpResponse.json(solidPanel(200, 60, 40))),
      );
      const { container } = renderApp(`/sessions/${session.id}`);
      await becomeReady(session);
      // O acompanhamento já é 48×48 (e é dele que a capa parte).
      const track = container.querySelector<HTMLElement>('[data-passage-from="cover"]');
      expect(track?.dataset.grid).toBe('48');
      expect(track?.querySelector('canvas')).toHaveAttribute('width', '48');
      expect(container.querySelector('[data-passage-cover]')).toBeNull();

      await userEvent.click(screen.getByRole('button', { name: 'Abrir mixer' }));
      const cover = container.querySelector<HTMLElement>('[data-passage-cover="panel"]');
      expect(cover?.dataset.grid).toBe('48');
      const canvas = cover?.querySelector('canvas');
      expect(canvas).toHaveAttribute('width', '48');
      expect(canvas).toHaveAttribute('height', '48');
      // É uma cópia do que o acompanhamento mostra, quadro por quadro.
      expect(drawImage).toHaveBeenCalledWith(track?.querySelector('canvas'), 0, 0, 48, 48);
      // E o ícone de 16×16 está por cima dele, na mesma peça, para ser o pouso.
      const icon = cover?.parentElement?.querySelector('[data-led]:not([data-passage-cover])');
      expect(icon?.querySelector('canvas')).toHaveAttribute('width', '16');
      expect(cover?.parentElement?.contains(icon ?? null)).toBe(true);
    });

    it('com menos movimento, a capa de 48×48 do acompanhamento some no fade e o mixer fica com o ícone', async () => {
      setReducedMotion(true);
      fakeCanvas();
      const session = withCover();
      backend(session, [makeJob({ progress: 90 }, session)]);
      server.use(
        http.get('*/api/sessions/:id/cover.json', () => HttpResponse.json(solidPanel(200, 60, 40))),
      );
      const { container } = renderApp(`/sessions/${session.id}`);
      await becomeReady(session);
      expect(container.querySelector('[data-passage-from="cover"]')).toHaveAttribute(
        'data-grid',
        '48',
      );
      await userEvent.click(screen.getByRole('button', { name: 'Abrir mixer' }));
      expect(await screen.findByRole('radiogroup', { name: 'Presets' })).toBeInTheDocument();
      await waitFor(() => {
        expect(container.querySelector('[data-passage-from="cover"]')).toBeNull();
      });
      // Pousado: sobra o ícone pequeno do cabeçalho do mixer (16×16), nenhum painel grande.
      expect(container.querySelector('[data-grid="48"]')).toBeNull();
      expect(
        container.querySelector('[data-open-mixer="mixer"] [data-led] canvas'),
      ).toHaveAttribute('width', '16');
    });

    it('"Abrir mixer" abre o mixer principal, nunca a Mixagem (tira o ?view)', async () => {
      const session = separating();
      backend(session, [makeJob({ progress: 90 }, session)]);
      const { router } = renderApp(`/sessions/${session.id}?view=mixagem`);
      await becomeReady(session);
      await userEvent.click(screen.getByRole('button', { name: 'Abrir mixer' }));
      expect(await screen.findByRole('radiogroup', { name: 'Presets' })).toBeInTheDocument();
      expect(router.state.location.search).toBe('');
      expect(router.state.historyAction).toBe('REPLACE');
      expect(screen.getByRole('button', { name: 'Mixagem' })).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Mixagem' })).not.toBeInTheDocument();
      expect(screen.queryAllByRole('slider')).toHaveLength(0);
    });

    it('com menos movimento, a troca é um fade (sem viagem), sem corte seco', async () => {
      setReducedMotion(true);
      // Uma duração longa para ver a troca no meio.
      document.documentElement.style.setProperty('--dur-open-mixer', '60000ms');
      const session = separating();
      backend(session, [makeJob({ progress: 90 }, session)]);
      const { container } = renderApp(`/sessions/${session.id}`);
      await becomeReady(session);
      await userEvent.click(screen.getByRole('button', { name: 'Abrir mixer' }));
      await waitFor(() => {
        expect(container.querySelector<HTMLElement>('[data-run]')?.dataset.run).toBe('fade');
      });
      // As duas telas juntas durante a troca: o acompanhamento sai, o mixer entra.
      expect(container.querySelector('[data-open-mixer="track"]')).not.toBeNull();
      expect(container.querySelector('[data-open-mixer="mixer"]')).not.toBeNull();
    });

    it('reprocessada com o mixer aberto (outro aparelho): volta ao acompanhamento', async () => {
      const session = separating();
      backend(session, [makeJob({ progress: 90 }, session)]);
      renderApp(`/sessions/${session.id}`);
      await becomeReady(session);
      await userEvent.click(screen.getByRole('button', { name: 'Abrir mixer' }));
      expect(await screen.findByRole('radiogroup', { name: 'Presets' })).toBeInTheDocument();
      const queued = { ...session, state: 'queued' as const, progress: 0 };
      server.use(http.get('*/api/sessions/:id', () => HttpResponse.json(queued)));
      act(() => {
        FakeWebSocket.latest().receive({ type: 'session.updated', data: { session: queued } });
      });
      expect(await screen.findByRole('button', { name: 'Cancelar' })).toBeInTheDocument();
      expect(screen.queryByRole('radiogroup', { name: 'Presets' })).not.toBeInTheDocument();
    });

    it('o back do Android depois de abrir volta para a Biblioteca', async () => {
      const session = separating();
      backend(session, [makeJob({ progress: 90 }, session)]);
      const { router } = renderApp('/');
      await screen.findByRole('heading', { name: 'Biblioteca' });
      await act(() => router.navigate(`/sessions/${session.id}`));
      await becomeReady(session);
      await userEvent.click(screen.getByRole('button', { name: 'Abrir mixer' }));
      expect(await screen.findByRole('radiogroup', { name: 'Presets' })).toBeInTheDocument();
      await act(() => router.navigate(-1));
      expect(router.state.location.pathname).toBe('/');
    });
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

  it('falhou na separação: onde parou, o motivo; Tentar de novo volta para a fila', async () => {
    const failed = makeSession({
      state: 'failed',
      duration_s: 268,
      error_message: 'A GPU ficou sem memória.',
    });
    const job = makeJob({ state: 'failed', stage: 'separating', progress: 41 }, failed);
    let reprocessed = false;
    backend(failed, [job]);
    server.use(
      http.post('*/api/sessions/:id/reprocess', () => {
        reprocessed = true;
        return HttpResponse.json(
          makeJob({ state: 'queued', position: 1, stage: null }, { ...failed, state: 'queued' }),
          { status: 201 },
        );
      }),
    );
    renderApp(`/sessions/${failed.id}`);
    expect(await screen.findByText('Falhou')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('A GPU ficou sem memória.');
    expect(await screen.findByText('Parou em 2:02, separando.')).toBeInTheDocument();
    expect(screen.getByText('41%')).toBeInTheDocument();
    expect(screen.getByText('parou aqui')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancelar' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() => {
      expect(reprocessed).toBe(true);
    });
    expect(await screen.findByText(/^(1ª na fila|Na fila)$/)).toBeInTheDocument();
  });

  it('falhou no download: a % onde parou', async () => {
    const failed = makeSession({ state: 'failed', error_message: 'O YouTube recusou.' });
    backend(failed, [makeJob({ state: 'failed', stage: 'downloading', progress: 55 }, failed)]);
    renderApp(`/sessions/${failed.id}`);
    expect(await screen.findByText('O download parou em 55%.')).toBeInTheDocument();
  });

  it('cancelada: sem vermelho nem motivo; tentar de novo começa do zero', async () => {
    const failed = makeSession({
      state: 'failed',
      progress: 0,
      error_code: 'cancelled',
      error_message: 'Processamento cancelado.',
    });
    backend(failed, [makeJob({ state: 'cancelled', stage: 'separating', progress: 41 }, failed)]);
    renderApp(`/sessions/${failed.id}`);
    expect(await screen.findByText('Cancelada')).toBeInTheDocument();
    expect(screen.getByText('Se tentar de novo, começa do zero.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('0%')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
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

  it('falhou: Descartar volta para a Biblioteca mesmo se o aviso ao vivo chega antes da resposta', async () => {
    // O servidor avisa `session.deleted` pelo /ws antes de o DELETE responder: a volta para a
    // Biblioteca não pode depender da ordem entre o aviso e a resposta.
    const failed = makeSession({ state: 'failed', code: 'ST-045', title: 'Lua' });
    backend(failed, [makeJob({ state: 'failed' }, failed)]);
    server.use(
      http.delete('*/api/sessions/:id', async () => {
        act(() => {
          FakeWebSocket.latest().receive({ type: 'session.deleted', data: { id: failed.id } });
        });
        await new Promise((resolve) => setTimeout(resolve, 50));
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
    expect(await screen.findByText('ST-045 excluída')).toBeInTheDocument();
  });

  it('falhou: Descartar não pede a música de novo depois de excluir', async () => {
    // Antes de voltar para a Biblioteca, a tela ainda está montada: tirar a sessão do cache ali
    // refazia o GET, que dá 404 (e a tela piscava "não encontrada").
    const failed = makeSession({ state: 'failed', code: 'ST-046', title: 'Time' });
    backend(failed, [makeJob({ state: 'failed' }, failed)]);
    let deleted = false;
    let afterDelete = 0;
    server.use(
      http.get('*/api/sessions/:id', () => {
        if (!deleted) return HttpResponse.json(failed);
        afterDelete += 1;
        return HttpResponse.json(
          { error: { code: 'session_not_found', message: 'Música não encontrada.' } },
          { status: 404 },
        );
      }),
      http.delete('*/api/sessions/:id', async () => {
        deleted = true;
        act(() => {
          FakeWebSocket.latest().receive({ type: 'session.deleted', data: { id: failed.id } });
        });
        await new Promise((resolve) => setTimeout(resolve, 50));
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
    expect(await screen.findByText('ST-046 excluída')).toBeInTheDocument();
    expect(afterDelete).toBe(0);
  });

  it('o ⋯ da tela de acompanhamento só tem Editar artista e título', async () => {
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
    await screen.findByRole('button', { name: 'Cancelar' });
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

  describe('PC: a tela de acompanhamento do PC', () => {
    it('separando: a %, Ver no YouTube, o lápis e Cancelar', async () => {
      const job = makeJob({ progress: 30, eta_s: 40 }, { title: 'Basket Case' });
      const calls = backend(job.session, [job]);
      renderApp(`/sessions/${job.session_id}`, { desktop: true });
      expect(await screen.findByText('30%')).toBeInTheDocument();
      expect(screen.getByText('Falta ~40s')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Ver no YouTube' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Editar artista e título' })).toBeInTheDocument();
      expect(
        screen.getByText('Pode voltar para a Biblioteca: a fila mostra o progresso.'),
      ).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
      await waitFor(() => {
        expect(calls).toContain(`cancel ${job.id}`);
      });
    });

    it('na fila: a posição', async () => {
      const job = makeJob(
        { state: 'queued', stage: null, position: 2, progress: 0 },
        { state: 'queued', title: 'Tom Sawyer' },
      );
      backend(job.session, [job]);
      renderApp(`/sessions/${job.session_id}`, { desktop: true });
      expect(await screen.findByText('2ª na fila')).toBeInTheDocument();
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
    await screen.findByRole('button', { name: 'Cancelar' });
    expect(router.state.location.pathname).toBe(`/sessions/${session.id}`);
    expect(router.state.location.search).toBe('?view=mixagem');
    expect(router.state.historyAction).toBe('REPLACE');
  });
});
