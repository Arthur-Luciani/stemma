import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import type { MixState, MixStateIn, Section } from '../../api/types';
import { player } from '../../audio/player';
import { stubAudioGlobals } from '../../test/audio';
import { makeMix, makeSection, makeSession } from '../../test/fixtures';
import { setLandscape } from '../../test/media';
import { renderApp } from '../../test/render';
import { server } from '../../test/server';

/** Celular deitado (#84): girar troca só o layout; URL, tela e estado continuam. */

function fakeBackend(sections: Section[] = []) {
  const session = makeSession({ title: 'Moanin’', artist: 'Art Blakey', duration_s: 221 });
  let mix: MixState = makeMix();
  server.use(
    http.get('*/api/sessions/:id', () => HttpResponse.json(session)),
    http.get('*/api/sessions/:id/mix', () => HttpResponse.json(mix)),
    http.put('*/api/sessions/:id/mix', async ({ request }) => {
      mix = { ...mix, ...((await request.json()) as MixStateIn) };
      return HttpResponse.json(mix);
    }),
    http.get('*/api/sessions/:id/sections', () => HttpResponse.json({ items: sections })),
    http.patch('*/api/sessions/:id/sections/:sectionId', ({ params }) =>
      HttpResponse.json(sections.find((s) => s.id === params.sectionId)),
    ),
    http.get('*/api/sessions/:id/peaks/*', () =>
      HttpResponse.json({ duration_s: 221, peaks: [0.2, 0.8, 0.5, 0.3] }),
    ),
    http.get('*/api/sessions/:id/exports', () => HttpResponse.json({ items: [] })),
  );
  return session;
}

const SECTIONS = () => [
  makeSection({ name: 'Intro', start_s: 0, end_s: 41 }),
  makeSection({ name: 'Tema', start_s: 41, end_s: 130 }),
  makeSection({ name: 'Solo de trompete', start_s: 130, end_s: 160 }),
  makeSection({ name: 'Solo de piano', start_s: 160, end_s: 190 }),
  makeSection({ name: 'Tema final', start_s: 190, end_s: 221 }),
];

/** Gira o celular como o navegador faz: o `change` da media query, fora do React. */
const rotate = (landscape: boolean) => {
  act(() => {
    setLandscape(landscape);
  });
};

describe('Celular deitado', () => {
  let audio: ReturnType<typeof stubAudioGlobals>;

  beforeEach(() => {
    audio = stubAudioGlobals();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    setLandscape(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function open(path: string, ready: () => Promise<unknown>) {
    const result = renderApp(path);
    await ready();
    await waitFor(() => {
      expect(audio.media).toHaveLength(4);
    });
    act(() => {
      audio.load(221);
    });
    return result;
  }
  const mixerReady = () => screen.findByRole('radiogroup', { name: 'Presets' });

  it('mixer: Trechos e loop e Mixagem no topo, Ir para com todos os trechos e Todos em painel', async () => {
    const session = fakeBackend(SECTIONS());
    const { router } = await open(`/sessions/${session.id}`, mixerReady);

    expect(screen.getByRole('button', { name: 'Trechos e loop' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mixagem' })).toBeInTheDocument();
    expect(screen.getAllByRole('radio')).toHaveLength(3);

    // O Ir para é uma lista com todos (em pé, a grade mostraria 3 + "Todos · 5").
    const list = await screen.findByRole('list', { name: 'Ir para' });
    const jumps = within(list).getAllByRole('button');
    expect(jumps).toHaveLength(5);
    await waitFor(() => {
      expect(jumps[0]).toHaveAttribute('aria-current', 'true');
    });
    await userEvent.click(
      within(list).getByRole('button', { name: 'Ir para Solo de piano, em 2:40' }),
    );
    expect(player.getSnapshot().engine?.getPosition()).toBeCloseTo(160, 1);
    // O 1º toque não liga o loop: o trecho fica destacado e o próximo toque liga (#160).
    expect(
      await within(list).findByRole('button', { name: 'Ouvir Solo de piano em loop, em 2:40' }),
    ).toHaveAttribute('aria-current', 'true');
    expect(player.getSnapshot().engine?.getLoop()).toBeNull();

    // Todos · N abre o painel lateral (a mesma gaveta de em pé), e o back fecha.
    await userEvent.click(screen.getByRole('button', { name: 'Todos · 5' }));
    expect(router.state.location.search).toBe('?todos=1');
    expect(screen.getByRole('dialog', { name: 'Todos os presets' })).toBeInTheDocument();
    await act(async () => {
      await router.navigate(-1);
    });
    expect(screen.queryByRole('dialog', { name: 'Todos os presets' })).not.toBeInTheDocument();
  });

  it('mixer: o ⋯ é um menu com Exportar, Gerenciar presets, Editar e Trocar capa; o back fecha', async () => {
    const session = fakeBackend();
    const { router } = await open(`/sessions/${session.id}`, mixerReady);

    await userEvent.click(screen.getByRole('button', { name: 'Mais ações' }));
    expect(router.state.location.search).toBe('?acoes=1');
    const menu = screen.getByRole('menu', { name: 'Mais ações' });
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((i) => i.textContent),
    ).toEqual([
      'ios_shareExportar mixagem',
      'tuneGerenciar presets',
      'editEditar artista e título',
      'imageTrocar capa',
    ]);
    await act(async () => {
      await router.navigate(-1);
    });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    // Tocar fora fecha pelo fundo transparente, que absorve o toque (o back é assíncrono).
    await userEvent.click(screen.getByRole('button', { name: 'Mais ações' }));
    const backdrop = document.querySelector('[aria-hidden="true"][class*="backdrop"]');
    if (!(backdrop instanceof HTMLElement)) throw new Error('sem fundo do menu');
    await userEvent.click(backdrop);
    await waitFor(() => {
      expect(router.state.location.search).toBe('');
    });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    // Exportar troca o ⋯ pelo export (painel lateral): o back volta direto ao mixer.
    await userEvent.click(screen.getByRole('button', { name: 'Mais ações' }));
    await userEvent.click(screen.getByRole('menuitem', { name: /Exportar mixagem/ }));
    expect(router.state.location.search).toBe('?export=1');
    expect(screen.getByRole('dialog', { name: 'Exportar mixagem' })).toBeInTheDocument();
    await act(async () => {
      await router.navigate(-1);
    });
    expect(router.state.location.search).toBe('');

    // Gerenciar presets abre o gerenciador no lugar do ⋯.
    await userEvent.click(screen.getByRole('button', { name: 'Mais ações' }));
    await userEvent.click(screen.getByRole('menuitem', { name: /Gerenciar presets/ }));
    expect(router.state.location.search).toBe('?view=presets');
    await act(async () => {
      await router.navigate(-1);
    });
    expect(router.state.location.search).toBe('');
  });

  it('Trechos: girar no meio do loop mantém o trecho ativo; o loop segue no mixer e na Mixagem', async () => {
    const session = fakeBackend(SECTIONS());
    const { router } = await open(`/sessions/${session.id}?view=trechos`, () =>
      screen.findByRole('heading', { name: 'Trechos' }),
    );
    const engine = player.getSnapshot().engine;
    if (!engine) throw new Error('sem engine');
    const setLoop = vi.spyOn(engine, 'setLoop');

    const row = await screen.findByRole('button', { name: /^Tema, 0:41–2:10[.,]/ });
    await userEvent.click(row);
    await userEvent.click(row);
    expect(engine.getLoop()).toEqual({ a: 41, b: 130 });
    expect(screen.getByText('em loop · 89 s')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Gravar o começo de Tema no cursor' }),
    ).toBeInTheDocument();
    // Sem chip: o loop aparece na lista, no trecho e na onda.
    expect(screen.queryByText(/Loop · /)).not.toBeInTheDocument();
    setLoop.mockClear();

    rotate(false);
    expect(screen.getByRole('button', { name: /^Tema, 0:41–2:10, em loop/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByText('Tocando "Tema" em loop.')).toBeInTheDocument();
    rotate(true);
    expect(engine.getLoop()).toEqual({ a: 41, b: 130 });
    // O editor não desmontou: o loop nunca foi desligado no caminho.
    expect(setLoop).not.toHaveBeenCalledWith(null, null);
    expect(player.getSnapshot().engine).toBe(engine);

    await userEvent.click(screen.getByRole('button', { name: 'Voltar para o mixer' }));
    expect(router.state.location.search).toBe('');
    expect(engine.getLoop()).toEqual({ a: 41, b: 130 });

    // Deitado, o Ir para em lista segue o mesmo ciclo (#160).
    const list = await screen.findByRole('list', { name: 'Ir para' });
    expect(screen.queryByText('o loop vai junto')).not.toBeInTheDocument();
    expect(
      within(list).getByRole('button', { name: 'Desligar o loop de Tema, em 0:41' }),
    ).toHaveTextContent('0:41–2:10 · loop');
    await userEvent.click(
      within(list).getByRole('button', { name: 'Ir para Solo de piano, em 2:40' }),
    );
    expect(engine.getLoop()).toBeNull();
    await userEvent.click(
      await within(list).findByRole('button', { name: 'Ouvir Solo de piano em loop, em 2:40' }),
    );
    expect(engine.getLoop()).toEqual({ a: 160, b: 190 });

    // Na Mixagem deitada (sem onda), a linha do loop fica acima do tempo, com o Desligar.
    await userEvent.click(screen.getByRole('button', { name: 'Mixagem' }));
    expect(await screen.findByRole('heading', { name: 'Mixagem' })).toBeInTheDocument();
    expect(screen.getByText('Solo de piano · 2:40–3:10')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Desligar o loop de Solo de piano' }));
    expect(engine.getLoop()).toBeNull();
    expect(screen.queryByText('Em loop')).not.toBeInTheDocument();
  });

  it('Mixagem: faders verticais, pan em painel, M e S, e Salvar como preset', async () => {
    const session = fakeBackend();
    const { router } = await open(`/sessions/${session.id}?view=mixagem`, () =>
      screen.findByRole('heading', { name: 'Mixagem' }),
    );

    const faders = screen.getAllByRole('slider');
    expect(faders).toHaveLength(4);
    expect(faders.every((f) => f.getAttribute('aria-orientation') === 'vertical')).toBe(true);

    const save = screen.getByRole('button', { name: 'Salvar como preset' });
    expect(save).toBeDisabled();
    // M aplica e o mix vira o preset que bate ("Sem voz"); mexer no fader dá Personalizado.
    await userEvent.click(screen.getByRole('button', { name: 'Silenciar Voz' }));
    expect(screen.getByRole('button', { name: 'Silenciar Voz' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('radio', { name: 'Sem voz' })).toHaveAttribute('aria-checked', 'true');
    screen.getByRole('slider', { name: 'Volume de Baixo' }).focus();
    await userEvent.keyboard('{PageDown}');
    expect(screen.getByRole('slider', { name: 'Volume de Baixo' })).toHaveAttribute(
      'aria-valuenow',
      '90',
    );
    expect(screen.getByRole('status')).toHaveTextContent('Personalizado');
    await userEvent.click(screen.getByRole('button', { name: 'Solo de Baixo' }));
    expect(screen.getAllByText('calado')).toHaveLength(2);

    await userEvent.click(screen.getByRole('button', { name: /^Pan de Bateria: C/ }));
    expect(router.state.location.search).toBe('?view=mixagem&pan=drums');
    expect(screen.getByRole('dialog', { name: 'Pan de Bateria' })).toBeInTheDocument();
    await act(async () => {
      await router.navigate(-1);
    });

    expect(save).toBeEnabled();
    await userEvent.click(save);
    expect(router.state.location.search).toBe('?view=presets&preset=atual');
  });

  it('girar não perde a música, a gaveta aberta nem o rascunho do editor', async () => {
    const session = fakeBackend();
    const { router } = await open(`/sessions/${session.id}?view=mixagem`, () =>
      screen.findByRole('heading', { name: 'Mixagem' }),
    );
    const engine = player.getSnapshot().engine;
    act(() => {
      engine?.play();
    });

    await userEvent.click(screen.getByRole('button', { name: /^Pan de Voz: C/ }));
    rotate(false);
    expect(screen.getByRole('dialog', { name: 'Pan de Voz' })).toBeInTheDocument();
    expect(router.state.location.search).toBe('?view=mixagem&pan=vocals');
    rotate(true);
    expect(screen.getByRole('dialog', { name: 'Pan de Voz' })).toBeInTheDocument();
    await act(async () => {
      await router.navigate(-1);
    });

    await userEvent.click(screen.getByRole('button', { name: 'Todos · 5' }));
    rotate(false);
    expect(screen.getByRole('dialog', { name: 'Todos os presets' })).toBeInTheDocument();
    rotate(true);
    expect(screen.getByRole('dialog', { name: 'Todos os presets' })).toBeInTheDocument();
    await act(async () => {
      await router.navigate(-1);
    });

    // O editor de presets: o nome e as faixas do rascunho continuam ao girar.
    await act(async () => {
      await router.navigate('?view=presets&preset=novo');
    });
    const name = await screen.findByRole('textbox', { name: /Nome/ });
    await userEvent.type(name, 'Sem metais');
    await userEvent.click(screen.getByRole('button', { name: 'Silenciar Outros' }));
    rotate(false);
    expect(screen.getByRole('textbox', { name: /Nome/ })).toHaveValue('Sem metais');
    expect(screen.getByRole('button', { name: 'Silenciar Outros' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getAllByRole('slider')[0]).toHaveAttribute('aria-orientation', 'horizontal');
    rotate(true);
    expect(screen.getByRole('textbox', { name: /Nome/ })).toHaveValue('Sem metais');
    expect(screen.getAllByRole('slider')[0]).toHaveAttribute('aria-orientation', 'vertical');

    // A música seguiu tocando no mesmo engine, sem recarregar os stems.
    expect(player.getSnapshot().engine).toBe(engine);
    expect(audio.media).toHaveLength(4);
    expect(engine?.state).toBe('playing');
  });
});
