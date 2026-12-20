import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import type {
  Export,
  MixState,
  MixStateIn,
  Section,
  SectionCreate,
  SectionUpdate,
} from '../../api/types';
import { player } from '../../audio/player';
import { stubAudioGlobals } from '../../test/audio';
import {
  makeCloudStatus,
  makeExport,
  makeMix,
  makeSection,
  makeSession,
} from '../../test/fixtures';
import { queryKeys } from '../../app/queryKeys';
import { renderApp, testQueryClient } from '../../test/render';
import { apiError, server } from '../../test/server';
import { setDesktop } from '../../test/media';
import { FakeWebSocket } from '../../test/websocket';

/** Backend falso com o mix, os trechos e os exports guardados entre renders (recarregar a página). */
function fakeBackend(sessionOverrides = {}, initialSections: Section[] = []) {
  const session = makeSession({
    title: 'Do It',
    artist: 'Nelly Furtado',
    code: 'ST-042',
    duration_s: 221,
    metrics: { lufs: -10.6, true_peak_db: 0.9 },
    ...sessionOverrides,
  });
  let mix: MixState = makeMix({ stems: { ...makeMix().stems } });
  mix.stems.drums = { volume: 100, pan: 0, mute: true, solo: false };
  const puts: MixStateIn[] = [];
  const calls: string[] = [];
  let sections = [...initialSections];
  const sectionCalls: { method: string; id?: string; body?: unknown }[] = [];
  let exports: Export[] = [
    makeExport({
      session_id: session.id,
      format: 'wav',
      preset: 'Original',
      file_name: 'Nelly Furtado - Do It (Original).wav',
      created_at: '2026-09-09T10:00:00Z',
    }),
  ];
  server.use(
    http.get('*/api/sessions/:id', () => HttpResponse.json(session)),
    http.get('*/api/sessions/:id/mix', () => HttpResponse.json(mix)),
    http.put('*/api/sessions/:id/mix', async ({ request }) => {
      const body = (await request.json()) as MixStateIn;
      puts.push(body);
      calls.push('put');
      mix = { ...mix, ...body, updated_at: new Date().toISOString() };
      return HttpResponse.json(mix);
    }),
    http.get('*/api/sessions/:id/sections', () => HttpResponse.json({ items: sections })),
    http.post('*/api/sessions/:id/sections', async ({ request }) => {
      const body = (await request.json()) as SectionCreate;
      sectionCalls.push({ method: 'POST', body });
      const created = makeSection(body);
      sections = [...sections, created];
      return HttpResponse.json(created, { status: 201 });
    }),
    http.patch('*/api/sessions/:id/sections/:sectionId', async ({ request, params }) => {
      const body = (await request.json()) as SectionUpdate;
      const id = String(params.sectionId);
      sectionCalls.push({ method: 'PATCH', id, body });
      sections = sections.map((x) => (x.id === id ? { ...x, ...body } : x) as Section);
      return HttpResponse.json(sections.find((x) => x.id === id));
    }),
    http.delete('*/api/sessions/:id/sections/:sectionId', ({ params }) => {
      const id = String(params.sectionId);
      sectionCalls.push({ method: 'DELETE', id });
      sections = sections.filter((x) => x.id !== id);
      return new HttpResponse(null, { status: 204 });
    }),
    http.get('*/api/sessions/:id/peaks/*', () =>
      HttpResponse.json({ duration_s: 221, peaks: [0.2, 0.8, 0.5, 0.3] }),
    ),
    http.get('*/api/sessions/:id/exports', () => HttpResponse.json({ items: exports })),
    http.post('*/api/sessions/:id/exports', async ({ request }) => {
      const body = (await request.json()) as { format: 'wav' | 'mp3' };
      calls.push(`post:${body.format}`);
      const created = makeExport({
        session_id: session.id,
        format: body.format,
        preset: null,
        state: 'queued',
        progress: 0,
        size_bytes: null,
        lufs: null,
        file_name: `Nelly Furtado - Do It.${body.format}`,
      });
      exports = [created, ...exports];
      return HttpResponse.json(created, { status: 201 });
    }),
  );
  /** O servidor grava o export antes de avisar pelo `/ws` (o app refaz a lista ao ficar pronto). */
  const saveExport = (item: Export) => {
    exports = exports.map((e) => (e.id === item.id ? item : e));
  };
  return {
    session,
    puts,
    calls,
    sectionCalls,
    getSections: () => sections,
    getExports: () => exports,
    saveExport,
  };
}

describe('Mixer', () => {
  let audio: ReturnType<typeof stubAudioGlobals>;

  beforeEach(() => {
    audio = stubAudioGlobals();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function openDesktop(path: string) {
    const result = renderApp(path, { desktop: true });
    await screen.findByRole('heading', { name: 'Do It' });
    await waitFor(() => {
      expect(audio.media).toHaveLength(4);
    });
    act(() => {
      audio.load(221);
    });
    await screen.findByRole('radiogroup', { name: 'Presets' });
    return result;
  }

  it('desktop: restaura o mix salvo, mixa, vira Personalizado e salva', async () => {
    const { session, puts } = fakeBackend();
    await openDesktop(`/sessions/${session.id}`);

    expect(screen.getByRole('radio', { name: 'Sem bateria' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    const drums = screen.getByRole('region', { name: 'Bateria' });
    expect(within(drums).getByRole('button', { name: 'Silenciar Bateria' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByText('−10.6')).toBeInTheDocument();
    expect(screen.getByText('ST-042 · 3:41 · criada hoje', { exact: false })).toBeInTheDocument();
    // Salvar preset só com o mix Personalizado (painel).
    expect(screen.getByRole('button', { name: 'Salvar preset' })).toBeDisabled();

    const vocals = screen.getByRole('region', { name: 'Voz' });
    await userEvent.click(within(vocals).getByRole('button', { name: 'Silenciar Voz' }));
    expect(screen.getByText('Personalizado')).toBeInTheDocument();
    expect(
      screen.getAllByRole('radio').every((r) => r.getAttribute('aria-checked') === 'false'),
    ).toBe(true);
    expect(screen.getByRole('button', { name: 'Salvar preset' })).toBeEnabled();
    await waitFor(() => {
      expect(puts).toHaveLength(1);
    });
    expect(puts[0]?.stems.vocals?.mute).toBe(true);

    await userEvent.click(screen.getByRole('radio', { name: 'Original' }));
    expect(within(drums).getByRole('button', { name: 'Silenciar Bateria' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await waitFor(() => {
      expect(puts.at(-1)?.stems.drums?.mute).toBe(false);
    });
  });

  describe('desktop: Treino (#215)', () => {
    const beats = () => {
      server.use(
        http.get('*/api/sessions/:id/beats', () =>
          HttpResponse.json({ times: [0.5, 1, 1.5, 2], phase: 0 }),
        ),
      );
    };
    const engine = () => {
      const current = player.getSnapshot().engine;
      if (!current) throw new Error('sem engine');
      return current;
    };

    it('V abre e fecha a janelinha; [ ] andam 1 BPM e 0 volta ao original', async () => {
      const { session } = fakeBackend({ bpm: 120, bpm_status: 'high' });
      const { router } = await openDesktop(`/sessions/${session.id}`);

      await userEvent.keyboard('v');
      const dialog = await screen.findByRole('dialog', { name: 'Treino' });
      expect(router.state.location.search).toBe('?treino=1');
      // Dentro da janelinha as teclas do Treino continuam valendo.
      await userEvent.keyboard(']]');
      expect(Math.round(engine().speed * 120)).toBe(122);
      // No user-event, `[[` digita um `[` de verdade.
      await userEvent.keyboard('[[');
      expect(Math.round(engine().speed * 120)).toBe(121);
      await userEvent.keyboard('0');
      expect(engine().speed).toBe(1);
      await userEvent.keyboard('v');
      expect(dialog).not.toBeInTheDocument();
      expect(router.state.location.search).toBe('');
      // Fora dela também: [ diminui.
      await userEvent.keyboard('[[');
      expect(Math.round(engine().speed * 120)).toBe(119);
    });

    it('sem BPM medido, [ e ] andam de 5 em 5%', async () => {
      const { session } = fakeBackend({ bpm: null, bpm_status: 'none' });
      await openDesktop(`/sessions/${session.id}`);
      await userEvent.keyboard(']');
      expect(Math.round(engine().speed * 100)).toBe(105);
      await userEvent.keyboard('[[[[');
      expect(Math.round(engine().speed * 100)).toBe(95);
    });

    it('C liga e desliga o clique; a faixa Clique só existe com ele ligado', async () => {
      beats();
      const { session, puts } = fakeBackend({ has_beats: true, bpm: 120, bpm_status: 'high' });
      await openDesktop(`/sessions/${session.id}`);
      expect(screen.queryByRole('region', { name: 'Clique' })).not.toBeInTheDocument();

      await userEvent.keyboard('c');
      const click = await screen.findByRole('region', { name: 'Clique' });
      expect(engine().clickSettings.enabled).toBe(true);
      // Mesmo padrão das stems: volume e mudo (sem pan nem solo), ligados ao mix.
      const volume = within(click).getByRole('slider', { name: 'Volume do clique' });
      expect(volume).toHaveAttribute('aria-valuenow', '70');
      expect(within(click).queryByRole('button', { name: /Solo/ })).not.toBeInTheDocument();
      expect(within(click).getByRole('img', { name: /um traço por compasso/ })).toBeInTheDocument();
      volume.focus();
      await userEvent.keyboard('{PageDown}');
      expect(volume).toHaveAttribute('aria-valuenow', '60');
      await userEvent.click(within(click).getByRole('button', { name: 'Silenciar Clique' }));
      await waitFor(() => {
        expect(puts.at(-1)?.click).toEqual({ volume: 60, mute: true });
      });
      expect(within(click).getByRole('button', { name: 'Silenciar Clique' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );

      // Na janelinha, o apoio do clique manda para a faixa.
      await userEvent.keyboard('v');
      expect(await screen.findByText('Ligado · faixa Clique')).toBeVisible();
      await userEvent.keyboard('c');
      await waitFor(() => {
        expect(screen.queryByRole('region', { name: 'Clique' })).not.toBeInTheDocument();
      });
      expect(engine().clickSettings.enabled).toBe(false);
    });

    it('sem batidas medidas o C não liga o clique', async () => {
      const { session } = fakeBackend({ has_beats: false });
      await openDesktop(`/sessions/${session.id}`);
      await userEvent.keyboard('c');
      expect(engine().clickSettings.enabled).toBe(false);
      expect(screen.queryByRole('region', { name: 'Clique' })).not.toBeInTheDocument();
    });

    it('os atalhos aparecem no rodapé', async () => {
      const { session } = fakeBackend();
      await openDesktop(`/sessions/${session.id}`);
      const footer = screen.getByRole('contentinfo');
      expect(within(footer).getByText('V')).toBeInTheDocument();
      expect(within(footer).getByText('treino', { exact: false })).toBeInTheDocument();
      expect(within(footer).getByText('C')).toBeInTheDocument();
      expect(within(footer).getByText('[ ]')).toBeInTheDocument();
    });
  });

  it('desktop: atalhos tocam, mutam, solam, criam o trecho com A/B e ajustam o loop', async () => {
    const refrao = makeSection({ name: 'Refrão', start_s: 0, end_s: 30 });
    const { session, sectionCalls } = fakeBackend({}, [refrao]);
    await openDesktop(`/sessions/${session.id}`);

    await userEvent.keyboard(' ');
    expect(audio.media.every((el) => !el.paused)).toBe(true);
    expect(screen.getByRole('button', { name: 'Pausar' })).toBeInTheDocument();

    await userEvent.keyboard('1');
    expect(screen.getByRole('button', { name: 'Silenciar Voz' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await userEvent.keyboard('{Shift>}2{/Shift}');
    expect(screen.getByRole('button', { name: 'Solo de Bateria' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // Sem trecho em loop, A grava o começo de um trecho novo e B pede o nome (nada é salvo).
    const seek = (seconds: number) => {
      act(() => {
        player.getSnapshot().engine?.seek(seconds);
      });
    };
    seek(10);
    await userEvent.keyboard('a');
    expect(screen.getByRole('button', { name: /^Cancelar/ })).toBeInTheDocument();
    seek(25);
    await userEvent.keyboard('b');
    const named = await screen.findByRole('dialog', { name: 'Nome do trecho' });
    expect(within(named).getByRole('textbox', { name: 'Nome' })).toHaveValue('Trecho 1');
    // Dentro do diálogo, as teclas são dele: Esc é o Voltar; fora, Esc cancela o rascunho.
    await userEvent.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    await userEvent.keyboard('{Escape}');
    expect(screen.getByText('Rascunho descartado. Nada foi salvo.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Novo trecho' })).toBeInTheDocument();
    expect(sectionCalls).toEqual([]);

    // Ligar o trecho na coluna liga o loop (sem chip no transporte); o A vai para o cursor.
    await userEvent.click(await screen.findByRole('button', { name: /^Refrão, 0:00–0:30[.,]/ }));
    expect(player.getSnapshot().engine?.getLoop()).toEqual({ a: 0, b: 30 });
    expect(screen.queryByText(/Loop · Refrão/)).not.toBeInTheDocument();
    seek(10);
    await userEvent.keyboard('a');
    await waitFor(() => {
      expect(sectionCalls.at(-1)).toEqual({
        method: 'PATCH',
        id: refrao.id,
        body: { start_s: 10, end_s: 30 },
      });
    });
    expect(player.getSnapshot().engine?.getLoop()).toEqual({ a: 10, b: 30 });

    // Nas faixas, o cursor fica preso no loop: clicar fora vai à ponta mais perto.
    const timeline = document.querySelector<HTMLElement>('[class*="timeline"]');
    if (!timeline) throw new Error('sem linha do tempo');
    vi.spyOn(timeline, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 229,
      bottom: 400,
      width: 229,
      height: 400,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    fireEvent.pointerDown(timeline, { clientX: 200, pointerId: 1, button: 0 });
    fireEvent.pointerUp(timeline, { clientX: 200, pointerId: 1 });
    expect(player.getSnapshot().engine?.getPosition()).toBeCloseTo(29.9, 5);
    seek(10);

    // ⇧→ anda 0,1 s e pausa.
    await userEvent.keyboard('{Shift>}{ArrowRight}{/Shift}');
    expect(player.getSnapshot().engine?.getPosition()).toBeCloseTo(10.1, 5);
    expect(audio.media.every((el) => el.paused)).toBe(true);

    // P passa para a próxima das 3 teclas (do Personalizado, a 1ª: Original).
    await userEvent.keyboard('p');
    expect(screen.getByRole('radio', { name: 'Original' })).toHaveAttribute('aria-checked', 'true');
    await userEvent.keyboard('p');
    expect(screen.getByRole('radio', { name: 'Sem voz' })).toHaveAttribute('aria-checked', 'true');

    // L desliga; com o cursor fora, religa o último trecho e desliga de novo. T vai para o começo
    // do seguinte sem loop (o 1º toque, #160); L liga o loop dele (o 2º).
    await userEvent.keyboard('l');
    expect(player.getSnapshot().engine?.getLoop()).toBeNull();
    seek(100);
    await userEvent.keyboard('l');
    expect(player.getSnapshot().engine?.getLoop()).toEqual({ a: 10, b: 30 });
    await userEvent.keyboard('l');
    expect(player.getSnapshot().engine?.getLoop()).toBeNull();
    await userEvent.keyboard('t');
    expect(player.getSnapshot().engine?.getLoop()).toBeNull();
    expect(player.getSnapshot().engine?.getPosition()).toBeCloseTo(10, 5);
    await userEvent.keyboard('l');
    expect(player.getSnapshot().engine?.getLoop()).toEqual({ a: 10, b: 30 });
    await userEvent.keyboard('l');

    // Setas num slider mexem nele, não no tempo.
    const fader = screen.getByRole('slider', { name: 'Volume de Baixo' });
    fader.focus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(fader).toHaveAttribute('aria-valuenow', '99');
  });

  it('desktop: o Esc do Exportar não cancela o rascunho; com os presets, A, B e ⇧→ não fazem nada', async () => {
    const { session, sectionCalls } = fakeBackend();
    await openDesktop(`/sessions/${session.id}`);
    await screen.findByRole('button', { name: 'Novo trecho' });
    const seek = (seconds: number) => {
      act(() => {
        player.getSnapshot().engine?.seek(seconds);
      });
    };
    seek(10);
    await userEvent.keyboard('a');
    expect(screen.getByRole('button', { name: /^Cancelar/ })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Exportar' }));
    expect(screen.getByRole('dialog', { name: 'Exportar mixagem' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Exportar mixagem' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Cancelar/ })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /^Todos · \d+$/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Gerenciar' }));
    await screen.findByRole('complementary', { name: 'Presets' });
    seek(20);
    await userEvent.keyboard('ab{Shift>}{ArrowRight}{/Shift}');
    expect(player.getSnapshot().engine?.getPosition()).toBeCloseTo(20, 5);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(sectionCalls).toEqual([]);
  });

  it('recarregar a página traz o mix salvo', async () => {
    const { session } = fakeBackend();
    const first = await openDesktop(`/sessions/${session.id}`);
    await userEvent.click(screen.getByRole('radio', { name: 'Sem voz' }));
    // Sair da tela salva o pendente na hora.
    first.unmount();
    // O áudio é do player do app: segue vivo depois do unmount e só some ao recarregar a página.
    expect(audio.contexts.some((c) => c.state !== 'closed')).toBe(true);
    player.close();
    expect(audio.contexts.every((c) => c.state === 'closed')).toBe(true);

    audio.media.length = 0;
    await openDesktop(`/sessions/${session.id}`);
    await waitFor(() => {
      expect(screen.getByRole('radio', { name: 'Sem voz' })).toHaveAttribute(
        'aria-checked',
        'true',
      );
    });
  });

  describe('continua tocando fora do mixer', () => {
    async function leaveWhilePlaying() {
      const { session } = fakeBackend();
      const { router } = await openDesktop(`/sessions/${session.id}`);
      expect(screen.queryByRole('region', { name: 'Player' })).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Tocar' }));
      await router.navigate('/');
      return { session, router };
    }

    it('sair do mixer mantém o som e mostra a barrinha com título e artista', async () => {
      await leaveWhilePlaying();
      const bar = await screen.findByRole('region', { name: 'Player' });
      expect(within(bar).getByText('Do It')).toBeInTheDocument();
      expect(within(bar).getByText('Nelly Furtado')).toBeInTheDocument();
      expect(within(bar).getByRole('button', { name: 'Pausar' })).toBeInTheDocument();
      expect(audio.contexts).toHaveLength(1);
      expect(audio.contexts[0]?.state).not.toBe('closed');
      expect(audio.media.every((el) => !el.paused)).toBe(true);
    });

    it('a barrinha pausa e retoma', async () => {
      await leaveWhilePlaying();
      const bar = await screen.findByRole('region', { name: 'Player' });
      await userEvent.click(within(bar).getByRole('button', { name: 'Pausar' }));
      expect(audio.media.every((el) => el.paused)).toBe(true);
      await userEvent.click(within(bar).getByRole('button', { name: 'Tocar' }));
      expect(audio.media.every((el) => !el.paused)).toBe(true);
    });

    it('tocar na barrinha volta ao mixer da sessão, sem recarregar o áudio', async () => {
      const { session, router } = await leaveWhilePlaying();
      const bar = await screen.findByRole('region', { name: 'Player' });
      await userEvent.click(
        within(bar).getByRole('link', { name: 'Abrir mixer: Do It, Nelly Furtado' }),
      );
      expect(router.state.location.pathname).toBe(`/sessions/${session.id}`);
      await screen.findByRole('radiogroup', { name: 'Presets' });
      expect(screen.queryByRole('region', { name: 'Player' })).not.toBeInTheDocument();
      expect(audio.contexts).toHaveLength(1);
      expect(audio.media).toHaveLength(4);
      expect(audio.media.every((el) => !el.paused)).toBe(true);
    });

    it('fechar a barrinha para o som e solta o AudioContext', async () => {
      await leaveWhilePlaying();
      const bar = await screen.findByRole('region', { name: 'Player' });
      await userEvent.click(within(bar).getByRole('button', { name: 'Fechar player' }));
      expect(screen.queryByRole('region', { name: 'Player' })).not.toBeInTheDocument();
      expect(audio.contexts.every((c) => c.state === 'closed')).toBe(true);
    });
  });

  it('desktop: exportar salva o mix antes, mostra o progresso ao vivo e deixa baixar', async () => {
    const { session, calls, getExports, saveExport } = fakeBackend();
    const { router } = await openDesktop(`/sessions/${session.id}`);

    await userEvent.click(screen.getByRole('button', { name: 'Solo de Baixo' }));
    await userEvent.click(screen.getByRole('button', { name: 'Exportar' }));
    expect(router.state.location.search).toBe('?export=1');
    const popover = screen.getByRole('dialog', { name: 'Exportar mixagem' });
    expect(within(popover).getByText('Original · WAV')).toBeInTheDocument();

    await userEvent.click(within(popover).getByRole('button', { name: 'Exportar MP3 320' }));
    await waitFor(() => {
      expect(calls).toContain('post:mp3');
    });
    // O save pendente (solo) foi antes do pedido de export.
    expect(calls.indexOf('put')).toBeLessThan(calls.indexOf('post:mp3'));
    expect(await within(popover).findByText('Na fila…')).toBeInTheDocument();

    const queued = getExports().find((e) => e.format === 'mp3');
    if (!queued) throw new Error('export não criado');
    const created = { ...queued, state: 'running' as const, progress: 64 };
    act(() => {
      FakeWebSocket.latest().receive({ type: 'export.updated', data: { export: created } });
    });
    expect(await within(popover).findByText('Gerando MP3…')).toBeInTheDocument();
    expect(within(popover).getByText('64%')).toBeInTheDocument();

    const done = { ...created, state: 'done' as const, progress: 100, size_bytes: 7_100_000 };
    saveExport(done);
    act(() => {
      FakeWebSocket.latest().receive({ type: 'export.updated', data: { export: done } });
    });
    const link = await within(popover).findByRole('link', {
      name: 'Baixar Nelly Furtado - Do It.mp3',
    });
    expect(link).toHaveAttribute('href', `/api/exports/${created.id}/file`);

    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('desktop: se o save do mix falha, o export não sai com o mix antigo', async () => {
    const { session, calls } = fakeBackend();
    await openDesktop(`/sessions/${session.id}`);
    server.use(http.put('*/api/sessions/:id/mix', () => apiError(503, 'boom', 'Servidor fora.')));

    await userEvent.click(screen.getByRole('button', { name: 'Solo de Baixo' }));
    await userEvent.click(screen.getByRole('button', { name: 'Exportar' }));
    const popover = screen.getByRole('dialog', { name: 'Exportar mixagem' });
    await userEvent.click(within(popover).getByRole('button', { name: 'Exportar MP3 320' }));

    expect(await screen.findByText('Servidor fora.')).toBeInTheDocument();
    expect(calls.some((c) => c.startsWith('post'))).toBe(false);
  });

  async function openPhone(path: string) {
    const result = renderApp(path);
    await screen.findByRole('heading', { name: 'Do It' });
    await waitFor(() => {
      expect(audio.media).toHaveLength(4);
    });
    act(() => {
      audio.load(221);
    });
    await screen.findByRole('radiogroup', { name: 'Presets' });
    return result;
  }

  it('mostra onde a música está e leva ao Armazenamento na nuvem (#174)', async () => {
    server.use(
      http.get('*/api/cloud', () =>
        HttpResponse.json(makeCloudStatus({ state: 'connected', account_email: 'a@b.c' })),
      ),
    );
    const { session } = fakeBackend({ storage: 'uploading' });
    const { router } = await openDesktop(`/sessions/${session.id}`);

    const link = await screen.findByRole('link', {
      name: 'Enviando para o Google Drive. Abrir o armazenamento na nuvem',
    });
    expect(link).toHaveTextContent('Enviando');
    await userEvent.click(link);
    expect(router.state.location.pathname).toBe('/nuvem');
    // No PC abre o painel do Google Drive (#190); ✕ fecha e volta para a música.
    const panel = await screen.findByRole('dialog', { name: 'Armazenamento na nuvem' });
    await userEvent.click(within(panel).getByRole('button', { name: 'Fechar' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/sessions/${session.id}`);
    });
  });

  it('celular: a marca da nuvem é só o ícone, com o texto para leitores de tela (#174)', async () => {
    server.use(
      http.get('*/api/cloud', () => HttpResponse.json(makeCloudStatus({ state: 'connected' }))),
    );
    const { session } = fakeBackend({ storage: 'local' });
    await openPhone(`/sessions/${session.id}`);
    const link = await screen.findByRole('link', {
      name: 'No PC e com cópia conferida no Google Drive. Abrir o armazenamento na nuvem',
    });
    expect(link).toHaveAttribute('href', '/nuvem');
    expect(link).not.toHaveTextContent('Na nuvem');
  });

  it('sem conta na nuvem, o mixer não mostra a marca (#174)', async () => {
    const { session } = fakeBackend({ storage: 'local_only' });
    await openDesktop(`/sessions/${session.id}`);
    expect(screen.queryByRole('link', { name: /Abrir o armazenamento na nuvem/ })).toBeNull();
    expect(screen.queryByText('Só no PC')).toBeNull();
  });

  it('celular: mixer simples com 3 presets, Ir para vazio e transporte, sem faders', async () => {
    const { session, puts } = fakeBackend();
    await openPhone(`/sessions/${session.id}`);

    // Os 3 primeiros presets visíveis; o mix salvo (bateria muda) é o "Sem bateria".
    const keys = screen.getAllByRole('radio');
    expect(keys.map((k) => k.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true']);
    expect(keys[2]).toHaveAccessibleName('Sem bateria');
    expect(screen.queryByText('Personalizado')).not.toBeInTheDocument();
    expect(screen.getByText('Os trechos que você marcar aparecem aqui')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Trechos e loop' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tocar' })).toBeInTheDocument();
    expect(screen.queryByRole('slider')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('navigation', { name: 'Navegação principal' }),
    ).not.toBeInTheDocument();

    // Tocar numa tecla aplica o preset e salva.
    await userEvent.click(screen.getByRole('radio', { name: 'Original' }));
    expect(screen.getByRole('radio', { name: 'Original' })).toHaveAttribute('aria-checked', 'true');
    await waitFor(
      () => {
        expect(puts.at(-1)?.stems.drums?.mute).toBe(false);
      },
      { timeout: 2000 },
    );
  });

  it('celular: no mixer simples não há loop, e arrastar na onda só move o cursor', async () => {
    const { session } = fakeBackend();
    await openPhone(`/sessions/${session.id}`);
    const engine = player.getSnapshot().engine;
    expect(engine?.getLoop()).toBeNull();

    const wave = screen.getByRole('group', {
      name: 'Forma de onda da música: arraste para mover o cursor',
    });
    vi.spyOn(wave, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 200,
      bottom: 52,
      width: 200,
      height: 52,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    // O tempo ocupa a área dos LEDs: 4 px de margem em cada lado (192 px de linha do tempo).
    fireEvent.pointerDown(wave, { clientX: 20, pointerId: 1, button: 0 });
    fireEvent.pointerMove(wave, { clientX: 4 + 0.25 * 192, pointerId: 1 });
    expect(wave.style.getPropertyValue('--progress')).toBe('0.25');
    fireEvent.pointerMove(wave, { clientX: 100, pointerId: 1 });
    fireEvent.pointerUp(wave, { clientX: 100, pointerId: 1 });
    expect(wave.style.getPropertyValue('--progress')).toBe('');
    expect(engine?.getPosition()).toBeCloseTo(110.5, 1);
    expect(engine?.getLoop()).toBeNull();

    // Cancelar o arrasto devolve o cursor e o tempo para a posição real.
    const clock = screen.getByLabelText('Tempo');
    fireEvent.pointerDown(wave, { clientX: 4 + 0.9 * 192, pointerId: 2, button: 0 });
    expect(clock).toHaveTextContent('3:18');
    fireEvent.pointerCancel(wave, { pointerId: 2 });
    expect(clock).toHaveTextContent('1:50');
    expect(engine?.getPosition()).toBeCloseTo(110.5, 1);
  });

  describe('Trechos', () => {
    async function openSections(sessionId: string) {
      const result = renderApp(`/sessions/${sessionId}?view=trechos`);
      await screen.findByRole('heading', { name: 'Trechos' });
      await waitFor(() => {
        expect(audio.media).toHaveLength(4);
      });
      act(() => {
        audio.load(221);
      });
      return result;
    }

    /** O cursor: o seek do engine (como o toque na onda). */
    const setTime = (seconds: number) => {
      act(() => {
        player.getSnapshot().engine?.seek(seconds);
      });
    };

    it('o Ir para mostra os trechos reais e "Trechos e loop" abre a tela', async () => {
      const intro = makeSection({ name: 'Intro', start_s: 0, end_s: 41 });
      const tema = makeSection({ name: 'Tema', start_s: 41, end_s: 130 });
      const { session } = fakeBackend({}, [tema, intro]);
      const { router } = await openPhone(`/sessions/${session.id}`);

      const intoTema = await screen.findByRole('button', { name: 'Ir para Tema, em 0:41' });
      // O cursor está no começo da Intro: o toque nela liga o loop (#160). O destaque vem no
      // próximo quadro (rAF), por isso o findBy.
      expect(
        await screen.findByRole('button', { name: 'Ouvir Intro em loop, em 0:00' }),
      ).toBeInTheDocument();
      await userEvent.click(intoTema);
      expect(player.getSnapshot().engine?.getPosition()).toBeCloseTo(41, 1);
      // O 1º toque só vai para o começo; o 2º liga o loop e o 3º desliga, com o cursor parado.
      expect(player.getSnapshot().engine?.getLoop()).toBeNull();
      await userEvent.click(
        await screen.findByRole('button', { name: 'Ouvir Tema em loop, em 0:41' }),
      );
      expect(player.getSnapshot().engine?.getLoop()).toEqual({ a: 41, b: 130 });
      setTime(60);
      await userEvent.click(
        screen.getByRole('button', { name: 'Desligar o loop de Tema, em 0:41' }),
      );
      expect(player.getSnapshot().engine?.getLoop()).toBeNull();
      expect(player.getSnapshot().engine?.getPosition()).toBeCloseTo(60, 1);

      await userEvent.click(screen.getByRole('button', { name: 'Trechos e loop' }));
      expect(router.state.location.search).toBe('?view=trechos');
      expect(await screen.findByRole('heading', { name: 'Trechos' })).toBeInTheDocument();
      // Numerados pela ordem do tempo; nenhum ativo ao entrar: a música toca inteira.
      const rows = within(screen.getByRole('list', { name: 'Trechos da música' })).getAllByRole(
        'button',
      );
      // O trecho sob o cursor ganha "· agora".
      await waitFor(() => {
        expect(rows.map((r) => r.textContent)).toEqual([
          '1Intro0:00–0:41',
          '2Tema0:41–2:10 · agora',
        ]);
      });
      expect(screen.getByRole('heading', { name: 'Música inteira' })).toBeInTheDocument();
      expect(screen.getByText('sem loop')).toBeInTheDocument();
      expect(screen.getByText(/de novo para ouvi-lo em loop/)).toBeInTheDocument();
    });

    it('Trechos é o mesmo mixer da Mixagem (#247): a tela, o visor, as teclas e o play seguem os mesmos elementos', async () => {
      const intro = makeSection({ name: 'Intro', start_s: 0, end_s: 41 });
      const { session } = fakeBackend({}, [intro]);
      const { router } = await openPhone(`/sessions/${session.id}`);
      const screenEl = () => document.querySelector('[data-view]');
      const root = screenEl();
      const title = screen.getByRole('heading', { name: 'Do It' });
      const keys = screen.getByRole('radiogroup', { name: 'Presets' });
      const wave = screen.getByRole('group', { name: /Forma de onda/ });
      const handle = screen.getByRole('button', { name: /^Treino/ });
      expect(root).toHaveAttribute('data-view', 'mixer');
      expect(root).not.toHaveAttribute('data-compact');
      // Fora dos Trechos, a lista fica montada (para a troca animar), mas escondida e inerte.
      expect(screen.queryByRole('list', { name: 'Trechos da música' })).not.toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: 'Trechos e loop' }));
      expect(router.state.location.search).toBe('?view=trechos');
      await screen.findByRole('list', { name: 'Trechos da música' });
      expect(screenEl()).toBe(root);
      expect(root).toHaveAttribute('data-view', 'trechos');
      expect(root).toHaveAttribute('data-compact');
      expect(screen.getByRole('heading', { name: 'Do It' })).toBe(title);
      expect(screen.getByRole('radiogroup', { name: 'Presets' })).toBe(keys);
      expect(screen.getByRole('group', { name: /Forma de onda/ })).toBe(wave);
      expect(screen.getByRole('button', { name: /^Treino/ })).toBe(handle);
      // O "Ir para" e o "Mais ações" saem; o "Todos · N" (das teclas pequenas) entra, como na Mixagem.
      expect(screen.queryByRole('heading', { name: 'Ir para' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Mais ações' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Todos · 5' })).toBeInTheDocument();
      // O transporte é o fino, na mesma caixa.
      expect(screen.getByRole('button', { name: /^Recuar o cursor 0,1/ })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Voltar 5 segundos' })).not.toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: 'Voltar para o mixer' }));
      await waitFor(() => {
        expect(screen.queryByRole('list', { name: 'Trechos da música' })).not.toBeInTheDocument();
      });
      expect(screenEl()).toBe(root);
      expect(root).toHaveAttribute('data-view', 'mixer');
      expect(screen.getByRole('radiogroup', { name: 'Presets' })).toBe(keys);
      expect(router.state.location.search).toBe('');
    });

    it('tocar duas vezes num trecho liga o loop; Começo aqui, Fim aqui e ±0,1 ajustam e salvam; o loop segue ao voltar', async () => {
      const intro = makeSection({ name: 'Intro', start_s: 0, end_s: 41 });
      const tema = makeSection({ name: 'Tema', start_s: 41, end_s: 130 });
      const { session, sectionCalls } = fakeBackend({}, [intro, tema]);
      const { router } = await openSections(session.id);
      const engine = () => player.getSnapshot().engine;

      const row = await screen.findByRole('button', { name: /^Tema, 0:41–2:10[.,]/ });
      // O 1º toque vai para o começo (e a dica ensina o 2º); o 2º liga o loop (#160).
      await userEvent.click(row);
      expect(engine()?.getLoop()).toBeNull();
      expect(engine()?.getPosition()).toBeCloseTo(41, 1);
      expect(
        screen.getByText('No começo de "Tema". Toque de novo para ouvir em loop.'),
      ).toBeInTheDocument();
      await waitFor(() => {
        expect(row).toHaveTextContent('0:41–2:10 · agora');
      });
      await userEvent.click(row);
      expect(row).toHaveAttribute('aria-pressed', 'true');
      expect(row).toHaveTextContent('0:41–2:10 · loop');
      expect(engine()?.getLoop()).toEqual({ a: 41, b: 130 });
      expect(engine()?.getPosition()).toBeCloseTo(41, 1);
      expect(screen.getByText('Tocando "Tema" em loop.')).toBeInTheDocument();
      expect(screen.getByText('em loop · 89 s')).toBeInTheDocument();

      // Começo aqui: a ponta vai para o cursor (arredondada a 0,1 s).
      setTime(50.04);
      await userEvent.click(
        screen.getByRole('button', { name: 'Gravar o começo de Tema no cursor' }),
      );
      expect(engine()?.getLoop()).toEqual({ a: 50, b: 130 });

      // −0,1 move só o cursor e pausa; Fim aqui grava. Os ajustes viram um PATCH só.
      setTime(120);
      act(() => {
        engine()?.play();
      });
      const minus = screen.getByRole('button', { name: /^Recuar o cursor 0,1 segundo/ });
      await userEvent.click(minus);
      await userEvent.click(minus);
      expect(engine()?.getPosition()).toBeCloseTo(119.8, 5);
      expect(engine()?.state).toBe('paused');
      expect(engine()?.getLoop()).toEqual({ a: 50, b: 130 });
      await userEvent.click(screen.getByRole('button', { name: 'Gravar o fim de Tema no cursor' }));
      expect(engine()?.getLoop()).toEqual({ a: 50, b: 119.8 });
      await waitFor(() => {
        expect(sectionCalls).toEqual([
          { method: 'PATCH', id: tema.id, body: { start_s: 50, end_s: 119.8 } },
        ]);
      });

      // O começo depois do fim leva o trecho inteiro, com a mesma duração.
      setTime(125);
      await userEvent.click(
        screen.getByRole('button', { name: 'Gravar o começo de Tema no cursor' }),
      );
      expect(engine()?.getLoop()).toEqual({ a: 125, b: 194.8 });
      expect(
        screen.getByText(
          'O começo passou do fim: o trecho foi junto, com 69,8 s. Agora grave o fim.',
        ),
      ).toBeInTheDocument();

      // Tocar na onda move só o cursor: o trecho selecionado não muda.
      setTime(10);
      expect(engine()?.getLoop()).toEqual({ a: 125, b: 194.8 });

      // Tocar no ativo desliga o loop; ligado de novo, ele continua ao voltar ao mixer (ADR 0027).
      await userEvent.click(screen.getByRole('button', { name: /^Tema, 2:05–3:14, em loop/ }));
      expect(engine()?.getLoop()).toBeNull();
      // Com o cursor dentro da Intro, um toque só já liga o loop. O rótulo "o cursor" segue a
      // posição do player, que a tela lê no próximo quadro: espera ele chegar.
      await userEvent.click(
        await screen.findByRole('button', { name: /^Intro, 0:00–0:41, o cursor/ }),
      );
      expect(engine()?.getLoop()).toEqual({ a: 0, b: 41 });
      await userEvent.click(screen.getByRole('button', { name: 'Voltar para o mixer' }));
      await waitFor(() => {
        expect(router.state.location.search).toBe('');
      });
      expect(engine()?.getLoop()).toEqual({ a: 0, b: 41 });
    });

    it('cria no cursor com Começo aqui e Fim aqui, com nome; renomeia e exclui', async () => {
      const { session, sectionCalls, getSections } = fakeBackend();
      const { router } = await openSections(session.id);
      const engine = () => player.getSnapshot().engine;
      expect(await screen.findByText(/Nenhum trecho ainda/)).toBeInTheDocument();

      // Novo trecho não grava nada; sem começo, o Fim aqui só avisa.
      setTime(150);
      await userEvent.click(screen.getByRole('button', { name: 'Novo trecho' }));
      expect(screen.getByRole('heading', { name: 'Novo trecho' })).toBeInTheDocument();
      expect(screen.getByText('sem começo ainda')).toBeInTheDocument();
      await userEvent.click(
        screen.getByRole('button', { name: 'Fim aqui: grave o começo primeiro' }),
      );
      expect(screen.getByText(/Grave o começo primeiro/)).toBeInTheDocument();

      await userEvent.click(
        screen.getByRole('button', { name: 'Gravar o começo de um trecho novo no cursor' }),
      );
      const end = () =>
        screen.getByRole('button', { name: 'Gravar o fim do trecho novo no cursor e dar o nome' });
      // Menos de 0,5 s: só avisa.
      setTime(150.3);
      await userEvent.click(end());
      expect(screen.getByText('O trecho precisa ter pelo menos 0,5 s.')).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      // Fim aqui pausa e pede o nome, já com "Trecho 1"; Voltar mantém o rascunho.
      setTime(177);
      act(() => {
        engine()?.play();
      });
      await userEvent.click(end());
      let dialog = await screen.findByRole('dialog', { name: 'Nome do trecho' });
      expect(engine()?.state).toBe('paused');
      expect(router.state.location.search).toBe('?view=trechos&trecho=novo');
      expect(within(dialog).getByText('2:30,0 – 2:57,0 · 27 s')).toBeInTheDocument();
      expect(within(dialog).getByRole('textbox', { name: 'Nome' })).toHaveValue('Trecho 1');
      expect(
        within(dialog).queryByRole('button', { name: 'Excluir trecho' }),
      ).not.toBeInTheDocument();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Voltar' }));
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(screen.getByText(/Ainda não foi salvo/)).toBeInTheDocument();
      expect(sectionCalls).toEqual([]);

      // Salvar trecho cria com o nome digitado, sem ligar o loop.
      await userEvent.click(end());
      dialog = await screen.findByRole('dialog', { name: 'Nome do trecho' });
      const name = within(dialog).getByRole('textbox', { name: 'Nome' });
      await userEvent.clear(name);
      await userEvent.type(name, 'Refrão final');
      expect(within(dialog).getByText('12 de 40')).toBeInTheDocument();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar trecho' }));
      await waitFor(() => {
        expect(sectionCalls).toEqual([
          { method: 'POST', body: { name: 'Refrão final', start_s: 150, end_s: 177 } },
        ]);
      });
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(router.state.location.search).toBe('?view=trechos');
      const created = getSections()[0];
      const row = await screen.findByRole('button', { name: /^Refrão final, 2:30–2:57[.,]/ });
      expect(row).toHaveAttribute('aria-pressed', 'false');
      expect(engine()?.getLoop()).toBeNull();
      expect(
        screen.getByText('"Refrão final" criado. Toque nele para ir até lá e de novo para o loop.'),
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Novo trecho' })).toBeInTheDocument();

      // Renomear pelo lápis (só com o trecho em loop: dois toques, #160).
      await userEvent.click(row);
      await userEvent.click(row);
      await userEvent.click(
        screen.getByRole('button', { name: 'Renomear ou excluir Refrão final' }),
      );
      dialog = await screen.findByRole('dialog', { name: 'Editar trecho' });
      const field = within(dialog).getByRole('textbox', { name: 'Nome' });
      await userEvent.clear(field);
      await userEvent.type(field, 'Solo de piano');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
      expect(screen.getByRole('heading', { name: 'Solo de piano' })).toBeInTheDocument();
      await waitFor(() => {
        expect(sectionCalls.at(-1)).toEqual({
          method: 'PATCH',
          id: created?.id,
          body: { name: 'Solo de piano' },
        });
      });

      // Excluir confirma na linha; o loop do trecho excluído termina.
      await userEvent.click(
        screen.getByRole('button', { name: 'Renomear ou excluir Solo de piano' }),
      );
      const again = await screen.findByRole('dialog', { name: 'Editar trecho' });
      await userEvent.click(within(again).getByRole('button', { name: 'Excluir trecho' }));
      await userEvent.click(within(again).getByRole('button', { name: 'Excluir' }));
      await waitFor(() => {
        expect(sectionCalls.at(-1)).toEqual({ method: 'DELETE', id: created?.id });
      });
      expect(getSections()).toEqual([]);
      expect(engine()?.getLoop()).toBeNull();
      expect(screen.getByText(/Nenhum trecho ainda/)).toBeInTheDocument();
    });

    it('Cancelar descarta o rascunho e volta ao loop de antes; sair dos Trechos também', async () => {
      const tema = makeSection({ name: 'Tema', start_s: 41, end_s: 130 });
      const { session, sectionCalls } = fakeBackend({}, [tema]);
      const { router } = await openSections(session.id);
      const engine = () => player.getSnapshot().engine;

      const tema1 = await screen.findByRole('button', { name: /^Tema, 0:41–2:10[.,]/ });
      await userEvent.click(tema1);
      await userEvent.click(tema1);
      await userEvent.click(screen.getByRole('button', { name: 'Novo trecho' }));
      expect(engine()?.getLoop()).toBeNull();
      expect(screen.getByText('Loop desligado enquanto você cria o trecho.')).toBeInTheDocument();
      setTime(150);
      await userEvent.click(
        screen.getByRole('button', { name: 'Gravar o começo de um trecho novo no cursor' }),
      );
      await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
      expect(screen.getByText('Rascunho descartado. Nada foi salvo.')).toBeInTheDocument();
      expect(engine()?.getLoop()).toEqual({ a: 41, b: 130 });

      // Sair no meio do rascunho: o mesmo, e o loop segue no mixer.
      await userEvent.click(screen.getByRole('button', { name: 'Novo trecho' }));
      expect(engine()?.getLoop()).toBeNull();
      await userEvent.click(screen.getByRole('button', { name: 'Voltar para o mixer' }));
      await waitFor(() => {
        expect(router.state.location.search).toBe('');
      });
      expect(engine()?.getLoop()).toEqual({ a: 41, b: 130 });
      expect(sectionCalls).toEqual([]);
    });

    it('tocar num trecho com o rascunho aberto descarta o rascunho e segue o ciclo (#160)', async () => {
      const tema = makeSection({ name: 'Tema', start_s: 41, end_s: 130 });
      const { session, sectionCalls } = fakeBackend({}, [tema]);
      await openSections(session.id);
      const engine = () => player.getSnapshot().engine;

      const row = await screen.findByRole('button', { name: /^Tema, 0:41–2:10[.,]/ });
      await userEvent.click(screen.getByRole('button', { name: 'Novo trecho' }));
      setTime(150);
      await userEvent.click(
        screen.getByRole('button', { name: 'Gravar o começo de um trecho novo no cursor' }),
      );
      // Fora do Tema: o toque descarta o rascunho e vai para o começo dele, sem loop.
      await userEvent.click(row);
      expect(
        screen.getByText(
          'Rascunho descartado. No começo de "Tema". Toque de novo para ouvir em loop.',
        ),
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Novo trecho' })).toBeInTheDocument();
      expect(engine()?.getLoop()).toBeNull();
      expect(engine()?.getPosition()).toBeCloseTo(41, 1);
      await userEvent.click(row);
      expect(engine()?.getLoop()).toEqual({ a: 41, b: 130 });
      expect(sectionCalls).toEqual([]);
    });

    it('o back do Android fecha o diálogo do trecho sem sair dos Trechos (#109)', async () => {
      const solo = makeSection({ name: 'Solo', start_s: 10, end_s: 20 });
      const { session } = fakeBackend({}, [solo]);
      const { router } = await openSections(session.id);

      const soloRow = await screen.findByRole('button', { name: /^Solo, 0:10–0:20/ });
      await userEvent.click(soloRow);
      await userEvent.click(soloRow);
      await userEvent.click(screen.getByRole('button', { name: 'Renomear ou excluir Solo' }));
      expect(await screen.findByRole('dialog', { name: 'Editar trecho' })).toBeInTheDocument();
      expect(router.state.location.search).toBe('?view=trechos&trecho=1');

      act(() => {
        void router.navigate(-1);
      });
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(screen.getByRole('heading', { name: 'Trechos' })).toBeInTheDocument();
      expect(router.state.location.search).toBe('?view=trechos');
      // O loop continua.
      expect(player.getSnapshot().engine?.getLoop()).toEqual({ a: 10, b: 20 });

      // No nome do trecho novo, o back é o Voltar: o rascunho fica, nada é salvo.
      await userEvent.click(screen.getByRole('button', { name: 'Novo trecho' }));
      setTime(30);
      await userEvent.click(
        screen.getByRole('button', { name: 'Gravar o começo de um trecho novo no cursor' }),
      );
      setTime(40);
      await userEvent.click(
        screen.getByRole('button', { name: 'Gravar o fim do trecho novo no cursor e dar o nome' }),
      );
      expect(await screen.findByRole('dialog', { name: 'Nome do trecho' })).toBeInTheDocument();
      act(() => {
        void router.navigate(-1);
      });
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(router.state.location.search).toBe('?view=trechos');
      expect(screen.getByText(/Ainda não foi salvo/)).toBeInTheDocument();
      // O fim e a duração voltam a seguir o cursor.
      expect(await screen.findByText('não salvo · 10 s')).toBeInTheDocument();
    });

    it('o loop segue no mixer A e na Mixagem: a onda prende o cursor, o Ir para segue o ciclo e sair da música desliga (#139, #160)', async () => {
      const intro = makeSection({ name: 'Intro', start_s: 0, end_s: 41 });
      const tema = makeSection({ name: 'Tema', start_s: 41, end_s: 130 });
      const { session } = fakeBackend({}, [intro, tema]);
      const { router } = await openSections(session.id);
      const engine = () => player.getSnapshot().engine;

      const temaRow = await screen.findByRole('button', { name: /^Tema, 0:41–2:10[.,]/ });
      await userEvent.click(temaRow);
      await userEvent.click(temaRow);
      await userEvent.click(screen.getByRole('button', { name: 'Voltar para o mixer' }));
      const looping = await screen.findByRole('button', {
        name: 'Desligar o loop de Tema, em 0:41',
      });
      expect(looping).toHaveAttribute('aria-pressed', 'true');
      expect(looping).toHaveTextContent('0:41–2:10 · loop');
      expect(screen.queryByText('o loop vai junto')).not.toBeInTheDocument();
      expect(engine()?.getLoop()).toEqual({ a: 41, b: 130 });

      // A onda prende o cursor no loop: fora dele, vai à ponta mais perto e a saída dá o tranco.
      const wave = screen.getByRole('group', {
        name: 'Forma de onda da música: arraste para mover o cursor',
      });
      vi.spyOn(wave, 'getBoundingClientRect').mockReturnValue({
        left: 0,
        top: 0,
        right: 200,
        bottom: 52,
        width: 200,
        height: 52,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });
      const tap = (fraction: number) => {
        const clientX = 4 + fraction * 192;
        fireEvent.pointerDown(wave, { clientX, pointerId: 1, button: 0 });
        fireEvent.pointerUp(wave, { clientX, pointerId: 1 });
      };
      tap(0.9);
      expect(engine()?.getPosition()).toBeCloseTo(129.9, 5);
      expect(looping.className).toMatch(/nudge/);
      tap(0.1);
      expect(engine()?.getPosition()).toBeCloseTo(41, 5);
      tap(0.3);
      expect(engine()?.getPosition()).toBeCloseTo(66.3, 1);

      // Com loop, tocar em outro trecho desliga o loop e vai para o começo dele; o 2º toque liga
      // o loop nele (#160).
      await userEvent.click(screen.getByRole('button', { name: 'Ir para Intro, em 0:00' }));
      expect(engine()?.getLoop()).toBeNull();
      expect(engine()?.getPosition()).toBeCloseTo(0, 5);
      await userEvent.click(
        await screen.findByRole('button', { name: 'Ouvir Intro em loop, em 0:00' }),
      );
      expect(engine()?.getLoop()).toEqual({ a: 0, b: 41 });
      expect(engine()?.getPosition()).toBeCloseTo(0, 5);

      // Na Mixagem, o visor mostra o loop e o Desligar (que dá o tranco ao tocar fora).
      await userEvent.click(screen.getByRole('button', { name: 'Mixagem' }));
      expect(router.state.location.search).toBe('?view=mixagem');
      expect(screen.getByText('Intro · 0:00–0:41')).toBeInTheDocument();
      const off = screen.getByRole('button', { name: 'Desligar o loop de Intro' });
      tap(0.5);
      expect(engine()?.getPosition()).toBeCloseTo(40.9, 5);
      expect(off.className).toMatch(/nudge/);
      await userEvent.click(off);
      expect(engine()?.getLoop()).toBeNull();
      expect(screen.queryByText('Em loop')).not.toBeInTheDocument();

      // O 1º toque só vai para o começo; religado, sair para a Biblioteca desliga o loop.
      await act(async () => {
        await router.navigate(-1);
      });
      await userEvent.click(await screen.findByRole('button', { name: 'Ir para Tema, em 0:41' }));
      expect(engine()?.getLoop()).toBeNull();
      await userEvent.click(screen.getByRole('button', { name: 'Trechos e loop' }));
      // A dica é dos Trechos: o toque no mixer A não deixa uma dica velha lá.
      expect(screen.queryByText(/No começo de "Tema"/)).not.toBeInTheDocument();
      const introRow = await screen.findByRole('button', { name: /^Intro, 0:00–0:41[.,]/ });
      await userEvent.click(introRow);
      await userEvent.click(introRow);
      expect(engine()?.getLoop()).toEqual({ a: 0, b: 41 });
      await act(async () => {
        await router.navigate('/');
      });
      await screen.findByRole('heading', { name: 'Biblioteca' });
      expect(engine()?.getLoop()).toBeNull();
    });

    it('com cache velho, o editor mostra o que o servidor tem (#107)', async () => {
      const atual = makeSection({ name: 'Ponte', start_s: 60, end_s: 80 });
      const { session } = fakeBackend({}, [atual]);
      const client = testQueryClient();
      // Lista de antes, de outra tela ou de outro aparelho: o trecho já foi excluído no servidor.
      client.setQueryData(queryKeys.sections(session.id), [
        makeSection({ name: 'Excluído', start_s: 5, end_s: 9 }),
      ]);
      renderApp(`/sessions/${session.id}?view=trechos`, { client });
      await screen.findByRole('heading', { name: 'Trechos' });

      expect(await screen.findByRole('button', { name: /^Ponte, 1:00–1:20/ })).toBeInTheDocument();
      expect(screen.queryByText('Excluído')).not.toBeInTheDocument();
    });

    it('com o cache fresco (dentro do staleTime), a lista aparece e o Novo trecho habilita (#137)', async () => {
      const ponte = makeSection({ name: 'Ponte', start_s: 60, end_s: 80 });
      const { session } = fakeBackend({}, [ponte]);
      // Como no app (`staleTime` de 30 s): o mixer acabou de buscar os trechos, então o dado está
      // fresco e o TanStack Query não refaz a busca ao montar o editor.
      const client = testQueryClient();
      client.setDefaultOptions({ queries: { retry: false, gcTime: Infinity, staleTime: 30_000 } });
      client.setQueryData(queryKeys.sections(session.id), [ponte]);
      renderApp(`/sessions/${session.id}?view=trechos`, { client });
      await screen.findByRole('heading', { name: 'Trechos' });

      expect(await screen.findByRole('button', { name: /^Ponte, 1:00–1:20/ })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Novo trecho' })).toBeEnabled();
    });

    it('erro ao salvar avisa e volta para o que o servidor tem', async () => {
      const tema = makeSection({ name: 'Tema', start_s: 41, end_s: 130 });
      const { session } = fakeBackend({}, [tema]);
      await openSections(session.id);
      const temaRow = await screen.findByRole('button', { name: /^Tema, 0:41–2:10[.,]/ });
      await userEvent.click(temaRow);
      await userEvent.click(temaRow);
      server.use(
        http.patch('*/api/sessions/:id/sections/:sectionId', () =>
          apiError(422, 'section_out_of_range', 'O trecho passa do fim da música.'),
        ),
      );
      setTime(135);
      await userEvent.click(screen.getByRole('button', { name: 'Gravar o fim de Tema no cursor' }));
      expect(player.getSnapshot().engine?.getLoop()).toEqual({ a: 41, b: 135 });
      expect(await screen.findByText('O trecho passa do fim da música.')).toBeInTheDocument();
      await waitFor(() => {
        expect(player.getSnapshot().engine?.getLoop()).toEqual({ a: 41, b: 130 });
      });
    });
  });

  it('celular: o ⋯ leva ao export e o back volta', async () => {
    const { session } = fakeBackend();
    const { router } = await openPhone(`/sessions/${session.id}`);

    await userEvent.click(screen.getByRole('button', { name: 'Mais ações' }));
    await userEvent.click(screen.getByRole('button', { name: 'Exportar mixagem' }));
    expect(router.state.location.search).toBe('?export=1');
    expect(await screen.findByRole('dialog', { name: 'Exportar mixagem' })).toBeInTheDocument();
    act(() => {
      void router.navigate(-1);
    });
    await waitFor(() => {
      expect(router.state.location.search).toBe('');
    });
  });

  describe('Mixagem', () => {
    async function openMixing(path: string) {
      const result = renderApp(path);
      await screen.findByRole('heading', { name: 'Mixagem' });
      await waitFor(() => {
        expect(audio.media).toHaveLength(4);
      });
      act(() => {
        audio.load(221);
      });
      return result;
    }

    const lane = (name: string) => screen.getByRole('region', { name });

    it('abre pelo link do mixer A, em tela cheia, e o back do Android volta', async () => {
      const { session } = fakeBackend();
      const { router } = await openPhone(`/sessions/${session.id}`);

      await userEvent.click(screen.getByRole('button', { name: 'Mixagem' }));
      expect(router.state.location.search).toBe('?view=mixagem');
      expect(await screen.findByRole('heading', { name: 'Mixagem' })).toBeInTheDocument();
      // É o mixer simples com uma parte trocada (R19): o visor (com a onda) e o transporte grande
      // ficam; os 4 stems entram no lugar do "Ir para". O jsdom não tem layout: as alturas (sem
      // rolagem a 390×844 e 360×690) são conferidas com o Playwright.
      for (const name of ['Voz', 'Bateria', 'Baixo', 'Outros']) {
        expect(within(lane(name)).getByRole('slider', { name: `Volume de ${name}` })).toBeVisible();
      }
      expect(screen.getAllByRole('radio')).toHaveLength(3);
      expect(screen.getByRole('button', { name: 'Tocar' })).toBeInTheDocument();
      expect(screen.getByRole('group', { name: /Forma de onda/ })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Do It' })).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Ir para' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Mais ações' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Todos · 5' })).toBeInTheDocument();
      expect(within(lane('Bateria')).getByText('mudo')).toBeInTheDocument();

      act(() => {
        void router.navigate(-1);
      });
      await waitFor(() => {
        expect(screen.queryByRole('heading', { name: 'Mixagem' })).not.toBeInTheDocument();
      });
      expect(router.state.location.search).toBe('');
      expect(screen.getByRole('heading', { name: 'Ir para' })).toBeInTheDocument();
      expect(screen.queryByRole('slider')).not.toBeInTheDocument();
    });

    it('o ‹ volta para o mixer A, e o ?view=ajustar antigo abre o mixer A', async () => {
      const { session } = fakeBackend();
      const { router } = await openPhone(`/sessions/${session.id}?view=ajustar`);
      expect(screen.queryByRole('heading', { name: 'Mixagem' })).not.toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: 'Mixagem' }));
      await userEvent.click(await screen.findByRole('button', { name: 'Voltar para o mixer' }));
      expect(await screen.findByRole('heading', { name: 'Do It' })).toBeInTheDocument();
      expect(router.state.location.search).toBe('');
    });

    it('mexer vira Personalizado, com a origem tracejada, e libera o Salvar preset', async () => {
      const { session, puts } = fakeBackend();
      const posts: unknown[] = [];
      server.use(
        http.post('*/api/presets', async ({ request }) => {
          const body = (await request.json()) as Record<string, unknown>;
          posts.push(body);
          return HttpResponse.json(
            { id: 'novo', position: 5, mixing_slot: null, ...body },
            { status: 201 },
          );
        }),
      );
      const { router } = await openMixing(`/sessions/${session.id}?view=mixagem`);

      const save = screen.getByRole('button', { name: 'Salvar preset' });
      expect(save).toBeDisabled();
      expect(screen.getByRole('radio', { name: 'Sem bateria' })).toHaveAttribute(
        'aria-checked',
        'true',
      );

      const voice = within(lane('Voz')).getByRole('slider', { name: 'Volume de Voz' });
      voice.focus();
      await userEvent.keyboard('{PageDown}');
      expect(within(lane('Voz')).getByText('90%')).toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('Personalizado');
      const origin = screen.getByRole('radio', { name: 'Sem bateria' });
      expect(origin).toHaveAttribute('aria-checked', 'false');
      expect(origin.className).toMatch(/origin/);
      await waitFor(() => {
        expect(puts.at(-1)?.stems.vocals?.volume).toBe(90);
      });

      expect(save).toBeEnabled();
      await userEvent.click(save);
      // O Salvar preset abre o editor com o mix atual.
      expect(router.state.location.search).toBe('?view=presets&preset=atual');
      expect(await screen.findByRole('heading', { name: 'Novo preset' })).toBeInTheDocument();
      expect(within(lane('Voz')).getByText('90%')).toBeInTheDocument();
      await userEvent.type(screen.getByLabelText(/^Nome/), 'Voz baixa');
      await userEvent.click(screen.getByRole('button', { name: 'Salvar preset' }));
      await waitFor(() => {
        expect(posts).toHaveLength(1);
      });
      expect(posts[0]).toMatchObject({
        name: 'Voz baixa',
        stems: {
          vocals: { volume: 90, pan: 0, mute: false, solo: false },
          drums: { mute: true },
        },
      });
      // Salvou: a lista, com o aviso; o ‹ dela volta para a Mixagem.
      expect(await screen.findByRole('heading', { name: 'Presets' })).toBeInTheDocument();
      expect(router.state.location.search).toBe('?view=presets');
      await userEvent.click(screen.getByRole('button', { name: 'Voltar para a mixagem' }));
      expect(await screen.findByRole('heading', { name: 'Mixagem' })).toBeInTheDocument();
      expect(router.state.location.search).toBe('?view=mixagem');
    });

    describe('faixa do Clique (#214)', () => {
      const beats = () => {
        server.use(
          http.get('*/api/sessions/:id/beats', () =>
            HttpResponse.json({ times: [0.5, 1, 1.5, 2], phase: 0 }),
          ),
        );
      };
      const turnOn = async () => {
        await waitFor(() => {
          expect(player.getSnapshot().engine).not.toBeNull();
        });
        act(() => {
          player.getSnapshot().engine?.setClickEnabled(true);
        });
      };

      it('desligado não há faixa; ligado ela entra no lugar da linha Em loop', async () => {
        beats();
        const { session } = fakeBackend({ has_beats: true });
        await openMixing(`/sessions/${session.id}?view=mixagem`);
        expect(screen.queryByRole('region', { name: 'Clique' })).not.toBeInTheDocument();
        await turnOn();
        const click = await screen.findByRole('region', { name: 'Clique' });
        expect(within(click).getByRole('slider', { name: 'Volume do clique' })).toBeInTheDocument();
        expect(within(click).getByText('70%')).toBeInTheDocument();
        // O clique não é um stem: continuam as 4 faixas de stems, mais a do clique.
        for (const name of ['Voz', 'Bateria', 'Baixo', 'Outros']) expect(lane(name)).toBeVisible();
        expect(screen.queryByRole('button', { name: 'Desligar' })).not.toBeInTheDocument();
      });

      it('sem batidas medidas, ligar não mostra a faixa', async () => {
        const { session } = fakeBackend({ has_beats: false });
        await openMixing(`/sessions/${session.id}?view=mixagem`);
        await turnOn();
        expect(screen.queryByRole('region', { name: 'Clique' })).not.toBeInTheDocument();
      });

      it('volume e mudo vão para o mix salvo e para o preset novo', async () => {
        beats();
        const posts: Record<string, unknown>[] = [];
        server.use(
          http.post('*/api/presets', async ({ request }) => {
            const body = (await request.json()) as Record<string, unknown>;
            posts.push(body);
            return HttpResponse.json(
              { id: 'novo', position: 5, mixing_slot: null, ...body },
              { status: 201 },
            );
          }),
        );
        const { session, puts } = fakeBackend({ has_beats: true });
        await openMixing(`/sessions/${session.id}?view=mixagem`);
        await turnOn();
        const click = await screen.findByRole('region', { name: 'Clique' });
        within(click).getByRole('slider').focus();
        await userEvent.keyboard('{PageDown}');
        expect(within(click).getByText('60%')).toBeInTheDocument();
        await userEvent.click(within(click).getByRole('button', { name: 'Silenciar Clique' }));
        await waitFor(() => {
          expect(puts.at(-1)?.click).toEqual({ volume: 60, mute: true });
        });

        await userEvent.click(screen.getByRole('button', { name: 'Salvar preset' }));
        await userEvent.type(await screen.findByLabelText(/^Nome/), 'Com clique');
        await userEvent.click(screen.getByRole('button', { name: 'Salvar preset' }));
        await waitFor(() => {
          expect(posts).toHaveLength(1);
        });
        expect(posts[0]).toMatchObject({ name: 'Com clique', click: { volume: 60, mute: true } });
      });
    });

    it('M e S numa linha: solo cala as outras faixas', async () => {
      const { session, puts } = fakeBackend();
      await openMixing(`/sessions/${session.id}?view=mixagem`);

      await userEvent.click(within(lane('Baixo')).getByRole('button', { name: 'Solo de Baixo' }));
      await waitFor(() => {
        expect(puts.at(-1)?.stems.bass?.solo).toBe(true);
      });
      expect(within(lane('Voz')).getByText('calado')).toBeInTheDocument();
      expect(within(lane('Baixo')).getByText('100%')).toBeInTheDocument();
      expect(within(lane('Bateria')).getByText('mudo')).toBeInTheDocument();
    });

    it('a gaveta Todos aplica qualquer preset e o back a fecha', async () => {
      const { session, puts } = fakeBackend();
      const { router } = await openMixing(`/sessions/${session.id}?view=mixagem`);

      await userEvent.click(screen.getByRole('button', { name: 'Todos · 5' }));
      expect(router.state.location.search).toBe('?view=mixagem&todos=1');
      const sheet = await screen.findByRole('dialog', { name: 'Todos os presets' });
      const pinned = within(sheet).getByRole('list', { name: 'Na Mixagem' });
      const others = within(sheet).getByRole('list', { name: 'Outros presets' });
      const names = (list: HTMLElement) =>
        within(list)
          .getAllByRole('button')
          .map((b) => b.querySelector('[class*="rowName"]')?.textContent);
      expect(names(pinned)).toEqual(['Original', 'Sem voz', 'Sem bateria']);
      expect(names(others)).toEqual(['Sem baixo', 'Só voz']);
      expect(within(pinned).getByRole('button', { name: /^Sem bateria\s*Ativo$/ })).toHaveAttribute(
        'aria-pressed',
        'true',
      );

      // Um preset fora das teclas: aplica, fecha e aparece como "Ativo: …".
      await userEvent.click(within(others).getByRole('button', { name: 'Só voz' }));
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(router.state.location.search).toBe('?view=mixagem');
      expect(screen.getByRole('status')).toHaveTextContent('Ativo: Só voz');
      expect(within(lane('Baixo')).getByText('mudo')).toBeInTheDocument();
      await waitFor(() => {
        expect(puts.at(-1)?.stems.bass?.mute).toBe(true);
      });

      // Um da Mixagem também.
      await userEvent.click(screen.getByRole('button', { name: 'Todos · 5' }));
      const again = await screen.findByRole('dialog', { name: 'Todos os presets' });
      await userEvent.click(within(again).getByRole('button', { name: 'Original' }));
      await waitFor(() => {
        expect(screen.getByRole('radio', { name: 'Original' })).toHaveAttribute(
          'aria-checked',
          'true',
        );
      });

      // O back do Android fecha a gaveta sem sair da Mixagem.
      await userEvent.click(screen.getByRole('button', { name: 'Todos · 5' }));
      await screen.findByRole('dialog', { name: 'Todos os presets' });
      act(() => {
        void router.navigate(-1);
      });
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(screen.getByRole('heading', { name: 'Mixagem' })).toBeInTheDocument();
    });

    it('sem nenhum preset, a gaveta Todos diz isso em vez de seções vazias', async () => {
      const { session } = fakeBackend();
      server.use(http.get('*/api/presets', () => HttpResponse.json({ items: [] })));
      await openMixing(`/sessions/${session.id}?view=mixagem`);

      expect(screen.getByRole('status')).toHaveTextContent('Personalizado');
      expect(screen.getByRole('button', { name: 'Salvar preset' })).toBeEnabled();
      await userEvent.click(screen.getByRole('button', { name: 'Todos · 0' }));
      const sheet = await screen.findByRole('dialog', { name: 'Todos os presets' });
      expect(within(sheet).getByText('Nenhum preset ainda')).toBeInTheDocument();
      expect(within(sheet).queryByRole('list')).not.toBeInTheDocument();
    });

    it('Gerenciar troca a gaveta pelo gerenciador, e o back volta para a Mixagem', async () => {
      const { session } = fakeBackend();
      const { router } = await openMixing(`/sessions/${session.id}?view=mixagem`);

      await userEvent.click(screen.getByRole('button', { name: 'Todos · 5' }));
      const sheet = await screen.findByRole('dialog', { name: 'Todos os presets' });
      await userEvent.click(within(sheet).getByRole('button', { name: 'Gerenciar' }));
      expect(router.state.location.search).toBe('?view=presets');
      expect(await screen.findByRole('heading', { name: 'Presets' })).toBeInTheDocument();

      act(() => {
        void router.navigate(-1);
      });
      expect(await screen.findByRole('heading', { name: 'Mixagem' })).toBeInTheDocument();
      expect(router.state.location.search).toBe('?view=mixagem');
    });

    it('pan em retrato: a gaveta do pan responde ao toque e ao arrasto (#42)', async () => {
      const { session } = fakeBackend();
      const { router } = await openMixing(`/sessions/${session.id}?view=mixagem`);

      await userEvent.click(
        within(lane('Baixo')).getByRole('button', { name: 'Pan de Baixo: C. Toque para ajustar' }),
      );
      expect(router.state.location.search).toBe('?view=mixagem&pan=bass');
      const sheet = screen.getByRole('dialog', { name: 'Pan de Baixo' });
      const pan = within(sheet).getByRole('slider', { name: 'Pan de Baixo' });
      pan.focus();
      await userEvent.keyboard('{ArrowRight}{ArrowRight}');
      expect(within(sheet).getByText('R2')).toBeInTheDocument();
      vi.spyOn(pan, 'getBoundingClientRect').mockReturnValue({
        left: 0,
        top: 0,
        right: 200,
        bottom: 56,
        width: 200,
        height: 56,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });
      fireEvent.pointerDown(pan, { clientX: 150, pointerId: 1, button: 0 });
      fireEvent.pointerMove(pan, { clientX: 20, pointerId: 1 });
      expect(within(sheet).getByText('L80')).toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('Personalizado');

      await userEvent.click(within(sheet).getByRole('button', { name: 'Centralizar' }));
      expect(within(sheet).getByText('C')).toBeInTheDocument();
      await userEvent.click(within(sheet).getByRole('button', { name: 'Pronto' }));
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(router.state.location.search).toBe('?view=mixagem');
    });
  });

  it('a tela de outra música processando mantém a barrinha e não mexe no player', async () => {
    const { session } = fakeBackend();
    const { router } = await openDesktop(`/sessions/${session.id}`);
    await userEvent.click(screen.getByRole('button', { name: 'Tocar' }));
    setDesktop(false);
    const other = makeSession({ state: 'separating', title: 'Lady Fantasy', progress: 40 });
    server.use(
      http.get('*/api/sessions/:id', ({ params }) =>
        HttpResponse.json(params.id === other.id ? other : session),
      ),
    );
    await act(() => router.navigate(`/sessions/${other.id}`));
    expect(await screen.findByRole('button', { name: 'Cancelar' })).toBeInTheDocument();
    const bar = screen.getByRole('region', { name: 'Player' });
    expect(within(bar).getByText('Do It')).toBeInTheDocument();
    expect(player.getSnapshot().sessionId).toBe(session.id);
    expect(audio.contexts).toHaveLength(1);
    expect(audio.contexts[0]?.state).not.toBe('closed');
    expect(audio.media.every((el) => !el.paused)).toBe(true);

    // Sair da tela de acompanhamento (unmount) também não solta o áudio.
    await act(() => router.navigate('/'));
    await screen.findByRole('heading', { name: 'Biblioteca' });
    expect(audio.contexts[0]?.state).not.toBe('closed');
    expect(audio.media.every((el) => !el.paused)).toBe(true);
  });
  describe('puxador do Treino no celular (#229)', () => {
    const handleName = 'Treino. Tocar ou arrastar para cima abre o painel.';
    const handle = () => screen.getByRole('button', { name: handleName });
    const beats = () => {
      server.use(
        http.get('*/api/sessions/:id/beats', () =>
          HttpResponse.json({ times: [0.5, 1, 1.5, 2], phase: 0 }),
        ),
      );
    };

    async function openAt(path: string, heading: string) {
      const result = renderApp(path);
      await screen.findByRole('heading', { name: heading });
      await waitFor(() => {
        expect(audio.media).toHaveLength(4);
      });
      act(() => {
        audio.load(221);
      });
      return result;
    }

    const screens: [string, string, string][] = [
      ['o mixer', '', 'Do It'],
      ['a Mixagem', '?view=mixagem', 'Mixagem'],
      ['Trechos', '?view=trechos', 'Trechos'],
      ['Presets', '?view=presets', 'Presets'],
    ];

    it.each(screens)('%s tem o puxador, logo acima do transporte', async (_name, query, title) => {
      const { session } = fakeBackend();
      await openAt(`/sessions/${session.id}${query}`, title);
      // Um só (o botão antigo do vão do "Ir para" saiu) e antes do play na ordem da tela.
      expect(screen.getAllByRole('button', { name: handleName })).toHaveLength(1);
      const play = screen.getByRole('button', { name: 'Tocar' });
      expect(
        handle().compareDocumentPosition(play) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(handle()).toHaveAttribute('aria-haspopup', 'dialog');
      expect(handle()).toHaveAttribute('aria-expanded', 'false');
    });

    it.each(screens)('%s: toque abre a gaveta, a alça fecha', async (_name, query, title) => {
      const { session } = fakeBackend();
      const { router } = await openAt(`/sessions/${session.id}${query}`, title);

      await userEvent.click(handle());
      const dialog = await screen.findByRole('dialog', { name: 'Treino' });
      expect(router.state.location.search).toContain('treino=1');
      // A gaveta é uma só, montada no MixerScreen.
      expect(screen.getAllByRole('dialog', { name: 'Treino' })).toHaveLength(1);
      expect(within(dialog).getByRole('heading', { name: 'Treino' })).toBeInTheDocument();

      await userEvent.click(within(dialog).getByRole('button', { name: 'Fechar o painel Treino' }));
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: 'Treino' })).not.toBeInTheDocument();
      });
      expect(router.state.location.search).not.toContain('treino');
    });

    it('o back do Android fecha a gaveta e continua na mesma tela', async () => {
      const { session } = fakeBackend();
      const { router } = await openAt(`/sessions/${session.id}?view=trechos`, 'Trechos');
      await userEvent.click(handle());
      await screen.findByRole('dialog', { name: 'Treino' });
      await act(async () => {
        await router.navigate(-1);
      });
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: 'Treino' })).not.toBeInTheDocument();
      });
      expect(router.state.location.search).toBe('?view=trechos');
    });

    it('?treino=1 abre a gaveta em qualquer tela da música', async () => {
      const { session } = fakeBackend();
      await openAt(`/sessions/${session.id}?view=presets&treino=1`, 'Presets');
      expect(await screen.findByRole('dialog', { name: 'Treino' })).toBeInTheDocument();
      expect(handle()).toHaveAttribute('aria-expanded', 'true');
    });

    it('com o Treino ativo mostra o resumo: velocidade em BPM e Clique', async () => {
      beats();
      const { session } = fakeBackend({ bpm: 120, bpm_status: 'high', has_beats: true });
      await openAt(`/sessions/${session.id}?view=mixagem`, 'Mixagem');
      await waitFor(() => {
        expect(player.getSnapshot().engine).not.toBeNull();
      });
      const engine = player.getSnapshot().engine;
      act(() => {
        engine?.setSpeed(1.1);
      });
      expect(
        await screen.findByRole('button', {
          name: 'Treino: 132 BPM. Tocar ou arrastar para cima abre o painel.',
        }),
      ).toHaveTextContent('132 BPM');
      act(() => {
        engine?.setClickEnabled(true);
      });
      const active = await screen.findByRole('button', {
        name: 'Treino: 132 BPM, Clique. Tocar ou arrastar para cima abre o painel.',
      });
      expect(active).toHaveTextContent('132 BPM · Clique');
    });

    it('subindo aos poucos mostra a faixa da rampa', async () => {
      const { session } = fakeBackend({ bpm: 120, bpm_status: 'high' });
      await openAt(`/sessions/${session.id}?view=trechos`, 'Trechos');
      await waitFor(() => {
        expect(player.getSnapshot().engine).not.toBeNull();
      });
      const engine = player.getSnapshot().engine;
      act(() => {
        engine?.setLoop(0, 20);
        engine?.setSpeed(0.8);
        engine?.setRamp({ bpm: 120, start: 96, step: 5, end: 120 });
      });
      expect(
        await screen.findByRole('button', {
          name: 'Treino: 96 até 120 BPM. Tocar ou arrastar para cima abre o painel.',
        }),
      ).toHaveTextContent('96 → 120 BPM');
    });
  });
});
