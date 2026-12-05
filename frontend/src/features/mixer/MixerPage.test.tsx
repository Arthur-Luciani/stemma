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
import { makeExport, makeMix, makeSection, makeSession } from '../../test/fixtures';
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

  it('desktop: atalhos tocam, mutam, solam e A/B marcam no trecho ativo', async () => {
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

    // Sem trecho ativo, A e B não fazem nada.
    await userEvent.keyboard('a');
    expect(sectionCalls).toEqual([]);

    // Ativar o trecho na coluna liga o loop; o A vai para o cursor (→ → é ±5 s).
    await userEvent.click(await screen.findByRole('button', { name: /^Refrão, 0:00–0:30\./ }));
    expect(player.getSnapshot().engine?.getLoop()).toEqual({ a: 0, b: 30 });
    expect(screen.getByText('Loop · Refrão · 0:00–0:30')).toBeInTheDocument();
    await userEvent.keyboard('{ArrowRight}{ArrowRight}');
    for (const el of audio.media) el.currentTime = 10;
    await userEvent.keyboard('a');
    expect(screen.getByText('A marcado no cursor, em 0:10,0.')).toBeInTheDocument();
    await waitFor(() => {
      expect(sectionCalls.at(-1)).toEqual({
        method: 'PATCH',
        id: refrao.id,
        body: { start_s: 10, end_s: 30 },
      });
    });
    expect(player.getSnapshot().engine?.getLoop()).toEqual({ a: 10, b: 30 });

    // O × do chip desliga o loop.
    await userEvent.click(screen.getByRole('button', { name: 'Desligar loop' }));
    expect(player.getSnapshot().engine?.getLoop()).toBeNull();

    // P passa para a próxima das 3 teclas (do Personalizado, a 1ª: Original).
    await userEvent.keyboard('p');
    expect(screen.getByRole('radio', { name: 'Original' })).toHaveAttribute('aria-checked', 'true');
    await userEvent.keyboard('p');
    expect(screen.getByRole('radio', { name: 'Sem voz' })).toHaveAttribute('aria-checked', 'true');

    // L religa o último trecho (o cursor está fora dele) e desliga de novo; T liga o seguinte.
    for (const el of audio.media) el.currentTime = 100;
    await userEvent.keyboard('l');
    expect(player.getSnapshot().engine?.getLoop()).toEqual({ a: 10, b: 30 });
    await userEvent.keyboard('l');
    expect(player.getSnapshot().engine?.getLoop()).toBeNull();
    await userEvent.keyboard('t');
    expect(player.getSnapshot().engine?.getLoop()).toEqual({ a: 10, b: 30 });
    expect(screen.getByText('Loop · Refrão · 0:10–0:30')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Desligar loop' }));

    // Setas num slider mexem nele, não no tempo.
    const fader = screen.getByRole('slider', { name: 'Volume de Baixo' });
    fader.focus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(fader).toHaveAttribute('aria-valuenow', '99');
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
      expect(screen.getByRole('button', { name: 'Ir para Intro, em 0:00' })).toBeInTheDocument();
      await userEvent.click(intoTema);
      expect(player.getSnapshot().engine?.getPosition()).toBeCloseTo(41, 1);
      // Ir para não liga loop.
      expect(player.getSnapshot().engine?.getLoop()).toBeNull();

      await userEvent.click(screen.getByRole('button', { name: 'Trechos e loop' }));
      expect(router.state.location.search).toBe('?view=trechos');
      expect(await screen.findByRole('heading', { name: 'Trechos' })).toBeInTheDocument();
      // Numerados pela ordem do tempo; nenhum ativo ao entrar: a música toca inteira.
      const rows = within(screen.getByRole('list', { name: 'Trechos da música' })).getAllByRole(
        'button',
      );
      expect(rows.map((r) => r.textContent)).toEqual([
        '1Intro0:00–0:41Tocar',
        '2Tema0:41–2:10Tocar',
      ]);
      expect(screen.getByText(/Sem trecho, a música toca inteira/)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Marcar A no cursor' })).not.toBeInTheDocument();
    });

    it('tocar num trecho liga o loop; Marcar aqui e ±0,1 ajustam e salvam; o loop segue ao voltar', async () => {
      const intro = makeSection({ name: 'Intro', start_s: 0, end_s: 41 });
      const tema = makeSection({ name: 'Tema', start_s: 41, end_s: 130 });
      const { session, sectionCalls } = fakeBackend({}, [intro, tema]);
      const { router } = await openSections(session.id);
      const engine = () => player.getSnapshot().engine;

      const row = await screen.findByRole('button', { name: /^Tema, 0:41–2:10\./ });
      await userEvent.click(row);
      expect(row).toHaveAttribute('aria-pressed', 'true');
      expect(engine()?.getLoop()).toEqual({ a: 41, b: 130 });
      expect(engine()?.getPosition()).toBeCloseTo(41, 1);
      expect(screen.getByText('Tocando "Tema" em loop.')).toBeInTheDocument();

      // Marcar aqui: A vai para o cursor (arredondado a 0,1 s).
      setTime(50.04);
      await userEvent.click(screen.getByRole('button', { name: 'Marcar A no cursor' }));
      expect(screen.getByText('A marcado no cursor, em 0:50,0.')).toBeInTheDocument();
      expect(engine()?.getLoop()).toEqual({ a: 50, b: 130 });

      // ±0,1 no B: três toques viram um PATCH só, com o valor final.
      await userEvent.click(screen.getByRole('button', { name: 'Avançar B 0,1 segundo' }));
      await userEvent.click(screen.getByRole('button', { name: 'Recuar B 0,1 segundo' }));
      await userEvent.click(screen.getByRole('button', { name: 'Recuar B 0,1 segundo' }));
      expect(screen.getByText('2:09,9')).toBeInTheDocument();
      expect(engine()?.getLoop()).toEqual({ a: 50, b: 129.9 });
      await waitFor(() => {
        expect(sectionCalls).toEqual([
          { method: 'PATCH', id: tema.id, body: { start_s: 50, end_s: 129.9 } },
        ]);
      });

      // A depois do B é recusado, sem salvar.
      setTime(129.8);
      await userEvent.click(screen.getByRole('button', { name: 'Marcar A no cursor' }));
      expect(screen.getByText('O A precisa ficar antes do B (2:09,9).')).toBeInTheDocument();
      expect(engine()?.getLoop()).toEqual({ a: 50, b: 129.9 });

      // Tocar no mapa fora de todo trecho termina o loop.
      const map = screen.getByRole('button', { name: 'Mapa da música: toque para ir a um trecho' });
      vi.spyOn(map, 'getBoundingClientRect').mockReturnValue({
        left: 0,
        top: 0,
        right: 221,
        bottom: 44,
        width: 221,
        height: 44,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });
      fireEvent.click(map, { clientX: 200, detail: 1 });
      expect(engine()?.getLoop()).toBeNull();
      expect(engine()?.getPosition()).toBeCloseTo(200, 0);
      await userEvent.click(screen.getByRole('button', { name: /^Tema, 0:50–2:09\./ }));
      expect(engine()?.getLoop()).toEqual({ a: 50, b: 129.9 });

      // Tocar no ativo desliga o loop; ligado de novo, ele continua ao voltar ao mixer (ADR 0027).
      await userEvent.click(
        screen.getByRole('button', { name: /^Tema, 0:50–2:09, tocando em loop/ }),
      );
      expect(engine()?.getLoop()).toBeNull();
      await userEvent.click(screen.getByRole('button', { name: /^Intro, 0:00–0:41\./ }));
      expect(engine()?.getLoop()).toEqual({ a: 0, b: 41 });
      await userEvent.click(screen.getByRole('button', { name: 'Voltar para o mixer' }));
      await waitFor(() => {
        expect(router.state.location.search).toBe('');
      });
      expect(engine()?.getLoop()).toEqual({ a: 0, b: 41 });
      expect(
        await screen.findByRole('button', { name: 'Ir para Tema, em 0:50' }),
      ).toBeInTheDocument();
    });

    it('cria no cursor, renomeia e exclui um trecho', async () => {
      const { session, sectionCalls, getSections } = fakeBackend();
      await openSections(session.id);
      const engine = () => player.getSnapshot().engine;
      expect(await screen.findByText(/Nenhum trecho ainda/)).toBeInTheDocument();

      setTime(200);
      await userEvent.click(screen.getByRole('button', { name: 'Novo trecho' }));
      await waitFor(() => {
        expect(sectionCalls).toEqual([
          { method: 'POST', body: { name: 'Trecho 1', start_s: 200, end_s: 210 } },
        ]);
      });
      const created = getSections()[0];
      expect(
        await screen.findByRole('button', { name: /^Trecho 1, 3:20–3:30, tocando em loop/ }),
      ).toHaveAttribute('aria-pressed', 'true');
      expect(engine()?.getLoop()).toEqual({ a: 200, b: 210 });

      // Renomear pelo lápis.
      await userEvent.click(screen.getByRole('button', { name: 'Renomear ou excluir Trecho 1' }));
      const dialog = await screen.findByRole('dialog', { name: 'Trecho' });
      const name = within(dialog).getByRole('textbox', { name: 'Nome' });
      await userEvent.clear(name);
      await userEvent.type(name, 'Solo de piano');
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
      const again = await screen.findByRole('dialog', { name: 'Trecho' });
      await userEvent.click(within(again).getByRole('button', { name: 'Excluir trecho' }));
      await userEvent.click(within(again).getByRole('button', { name: 'Excluir' }));
      await waitFor(() => {
        expect(sectionCalls.at(-1)).toEqual({ method: 'DELETE', id: created?.id });
      });
      expect(getSections()).toEqual([]);
      expect(engine()?.getLoop()).toBeNull();
      expect(screen.getByText(/Nenhum trecho ainda/)).toBeInTheDocument();

      // Depois de excluir, o nome padrão volta ao menor número livre.
      await userEvent.click(screen.getByRole('button', { name: 'Novo trecho' }));
      await waitFor(() => {
        expect(sectionCalls.at(-1)).toMatchObject({ method: 'POST', body: { name: 'Trecho 1' } });
      });
    });

    it('o back do Android fecha o diálogo do trecho sem sair dos Trechos (#109)', async () => {
      const solo = makeSection({ name: 'Solo', start_s: 10, end_s: 20 });
      const { session } = fakeBackend({}, [solo]);
      const { router } = await openSections(session.id);

      await userEvent.click(await screen.findByRole('button', { name: /^Solo, 0:10–0:20/ }));
      await userEvent.click(screen.getByRole('button', { name: 'Renomear ou excluir Solo' }));
      expect(await screen.findByRole('dialog', { name: 'Trecho' })).toBeInTheDocument();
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
      await userEvent.click(await screen.findByRole('button', { name: /^Tema, 0:41–2:10\./ }));
      server.use(
        http.patch('*/api/sessions/:id/sections/:sectionId', () =>
          apiError(422, 'section_out_of_range', 'O trecho passa do fim da música.'),
        ),
      );
      await userEvent.click(screen.getByRole('button', { name: 'Avançar B 0,1 segundo' }));
      expect(screen.getByText('2:10,1')).toBeInTheDocument();
      expect(await screen.findByText('O trecho passa do fim da música.')).toBeInTheDocument();
      await waitFor(() => {
        expect(screen.getByText('2:10,0')).toBeInTheDocument();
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
});
