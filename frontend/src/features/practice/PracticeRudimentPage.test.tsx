import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { http, HttpResponse } from 'msw';

import { stubAudioGlobals } from '../../test/audio';
import { makeAttempt, makeRudiments } from '../../test/fixtures';
import { stubMic } from '../../test/mic';
import { connectDrum, FakeDrum, stubBluetooth } from '../../test/midi';
import { renderApp } from '../../test/render';
import { apiError, server } from '../../test/server';
import {
  readPracticeSettings,
  savePracticeLatency,
  savePracticeMic,
  updatePracticeSettings,
} from './settings';
import { drumSetup } from '../../practice/DrumSetup';
import { micPort } from '../../practice/ports/mic';

const visor = (name: RegExp) => screen.getByRole('button', { name });

describe('tela de praticar (#292)', () => {
  it('abre pela lista, com o rudimento, o andamento e a sequência em letras grandes', async () => {
    const { router } = renderApp('/pratica');
    await userEvent.click(await screen.findByRole('link', { name: /^Single Paradiddle\s?nunca/ }));
    expect(await screen.findByRole('heading', { name: 'Single Paradiddle' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/pratica/16');
    expect(screen.getByText('Diddles · nº 16 · nunca tocado')).toBeInTheDocument();
    expect(visor(/Andamento em destaque/)).toBeInTheDocument();
    expect(screen.getByText('sem limpa ainda')).toBeInTheDocument();
    expect(
      screen.getByRole('img', {
        name: 'Sequência R L R R L R L L em 4 compassos, acentos em caixa cheia',
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tocar' })).toBeEnabled();
    // O ‹ volta para a lista.
    await userEvent.click(screen.getByRole('button', { name: 'Voltar aos rudimentos' }));
    expect(await screen.findByRole('searchbox', { name: 'Buscar rudimento' })).toBeInTheDocument();
  });

  it('as teclas e o −/+ mudam o andamento, guardado na URL', async () => {
    const { router } = renderApp('/pratica/16');
    await screen.findByRole('heading', { name: 'Single Paradiddle' });
    await userEvent.click(screen.getByRole('button', { name: /Subir/ }));
    expect(router.state.location.search).toBe('?bpm=66');
    expect(screen.getByRole('button', { name: /Subir/ })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Diminuir 1 BPM' }));
    expect(router.state.location.search).toBe('?bpm=65');
    expect(router.state.historyAction).toBe('REPLACE');
    await userEvent.click(screen.getByRole('button', { name: /Devagar/ }));
    expect(router.state.location.search).toBe('?bpm=56');
  });

  it('o andamento da URL vale ao abrir (o Continuar), dentro de 40 a 160', async () => {
    renderApp('/pratica/16?bpm=300');
    await screen.findByRole('heading', { name: 'Single Paradiddle' });
    expect(
      within(visor(/Andamento em destaque/).parentElement as HTMLElement).getByText('160'),
    ).toBeInTheDocument();
  });

  it('tocar no visor troca para a duração; a mudança vale só nesta até guardar como padrão', async () => {
    renderApp('/pratica/16');
    await screen.findByRole('heading', { name: 'Single Paradiddle' });
    await userEvent.click(visor(/Andamento em destaque/));
    expect(visor(/Duração em destaque/)).toBeInTheDocument();
    // 4 compassos é o padrão e já está escolhido.
    expect(screen.getByRole('button', { name: /padrão/ })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: /^8/ }));
    expect(screen.getByText('Duração só nesta vez. Padrão: 4 compassos')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /em 8 compassos/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(screen.queryByText(/Duração só nesta vez/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Mais 1 compasso' }));
    await userEvent.click(screen.getByRole('button', { name: 'Guardar como padrão' }));
    expect(readPracticeSettings().duration).toMatchObject({ mode: 'bars', bars: 5 });
    // Contar por tempo: a unidade troca e o visor mostra os minutos.
    await userEvent.click(screen.getByRole('button', { name: /trocar para tempo/ }));
    expect(screen.getByRole('button', { name: /^1:00/ })).toBeInTheDocument();
  });

  it('os Ajustes: a entrada, com o que cada uma mede; o back fecha', async () => {
    await connectDrum();
    const { router } = renderApp('/pratica/16');
    await screen.findByRole('heading', { name: 'Single Paradiddle' });
    await userEvent.click(
      await screen.findByRole('button', { name: /MIDI · TD-07\s?mede tempo, força e pad/ }),
    );
    const sheet = await screen.findByRole('dialog', { name: 'Ajustes' });
    expect(within(sheet).getByRole('radio', { name: /MIDI\s?Conectada: TD-07/ })).toBeChecked();
    expect(router.state.location.search).toBe('?ajustes=1');
    const table = within(sheet).getByRole('table', { name: 'O que cada entrada mede' });
    expect(within(table).getByRole('columnheader', { name: 'MIDI' })).toHaveAttribute(
      'aria-current',
      'true',
    );
    const accent = within(table).getByRole('row', { name: /Acento/ });
    expect(accent).toHaveTextContent('pela força da batida');
    expect(accent).toHaveTextContent('estimado pelo volume');
    expect(within(table).getByRole('row', { name: /Onde bateu/ })).toHaveTextContent('não medido');
    expect(within(table).getByRole('row', { name: /Mão/ })).toHaveTextContent(
      'não medidonão medido',
    );

    await userEvent.click(within(sheet).getByRole('radio', { name: /Microfone/ }));
    expect(within(sheet).getByRole('radio', { name: /Microfone/ })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(within(table).getByRole('columnheader', { name: 'Microfone' })).toHaveAttribute(
      'aria-current',
      'true',
    );
    expect(readPracticeSettings().input).toBe('microphone');

    await router.navigate(-1);
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Ajustes' })).not.toBeInTheDocument();
    });
    // Sem microfone no navegador (o jsdom), a entrada diz por quê.
    expect(
      screen.getByRole('button', { name: /^Microfone\s?este navegador não grava áudio/ }),
    ).toBeInTheDocument();
  });

  it('o Clique liga e desliga, e fica guardado', async () => {
    renderApp('/pratica/16');
    await screen.findByRole('heading', { name: 'Single Paradiddle' });
    const click = screen.getByRole('button', { name: 'Clique' });
    expect(click).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(click);
    expect(click).toHaveAttribute('aria-pressed', 'false');
    expect(readPracticeSettings().click).toBe(false);
  });

  describe('tocando', () => {
    // Relógio falso que também anda sozinho: a bateria toca pelo `performance.now()`.
    beforeEach(() => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
    });
    afterEach(() => {
      vi.useRealTimers();
    });
    const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

    /** O PC guarda a tentativa; devolve os corpos que recebeu. */
    function acceptAttempts() {
      const posted: { sent: unknown[]; hits: { midi?: string }[] }[] = [];
      server.use(
        http.post('*/api/practice/attempts', async ({ request }) => {
          posted.push((await request.json()) as (typeof posted)[number]);
          return HttpResponse.json(makeAttempt('escapes'), { status: 201 });
        }),
      );
      return posted;
    }

    /** A tela aberta a 60 BPM, com a bateria conectada e preparada. */
    async function openWithDrum() {
      const drum = await connectDrum();
      const app = renderApp('/pratica/16?bpm=60');
      await screen.findByText('MIDI · TD-07');
      await waitFor(() => {
        expect(drumSetup.state.kind).toBe('ready');
      });
      return { drum, ...app };
    }

    it('Tocar: contagem, tocando com a folha acesa e Parar e ver (#293)', async () => {
      const posted = acceptAttempts();
      const { contexts } = stubAudioGlobals();
      const { drum, router } = await openWithDrum();
      await userEvent.click(screen.getByRole('button', { name: 'Tocar' }));
      // Contagem: sem o ‹, a faixa conta 1 2 3 4 e diz com que mão começa.
      expect(screen.getByText('Contagem')).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Voltar aos rudimentos' }),
      ).not.toBeInTheDocument();
      expect(screen.getByText('contando')).toBeInTheDocument();
      expect(screen.getByText('Começa com a direita, acentuada')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Cancelar' })).toBeInTheDocument();
      expect(screen.getByText('ouvindo')).toBeInTheDocument();
      // Quem toca é a bateria: o celular não abre o áudio.
      await waitFor(() => {
        expect(drum.received.length).toBeGreaterThan(0);
      });
      expect(contexts).toHaveLength(0);

      // 3 s depois do primeiro tempo (60 BPM, semicolcheias): compasso 1, tempo 4, nota 13.
      await advance(4000 + 3000);
      expect(screen.getByText('Tocando')).toBeInTheDocument();
      expect(screen.getByText('Compasso 1 de 4')).toBeInTheDocument();
      await waitFor(() => {
        expect(document.querySelector('[data-k="12"]')).toHaveAttribute('data-state', 'now');
      });
      expect(document.querySelector('[data-k="11"]')).toHaveAttribute('data-state', 'past');
      expect(document.querySelector('[data-b="3"]')).toHaveAttribute('data-state', 'now');

      // Duas batidas na bateria.
      drum.hit(38, 110, performance.now());
      drum.hit(38, 60, performance.now());

      await userEvent.click(screen.getByRole('button', { name: 'Parar e ver' }));
      // Guardada, abre o resultado (#296) com o que o PC devolveu.
      expect(await screen.findByText('Não limpa')).toBeInTheDocument();
      expect(router.state.location.pathname).toBe(
        `/pratica/16/tentativas/${makeAttempt('escapes').id}`,
      );
      // O bruto vai para o PC (#333): o que a bateria tocou e as batidas em bytes.
      expect(posted).toHaveLength(1);
      expect(posted[0]).toMatchObject({
        plan_id: expect.any(String) as string,
        input: 'midi',
        output: 'drum_midi',
        profile: 'td07',
      });
      expect(posted[0]?.sent.length).toBe(drum.received.length);
      expect(posted[0]?.hits.map((h) => h.midi)).toEqual(['99 26 6E', '99 26 3C']);
      // O back volta para a tela de praticar, no mesmo andamento.
      await userEvent.click(screen.getByRole('button', { name: 'Voltar a praticar' }));
      expect(await screen.findByRole('button', { name: 'Tocar' })).toBeInTheDocument();
      expect(router.state.location.search).toBe('?bpm=60');
    });

    it('sem batida nenhuma, nada vai para o PC', async () => {
      const posted = acceptAttempts();
      await openWithDrum();
      await userEvent.click(screen.getByRole('button', { name: 'Tocar' }));
      await advance(4000 + 3000);
      await userEvent.click(screen.getByRole('button', { name: 'Parar e ver' }));
      expect(
        await screen.findByText('Nenhuma batida chegou. Nada foi guardado.'),
      ).toBeInTheDocument();
      expect(posted).toHaveLength(0);
    });

    it('o erro do PC aparece no lugar da linha do fim', async () => {
      server.use(
        http.post('*/api/practice/attempts', () =>
          apiError(422, 'practice_attempt_too_short', 'Tentativa curta demais para medir.'),
        ),
      );
      const { drum } = await openWithDrum();
      await userEvent.click(screen.getByRole('button', { name: 'Tocar' }));
      await advance(4000 + 3000);
      drum.hit(38, 100, performance.now());
      await userEvent.click(screen.getByRole('button', { name: 'Parar e ver' }));
      expect(await screen.findByText('Tentativa curta demais para medir.')).toBeInTheDocument();
    });

    it('sem o PC no ar a tentativa não começa, e a tela diz por quê', async () => {
      server.use(http.post('*/api/practice/plans', () => HttpResponse.error()));
      const { drum } = await openWithDrum();
      await userEvent.click(screen.getByRole('button', { name: 'Tocar' }));
      expect(await screen.findByText(/^Sem conexão com o PC/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Tocar' })).toBeEnabled();
      expect(drum.received).toEqual([]);
    });
  });

  it('com o microfone, o som sai pelo alto-falante do celular', async () => {
    stubMic();
    updatePracticeSettings({ input: 'microphone' });
    const asked: unknown[] = [];
    server.events.on('request:start', ({ request }) => {
      if (request.url.endsWith('/api/practice/plans'))
        void request
          .clone()
          .json()
          .then((b) => asked.push(b));
    });
    const { contexts } = stubAudioGlobals();
    renderApp('/pratica/16');
    await screen.findByRole('heading', { name: 'Single Paradiddle' });
    await userEvent.click(screen.getByRole('button', { name: 'Tocar' }));
    // O áudio abre no toque: depois dele, o navegador não deixaria soar.
    expect(contexts[0]?.state).toBe('running');
    await waitFor(() => {
      expect(contexts[0]?.bursts.length).toBeGreaterThan(0);
    });
    expect(asked).toEqual([{ rudiment: 16, bpm: 60, bars: 4, output: 'speaker' }]);
    expect(screen.getByText('sem o microfone calibrado, nada é medido')).toBeInTheDocument();
    server.events.removeAllListeners();
  });

  it('o cabeçalho e o andamento partem do BPM limpo guardado (#295)', async () => {
    server.use(
      http.get('*/api/practice/rudiments', () =>
        HttpResponse.json({
          items: makeRudiments({
            16: {
              attempts: 3,
              clean_bpm: 84,
              first_clean: { bpm: 80, at: '2026-12-01T22:00:00Z' },
            },
          }),
        }),
      ),
    );
    renderApp('/pratica/16');
    await screen.findByRole('heading', { name: 'Single Paradiddle' });
    expect(screen.getByText('Diddles · nº 16 · limpo 84')).toBeInTheDocument();
    expect(
      within(visor(/Andamento em destaque/).parentElement as HTMLElement).getByText('84'),
    ).toBeInTheDocument();
  });

  it('Cancelar na contagem volta sem tentativa', async () => {
    stubMic();
    updatePracticeSettings({ input: 'microphone' });
    const { contexts } = stubAudioGlobals();
    renderApp('/pratica/16');
    await screen.findByRole('heading', { name: 'Single Paradiddle' });
    await userEvent.click(screen.getByRole('button', { name: 'Tocar' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByRole('button', { name: 'Tocar' })).toBeInTheDocument();
    expect(screen.queryByText(/Tentativa/)).not.toBeInTheDocument();
    expect(contexts[0]?.state).toBe('closed');
  });

  it('rudimento que não existe', async () => {
    renderApp('/pratica/99');
    expect(await screen.findByText('Esse rudimento não está na lista dos 40.')).toBeInTheDocument();
  });
});

describe('a bateria MIDI na tela de praticar (#294)', () => {
  it('sem Bluetooth no navegador, a entrada e os Ajustes dizem o que fazer', async () => {
    renderApp('/pratica/16');
    await screen.findByRole('heading', { name: 'Single Paradiddle' });
    await userEvent.click(
      screen.getByRole('button', { name: /^MIDI\s?este navegador não conecta a bateria/ }),
    );
    const sheet = await screen.findByRole('dialog', { name: 'Ajustes' });
    expect(
      within(sheet).getByText(
        'Este navegador não conecta pelo Bluetooth. Abra o Stemma no Chrome do celular.',
      ),
    ).toBeInTheDocument();
    expect(within(sheet).getByText('Conecte a bateria para calibrar.')).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Calibrar' })).toBeDisabled();
    expect(
      within(sheet).queryByRole('button', { name: 'Conectar pelo Bluetooth' }),
    ).not.toBeInTheDocument();
  });

  it('conecta pelos Ajustes, e a tela percebe quando a bateria cai', async () => {
    const drum = new FakeDrum('TD-07 MIDI');
    stubBluetooth(drum);
    renderApp('/pratica/16?ajustes=1');
    const sheet = await screen.findByRole('dialog', { name: 'Ajustes' });
    await userEvent.click(within(sheet).getByRole('button', { name: 'Conectar pelo Bluetooth' }));
    expect(
      await within(sheet).findByText('Conectada: TD-07 MIDI, pelo Bluetooth.'),
    ).toBeInTheDocument();
    expect(
      within(sheet).queryByRole('button', { name: 'Conectar pelo Bluetooth' }),
    ).not.toBeInTheDocument();
    act(() => {
      drum.drop();
    });
    expect(within(sheet).getByText(/^Nenhuma bateria conectada/)).toBeInTheDocument();
  });

  it('sem bateria não toca, e a tela diz o que fazer', async () => {
    const { contexts } = stubAudioGlobals();
    renderApp('/pratica/16');
    await screen.findByRole('heading', { name: 'Single Paradiddle' });
    await userEvent.click(screen.getByRole('button', { name: 'Tocar' }));
    expect(
      screen.getByText(
        'Conecte a bateria nos Ajustes para tocar. Com o pad, escolha o microfone na entrada.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('Contagem')).not.toBeInTheDocument();
    expect(contexts).toHaveLength(0);
  });

  it.each([
    ['desconhecida', { status: 200, body: {} }, /^O app ainda não conhece esta bateria/],
    [
      'que não ficou pronta',
      { status: 409, body: { error: { code: 'x', message: 'A bateria não respondeu.' } } },
      'A bateria não respondeu.',
    ],
  ])('com uma bateria %s, não toca e diz por quê', async (_, { status, body }, text) => {
    server.use(
      http.post('*/api/practice/drums/setup', () =>
        HttpResponse.json(
          {
            send: [],
            await_replies: 0,
            timeout_ms: 0,
            wait_ms: 0,
            restore: [],
            done: true,
            ...body,
          },
          { status },
        ),
      ),
    );
    const drum = await connectDrum();
    renderApp('/pratica/16');
    await screen.findByText('MIDI · TD-07');
    await waitFor(() => {
      expect(['ready', 'failed']).toContain(drumSetup.state.kind);
    });
    await userEvent.click(screen.getByRole('button', { name: 'Tocar' }));
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(drum.received).toEqual([]);
  });

  it('com a bateria conectada, mostra o estado e a latência guardada', async () => {
    await connectDrum();
    savePracticeLatency('midi', { ms: 28, spread: 4.5, at: '2026-12-19T15:00:00-03:00' });
    renderApp('/pratica/16?ajustes=1');
    const sheet = await screen.findByRole('dialog', { name: 'Ajustes' });
    expect(await within(sheet).findByText('Conectada: TD-07, pelo Bluetooth.')).toBeInTheDocument();
    expect(
      within(sheet).getByText('28 ms, variando ±4,5 ms · medido em 19/12'),
    ).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Calibrar de novo' })).toBeEnabled();
  });

  it('não há mais saída do som a escolher (#333)', async () => {
    await connectDrum();
    renderApp('/pratica/16?ajustes=1');
    const sheet = await screen.findByRole('dialog', { name: 'Ajustes' });
    expect(within(sheet).queryByText('Saída do som')).not.toBeInTheDocument();
    expect(within(sheet).queryByRole('button', { name: 'Bluetooth' })).not.toBeInTheDocument();
  });

  it('Calibrar toca a contagem e pode ser cancelado', async () => {
    await connectDrum();
    const { contexts } = stubAudioGlobals();
    renderApp('/pratica/16?ajustes=1');
    const sheet = await screen.findByRole('dialog', { name: 'Ajustes' });
    const calibrate = await within(sheet).findByRole('button', { name: 'Calibrar' });
    await waitFor(() => {
      expect(calibrate).toBeEnabled();
    });
    await userEvent.click(calibrate);
    expect(await within(sheet).findByText('Contagem: 1 de 4')).toBeInTheDocument();
    expect(contexts[0]?.state).toBe('running');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Cancelar' }));
    expect(await within(sheet).findByRole('button', { name: 'Calibrar' })).toBeEnabled();
    expect(contexts[0]?.state).toBe('closed');
  });
});

describe('o microfone na tela de praticar (#298)', () => {
  const profile = {
    latency: 548,
    spread: 0.4,
    click: -12,
    tap: -20,
    leak: {
      click: [-30],
      strongClick: [-30],
      tap: [-30],
      accent: [-25],
      grace: [-40],
    },
  };

  it('pede o microfone só com a entrada no microfone', async () => {
    const mic = stubMic();
    renderApp('/pratica/16');
    await screen.findByRole('heading', { name: 'Single Paradiddle' });
    expect(mic.getUserMedia).not.toHaveBeenCalled();
    updatePracticeSettings({ input: 'microphone' });
    await waitFor(() => {
      expect(mic.getUserMedia).toHaveBeenCalledTimes(1);
    });
    expect(mic.getUserMedia.mock.calls[0]?.[0]).toMatchObject({
      audio: { echoCancellation: false, autoGainControl: false, noiseSuppression: false },
    });
    // Trocar de volta desliga o microfone.
    updatePracticeSettings({ input: 'midi' });
    await waitFor(() => {
      expect(mic.streams[0]?.tracks[0]?.stopped).toBe(true);
    });
  });

  it('sem calibrar, a entrada pede a calibração e os Ajustes explicam', async () => {
    stubMic();
    updatePracticeSettings({ input: 'microphone' });
    renderApp('/pratica/16');
    await screen.findByRole('heading', { name: 'Single Paradiddle' });
    await userEvent.click(
      await screen.findByRole('button', { name: /^Microfone\s?calibre o microfone nos Ajustes/ }),
    );
    const sheet = await screen.findByRole('dialog', { name: 'Ajustes' });
    expect(within(sheet).getByText(/Microfone ligado/)).toBeInTheDocument();
    expect(within(sheet).getByText(/Ainda não calibrado/)).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Calibrar' })).toBeEnabled();
  });

  it('com o microfone negado, a entrada e os Ajustes dizem o que fazer', async () => {
    stubMic({ deny: true });
    updatePracticeSettings({ input: 'microphone' });
    renderApp('/pratica/16?ajustes=1');
    const sheet = await screen.findByRole('dialog', { name: 'Ajustes' });
    expect(await within(sheet).findByText(/O navegador bloqueou o microfone/)).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Calibrar' })).toBeDisabled();
  });

  it('calibrado: mostra o atraso guardado, aplica à porta e mede tempo e força estimada', async () => {
    stubMic();
    updatePracticeSettings({ input: 'microphone' });
    savePracticeMic(profile, '2026-12-19T15:00:00-03:00');
    renderApp('/pratica/16');
    expect(
      await screen.findByRole('button', { name: /^Microfone\s?mede tempo e força estimada/ }),
    ).toBeInTheDocument();
    expect(micPort.profile?.latency).toBe(548);
    expect(readPracticeSettings().latency.microphone).toMatchObject({ ms: 548 });
    await userEvent.click(screen.getByRole('button', { name: /^Microfone/ }));
    const sheet = await screen.findByRole('dialog', { name: 'Ajustes' });
    expect(
      within(sheet).getByText('Atraso do som: 548 ms · calibrado em 19/12'),
    ).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Calibrar de novo' })).toBeEnabled();
  });

  it('Calibrar começa em silêncio, ouvindo o próprio app, e pode ser cancelado', async () => {
    stubMic();
    const { contexts } = stubAudioGlobals();
    updatePracticeSettings({ input: 'microphone' });
    renderApp('/pratica/16?ajustes=1');
    const sheet = await screen.findByRole('dialog', { name: 'Ajustes' });
    const calibrate = await within(sheet).findByRole('button', { name: 'Calibrar' });
    await waitFor(() => {
      expect(calibrate).toBeEnabled();
    });
    await userEvent.click(calibrate);
    expect(
      await within(sheet).findByText('Fique em silêncio, o app está se ouvindo: 1 de 8'),
    ).toBeInTheDocument();
    expect(contexts[0]?.state).toBe('running');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Cancelar' }));
    expect(await within(sheet).findByRole('button', { name: 'Calibrar' })).toBeEnabled();
    expect(contexts[0]?.state).toBe('closed');
  });
});
