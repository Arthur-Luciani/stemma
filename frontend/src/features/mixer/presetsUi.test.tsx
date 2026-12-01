import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import type { MixPreset, MixState, PresetCreate, PresetUpdate } from '../../api/types';
import { stubAudioGlobals } from '../../test/audio';
import { makeDefaultPresets, makeMix, makePreset, makeSession } from '../../test/fixtures';
import { renderApp } from '../../test/render';
import { server } from '../../test/server';

/** Ordem do servidor: Original, os 2 da Mixagem e os Outros por posição (ADR 0023). */
const ordered = (list: MixPreset[]) =>
  [...list].sort(
    (a, b) =>
      Number(a.mixing_slot === null) - Number(b.mixing_slot === null) ||
      (a.mixing_slot ?? 0) - (b.mixing_slot ?? 0) ||
      a.position - b.position,
  );

/** Sessão pronta com Sem bateria no mix, e um servidor de presets que guarda o que muda. */
function backend(initial: MixPreset[] = makeDefaultPresets()) {
  const session = makeSession({ title: 'Do It', artist: 'Nelly Furtado', duration_s: 221 });
  let mix: MixState = makeMix();
  mix = {
    ...mix,
    stems: { ...mix.stems, drums: { volume: 100, pan: 0, mute: true, solo: false } },
  };
  let presets = [...initial];
  const calls: { method: string; id?: string; body?: unknown }[] = [];
  server.use(
    http.get('*/api/sessions/:id', () => HttpResponse.json(session)),
    http.get('*/api/sessions/:id/mix', () => HttpResponse.json(mix)),
    http.put('*/api/sessions/:id/mix', async ({ request }) => {
      mix = { ...mix, ...((await request.json()) as Partial<MixState>) };
      return HttpResponse.json(mix);
    }),
    http.get('*/api/sessions/:id/sections', () => HttpResponse.json({ items: [] })),
    http.get('*/api/sessions/:id/exports', () => HttpResponse.json({ items: [] })),
    http.get('*/api/sessions/:id/peaks/*', () =>
      HttpResponse.json({ duration_s: 221, peaks: [0.2, 0.8, 0.5, 0.3] }),
    ),
    http.get('*/api/presets', () => HttpResponse.json({ items: ordered(presets) })),
    http.post('*/api/presets', async ({ request }) => {
      const body = (await request.json()) as PresetCreate;
      calls.push({ method: 'POST', body });
      const created = makePreset(body.name, Math.max(...presets.map((p) => p.position)) + 1);
      created.stems = body.stems;
      presets = [...presets, created];
      return HttpResponse.json(created, { status: 201 });
    }),
    http.patch('*/api/presets/:id', async ({ request, params }) => {
      const body = (await request.json()) as PresetUpdate;
      const id = String(params.id);
      calls.push({ method: 'PATCH', id, body });
      presets = presets.map((p) => (p.id === id ? ({ ...p, ...body } as MixPreset) : p));
      return HttpResponse.json(presets.find((p) => p.id === id));
    }),
    http.delete('*/api/presets/:id', ({ params }) => {
      const id = String(params.id);
      calls.push({ method: 'DELETE', id });
      presets = presets.filter((p) => p.id !== id);
      return new HttpResponse(null, { status: 204 });
    }),
    http.put('*/api/presets/mixing', async ({ request }) => {
      const { ids } = (await request.json()) as { ids: string[] };
      calls.push({ method: 'PUT', body: ids });
      presets = presets.map((p) =>
        p.mixing_slot === 0
          ? p
          : { ...p, mixing_slot: ids.includes(p.id) ? ids.indexOf(p.id) + 1 : null },
      );
      return HttpResponse.json({ items: ordered(presets) });
    }),
  );
  const named = (name: string) => {
    const found = presets.find((p) => p.name === name);
    if (!found) throw new Error(name);
    return found;
  };
  return { session, calls, named, getMix: () => mix };
}

describe('Gerenciar presets', () => {
  let audio: ReturnType<typeof stubAudioGlobals>;

  beforeEach(() => {
    audio = stubAudioGlobals();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function open(path: string, heading: string, { desktop = false } = {}) {
    const result = renderApp(path, { desktop });
    await screen.findByRole('heading', { name: heading });
    await waitFor(() => {
      expect(audio.media).toHaveLength(4);
    });
    act(() => {
      audio.load(221);
    });
    // O mixer pode remontar ao terminar de carregar o áudio: espera a tela de novo.
    await screen.findByRole('heading', { name: heading });
    return result;
  }

  const list = (name: string) => screen.getByRole('list', { name });
  const rowOf = (name: string) => {
    const row = screen.getByText(name).closest('li');
    if (!row) throw new Error(name);
    return row;
  };
  const lane = (name: string) => screen.getByRole('region', { name });
  /** Os nomes da lista, na ordem (sem o texto dos ícones). */
  const names = (name: string) =>
    within(list(name))
      .getAllByRole('listitem')
      .map((li) => li.querySelector('[class*="name"]')?.textContent);

  describe('celular', () => {
    it('Na Mixagem com o Original fixo, Outros com ✎ ↑ e lixeira, e as mini-barras', async () => {
      const { session } = backend();
      await open(`/sessions/${session.id}?view=presets`, 'Presets');

      expect(names('Na Mixagem')).toEqual(['Original', 'Sem voz', 'Sem bateria']);
      expect(rowOf('Original')).toHaveTextContent('sempre o 1º, não muda');
      // O Original não se edita, não sai e não se exclui.
      expect(within(rowOf('Original')).queryAllByRole('button')).toHaveLength(0);
      expect(
        within(rowOf('Sem voz'))
          .getAllByRole('button')
          .map((b) => b.title),
      ).toEqual(['Editar Sem voz', 'Tirar Sem voz da Mixagem']);
      expect(screen.getByText('cheia · tire um para pôr outro')).toBeInTheDocument();

      const others = list('Outros presets');
      expect(within(others).getAllByRole('listitem')).toHaveLength(2);
      const up = within(rowOf('Só voz')).getByRole('button', {
        name: 'Mixagem cheia: tire um preset antes',
      });
      expect(up).toHaveAttribute('aria-disabled', 'true');
      expect(within(rowOf('Só voz')).getByRole('button', { name: 'Excluir Só voz' })).toBeVisible();

      // Mini-barras (4 por preset), sem o ícone da #62.
      expect(rowOf('Sem voz').querySelectorAll('[aria-hidden="true"] > span')).toHaveLength(4);
      expect(screen.queryByText('mic_off')).not.toBeInTheDocument();
    });

    it('↓ tira da Mixagem, ↑ põe de volta, e as teclas da Mixagem acompanham', async () => {
      const { session, calls, named } = backend();
      const { router } = await open(`/sessions/${session.id}?view=presets`, 'Presets');

      await userEvent.click(screen.getByRole('button', { name: 'Tirar Sem voz da Mixagem' }));
      await waitFor(() => {
        expect(calls.at(-1)).toEqual({ method: 'PUT', body: [named('Sem bateria').id] });
      });
      expect(await screen.findByText('“Sem voz” saiu da Mixagem.')).toBeInTheDocument();
      expect(screen.getByText('1 lugar livre')).toBeInTheDocument();
      expect(screen.getByText('Lugar livre: use a seta ↑ num preset abaixo')).toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: 'Pôr Só voz na Mixagem' }));
      await waitFor(() => {
        expect(calls.at(-1)).toEqual({
          method: 'PUT',
          body: [named('Sem bateria').id, named('Só voz').id],
        });
      });
      await waitFor(() => {
        expect(names('Na Mixagem')).toEqual(['Original', 'Sem bateria', 'Só voz']);
      });

      // As teclas do mixer A são o Na Mixagem.
      act(() => {
        void router.navigate(`/sessions/${session.id}`);
      });
      await screen.findByRole('heading', { name: 'Do It' });
      expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual([
        'Original',
        'Sem bateria',
        'Só voz',
      ]);
    });

    it('excluir pede confirmação na própria linha', async () => {
      const { session, calls, named } = backend();
      await open(`/sessions/${session.id}?view=presets`, 'Presets');
      const id = named('Sem baixo').id;

      await userEvent.click(screen.getByRole('button', { name: 'Excluir Sem baixo' }));
      const row = rowOf('Excluir “Sem baixo”?');
      expect(within(row).getByRole('button', { name: 'Cancelar' })).toHaveFocus();
      await userEvent.click(within(row).getByRole('button', { name: 'Cancelar' }));
      expect(screen.getByRole('button', { name: 'Excluir Sem baixo' })).toBeInTheDocument();
      expect(calls).toHaveLength(0);

      await userEvent.click(screen.getByRole('button', { name: 'Excluir Sem baixo' }));
      await userEvent.click(
        within(rowOf('Excluir “Sem baixo”?')).getByRole('button', { name: 'Excluir' }),
      );
      await waitFor(() => {
        expect(calls).toEqual([{ method: 'DELETE', id }]);
      });
      expect(await screen.findByText('“Sem baixo” excluído.')).toBeInTheDocument();
      await waitFor(() => {
        expect(screen.queryByText('Sem baixo')).not.toBeInTheDocument();
      });
    });

    it('criar: nasce do Original, o nome tem até 24 letras e o solo vai junto', async () => {
      const { session, calls } = backend();
      const { router } = await open(`/sessions/${session.id}?view=presets`, 'Presets');

      await userEvent.click(screen.getByRole('button', { name: 'Novo preset' }));
      expect(router.state.location.search).toBe('?view=presets&preset=novo');
      expect(await screen.findByRole('heading', { name: 'Novo preset' })).toBeInTheDocument();
      // Nasce do Original, não do mix (que tem a bateria muda).
      expect(within(lane('Bateria')).getByText('100%')).toBeInTheDocument();

      const save = screen.getByRole('button', { name: 'Salvar preset' });
      expect(save).toBeDisabled();
      const name = screen.getByLabelText(/^Nome/);
      await userEvent.type(name, 'Um nome comprido demais aqui');
      expect(screen.getByRole('alert')).toHaveTextContent('O nome passa de 24 letras.');
      expect(save).toBeDisabled();
      await userEvent.clear(name);
      await userEvent.type(name, 'Sem voz');
      expect(screen.getByRole('alert')).toHaveTextContent('Já existe um preset com esse nome.');
      await userEvent.clear(name);
      await userEvent.type(name, 'Só o baixo');
      expect(screen.getByText('10/24')).toBeInTheDocument();

      await userEvent.click(within(lane('Baixo')).getByRole('button', { name: 'Solo de Baixo' }));
      expect(within(lane('Voz')).getByText('calado')).toBeInTheDocument();
      await userEvent.click(save);

      await waitFor(() => {
        expect(calls).toHaveLength(1);
      });
      expect(calls[0]).toMatchObject({
        method: 'POST',
        body: {
          name: 'Só o baixo',
          stems: {
            bass: { volume: 100, pan: 0, mute: false, solo: true },
            drums: { volume: 100, pan: 0, mute: false, solo: false },
          },
        },
      });
      // Volta para a lista, com o aviso; o novo entra nos Outros.
      expect(await screen.findByRole('heading', { name: 'Presets' })).toBeInTheDocument();
      expect(router.state.location.search).toBe('?view=presets');
      expect(screen.getByText('“Só o baixo” criado. Use ↑ para pôr na Mixagem.')).toBeVisible();
      await waitFor(() => {
        expect(within(list('Outros presets')).getByText('Só o baixo')).toBeInTheDocument();
      });
    });

    it('editar com solo; o ✕ e o back do Android voltam para a lista sem salvar', async () => {
      const { session, calls, named } = backend();
      const { router } = await open(`/sessions/${session.id}?view=presets`, 'Presets');

      // O back do Android no editor volta para a lista.
      await userEvent.click(screen.getByRole('button', { name: 'Editar Sem voz' }));
      expect(await screen.findByRole('heading', { name: 'Editar preset' })).toBeInTheDocument();
      act(() => {
        void router.navigate(-1);
      });
      expect(await screen.findByRole('heading', { name: 'Presets' })).toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: 'Editar Sem voz' }));
      await screen.findByRole('heading', { name: 'Editar preset' });
      expect(screen.getByLabelText(/^Nome/)).toHaveValue('Sem voz');
      expect(within(lane('Voz')).getByText('mudo')).toBeInTheDocument();
      await userEvent.click(within(lane('Outros')).getByRole('button', { name: 'Solo de Outros' }));
      await userEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));

      await waitFor(() => {
        expect(calls).toHaveLength(1);
      });
      expect(calls[0]).toMatchObject({
        method: 'PATCH',
        id: named('Sem voz').id,
        body: {
          name: 'Sem voz',
          stems: { vocals: { mute: true, solo: false }, other: { solo: true } },
        },
      });
      expect(await screen.findByText('“Sem voz” atualizado.')).toBeInTheDocument();

      // O ✕ volta sem salvar.
      await userEvent.click(screen.getByRole('button', { name: 'Editar Sem bateria' }));
      await screen.findByRole('heading', { name: 'Editar preset' });
      await userEvent.click(screen.getByRole('button', { name: 'Cancelar e voltar para a lista' }));
      expect(await screen.findByRole('heading', { name: 'Presets' })).toBeInTheDocument();
      expect(calls).toHaveLength(1);
      // O ‹ da lista aberta direto volta para o mixer.
      await userEvent.click(screen.getByRole('button', { name: 'Voltar para a mixagem' }));
      expect(await screen.findByRole('heading', { name: 'Do It' })).toBeInTheDocument();
    });

    it('nome antigo com mais de 24 letras fica intacto e só pede para encurtar ao editar', async () => {
      const longo = 'Estudo lento do refrão com a voz baixa';
      const { session, calls } = backend([
        ...makeDefaultPresets(),
        makePreset(longo, 5, { vocals: { volume: 40 } }),
      ]);
      await open(`/sessions/${session.id}?view=presets`, 'Presets');

      expect(within(list('Outros presets')).getByText(longo)).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: `Editar ${longo}` }));
      await screen.findByRole('heading', { name: 'Editar preset' });
      expect(screen.getByLabelText(/^Nome/)).toHaveValue(longo);
      expect(screen.getByRole('alert')).toHaveTextContent('O nome passa de 24 letras.');
      expect(screen.getByRole('button', { name: 'Salvar alterações' })).toBeDisabled();
      expect(calls).toHaveLength(0);
    });

    it('Ouvir toca a música aberta com o rascunho, e o mix volta ao sair', async () => {
      const { session } = backend();
      const { router } = await open(
        `/sessions/${session.id}?view=presets&preset=novo`,
        'Novo preset',
      );
      const listen = screen.getByRole('button', { name: 'Ouvir a prévia com Do It' });
      expect(listen).toHaveTextContent('com Do It');
      await userEvent.click(listen);
      expect(await screen.findByRole('button', { name: 'Pausar a prévia' })).toBeInTheDocument();

      // O rascunho (bateria em 100%) toca; o mix salvo (bateria muda) não muda.
      await userEvent.click(within(lane('Voz')).getByRole('button', { name: 'Silenciar Voz' }));
      act(() => {
        void router.navigate(`/sessions/${session.id}`);
      });
      await screen.findByRole('heading', { name: 'Do It' });
      expect(screen.getByRole('radio', { name: 'Sem bateria' })).toHaveAttribute(
        'aria-checked',
        'true',
      );
    });

    it('aplicar um preset com solo restaura o solo', async () => {
      const { session } = backend([
        makePreset('Original', 0, {}, 0),
        makePreset('Só o baixo', 1, { bass: { solo: true } }, 1),
      ]);
      await open(`/sessions/${session.id}?view=mixagem`, 'Mixagem');

      await userEvent.click(screen.getByRole('radio', { name: 'Só o baixo' }));
      expect(within(lane('Baixo')).getByRole('button', { name: 'Solo de Baixo' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      expect(within(lane('Voz')).getByText('calado')).toBeInTheDocument();
      // Mexer no S vira Personalizado.
      await userEvent.click(within(lane('Voz')).getByRole('button', { name: 'Solo de Voz' }));
      expect(screen.getByRole('status')).toHaveTextContent('Personalizado');
    });
  });

  describe('PC', () => {
    it('Gerenciar troca a coluna Trechos pelo painel, e ‹ Trechos volta', async () => {
      const { session } = backend();
      const { router } = await open(`/sessions/${session.id}`, 'Do It', { desktop: true });

      await userEvent.click(screen.getByRole('button', { name: /^Todos · \d+$/ }));
      await userEvent.click(screen.getByRole('button', { name: 'Gerenciar' }));
      expect(router.state.location.search).toBe('?painel=presets');
      const panel = await screen.findByRole('complementary', { name: 'Presets' });
      expect(within(panel).getByText('Na Mixagem · 3 de 3')).toBeInTheDocument();
      expect(within(panel).getByText('Outros · 2')).toBeInTheDocument();
      expect(
        within(panel).getByText('A Mixagem está cheia: tire um com ↓ para subir outro.'),
      ).toBeVisible();
      expect(screen.queryByRole('heading', { name: 'Trechos' })).not.toBeInTheDocument();

      await userEvent.click(within(panel).getByRole('button', { name: 'Voltar para os Trechos' }));
      expect(await screen.findByRole('heading', { name: 'Trechos' })).toBeInTheDocument();
      expect(router.state.location.search).toBe('');
    });

    it('editar usa as faixas do mixer; Salvar grava com o solo e Cancelar devolve o mix', async () => {
      const { session, calls, named, getMix } = backend();
      await open(`/sessions/${session.id}?painel=presets`, 'Do It', { desktop: true });
      const panel = await screen.findByRole('complementary', { name: 'Presets' });

      // Editar Sem voz: as faixas recebem o preset (voz muda, bateria de volta).
      await userEvent.click(within(panel).getByRole('button', { name: 'Editar Sem voz' }));
      expect(within(panel).getByText('Editando Sem voz')).toBeInTheDocument();
      expect(within(lane('Voz')).getByRole('button', { name: 'Silenciar Voz' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await userEvent.click(within(lane('Baixo')).getByRole('button', { name: 'Solo de Baixo' }));
      expect(within(panel).getByText('Baixo S')).toBeInTheDocument();
      // O rascunho nas faixas não vira o mix salvo da música enquanto o editor está aberto.
      await new Promise((resolve) => setTimeout(resolve, 700));
      expect(getMix().stems.vocals?.mute).toBe(false);
      expect(getMix().stems.drums?.mute).toBe(true);
      await userEvent.click(within(panel).getByRole('button', { name: 'Salvar' }));
      await waitFor(() => {
        expect(calls).toHaveLength(1);
      });
      expect(calls[0]).toMatchObject({
        method: 'PATCH',
        id: named('Sem voz').id,
        body: { name: 'Sem voz', stems: { vocals: { mute: true }, bass: { solo: true } } },
      });
      expect(await within(panel).findByText('“Sem voz” atualizado.')).toBeInTheDocument();
      // Salvo: a música fica com o preset, e aí o mix é salvo.
      await waitFor(() => {
        expect(getMix().stems.vocals?.mute).toBe(true);
      });

      // Cancelar devolve o mix de antes de editar.
      await userEvent.click(within(panel).getByRole('button', { name: 'Editar Sem bateria' }));
      expect(within(lane('Baixo')).getByRole('button', { name: 'Solo de Baixo' })).toHaveAttribute(
        'aria-pressed',
        'false',
      );
      await userEvent.click(within(panel).getByRole('button', { name: 'Cancelar' }));
      await waitFor(() => {
        expect(
          within(lane('Baixo')).getByRole('button', { name: 'Solo de Baixo' }),
        ).toHaveAttribute('aria-pressed', 'true');
      });
      await waitFor(() => {
        expect(getMix().stems.bass?.solo).toBe(true);
      });
      expect(calls).toHaveLength(1);
    });

    it('Novo preset nasce do Original nas faixas', async () => {
      const { session, calls } = backend();
      await open(`/sessions/${session.id}?painel=presets`, 'Do It', { desktop: true });
      const panel = await screen.findByRole('complementary', { name: 'Presets' });

      await userEvent.click(within(panel).getByRole('button', { name: '+ Novo preset' }));
      expect(
        within(lane('Bateria')).getByRole('button', { name: 'Silenciar Bateria' }),
      ).toHaveAttribute('aria-pressed', 'false');
      await userEvent.type(within(panel).getByLabelText(/^Nome/), 'Limpo');
      expect(within(panel).getByText('5 de 24')).toBeInTheDocument();
      await userEvent.click(within(panel).getByRole('button', { name: 'Salvar' }));
      await waitFor(() => {
        expect(calls[0]).toMatchObject({
          method: 'POST',
          body: { name: 'Limpo', stems: { drums: { mute: false, solo: false } } },
        });
      });
    });
  });
});
