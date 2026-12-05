import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router';

import type { MixPreset } from '../../api/types';
import type { AudioEngine } from '../../audio/AudioEngine';
import { makeDefaultPresets, makePreset, makeSection } from '../../test/fixtures';
import { JumpGrid } from './JumpGrid';
import { PresetKeys } from './PresetKeys';
import { mixingPresets, simplePresets } from './presets';
import { sectionAt } from './sections';

/** O "Todos · N" abre um sheet com URL própria: a grade precisa do router. */
const inRouter = (ui: ReactElement) => render(<MemoryRouter>{ui}</MemoryRouter>);

const presets = makeDefaultPresets();
const named = (name: string): MixPreset => {
  const found = presets.find((p) => p.name === name);
  if (!found) throw new Error(name);
  return found;
};

describe('simplePresets', () => {
  it('as teclas são o Na Mixagem: Original e os 2 escolhidos, na ordem dos lugares', () => {
    const list = [
      named('Original'),
      { ...named('Sem voz'), mixing_slot: 2 },
      { ...named('Sem bateria'), mixing_slot: null },
      { ...named('Sem baixo'), mixing_slot: 1 },
      named('Só voz'),
    ];
    expect(simplePresets(list, named('Sem baixo')).keys.map((p) => p.name)).toEqual([
      'Original',
      'Sem baixo',
      'Sem voz',
    ]);
    expect(simplePresets(list, { ...named('Sem baixo'), mixing_slot: 1 }).aside).toBeNull();
  });

  it('ativo fora das teclas vira texto; sem preset, Personalizado', () => {
    expect(simplePresets(presets, named('Só voz')).aside).toEqual({
      kind: 'preset',
      name: 'Só voz',
    });
    expect(simplePresets(presets, null).aside).toEqual({ kind: 'custom' });
    expect(simplePresets([], null).keys).toEqual([]);
  });
});

describe('mixingPresets', () => {
  it('separa o Original, os escolhidos e os Outros na ordem de criação', () => {
    const { original, picked, pinned, others } = mixingPresets(presets);
    expect(original?.name).toBe('Original');
    expect(picked.map((p) => p.name)).toEqual(['Sem voz', 'Sem bateria']);
    expect(pinned.map((p) => p.name)).toEqual(['Original', 'Sem voz', 'Sem bateria']);
    expect(others.map((p) => p.name)).toEqual(['Sem baixo', 'Só voz']);
    expect(mixingPresets([])).toEqual({ original: null, picked: [], pinned: [], others: [] });
  });
});

describe('PresetKeys', () => {
  it('3 teclas como rádio: tocar aplica e as setas andam', async () => {
    const onChange = vi.fn<(preset: MixPreset) => void>();
    const keys = presets.slice(0, 3);
    render(<PresetKeys keys={keys} value={named('Sem voz')} onChange={onChange} />);
    expect(screen.getByRole('radiogroup', { name: 'Presets' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Sem voz' })).toHaveAttribute('aria-checked', 'true');

    await userEvent.click(screen.getByRole('radio', { name: 'Sem bateria' }));
    expect(onChange).toHaveBeenLastCalledWith(named('Sem bateria'));

    screen.getByRole('radio', { name: 'Sem voz' }).focus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(onChange).toHaveBeenLastCalledWith(named('Original'));
    expect(screen.getByRole('radio', { name: 'Original' })).toHaveFocus();
  });

  it('com menos de 3 presets, a sobra é lugar livre; sem ativo, a 1ª recebe o Tab', async () => {
    const long = makePreset('Estudo lento do refrão com metrônomo', 9, { drums: { volume: 30 } });
    render(<PresetKeys keys={[named('Original'), long]} value={null} onChange={vi.fn()} />);
    expect(screen.getAllByRole('radio')).toHaveLength(2);
    expect(screen.getByText('Lugar livre')).toBeInTheDocument();
    await userEvent.tab();
    expect(screen.getByRole('radio', { name: 'Original' })).toHaveFocus();
  });

  it('no Personalizado, a tecla de origem fica tracejada; com preset ativo, não', () => {
    const keys = presets.slice(0, 3);
    const { rerender } = render(
      <PresetKeys keys={keys} value={null} origin={named('Sem voz')} onChange={vi.fn()} />,
    );
    expect(screen.getByRole('radio', { name: 'Sem voz' }).className).toMatch(/origin/);
    expect(screen.getByRole('radio', { name: 'Original' }).className).not.toMatch(/origin/);
    rerender(
      <PresetKeys
        keys={keys}
        value={named('Sem voz')}
        origin={named('Sem voz')}
        onChange={vi.fn()}
      />,
    );
    expect(screen.getByRole('radio', { name: 'Sem voz' }).className).not.toMatch(/origin/);
  });
});

describe('Ir para', () => {
  const sections = [
    makeSection({ name: 'Intro', start_s: 0, end_s: 41 }),
    makeSection({ name: 'Tema', start_s: 41, end_s: 130 }),
    makeSection({ name: 'Solo de piano', start_s: 241, end_s: 333 }),
    makeSection({ name: 'Solo de bateria', start_s: 432, end_s: 485 }),
  ];

  function fakeEngine(position: number) {
    let pos = position;
    let loop: { a: number; b: number } | null = null;
    const engine = {
      getPosition: () => pos,
      getLoop: () => loop,
      setLoop: vi.fn((a: number | null, b: number | null) => {
        loop = a !== null && b !== null ? { a, b } : null;
      }),
      seek: vi.fn((seconds: number) => {
        pos = seconds;
      }),
    };
    return engine;
  }

  it('sectionAt acha o trecho da posição (B fora) ou -1', () => {
    expect(sectionAt(sections, 0)).toBe(0);
    expect(sectionAt(sections, 41)).toBe(1);
    expect(sectionAt(sections, 200)).toBe(-1);
  });

  it('tocar num trecho pula para o começo sem ligar o loop', async () => {
    const engine = fakeEngine(10);
    inRouter(
      <JumpGrid
        sections={sections}
        engine={engine as unknown as AudioEngine}
        loopId={null}
        onPick={(id) => {
          engine.seek(sections.find((x) => x.id === id)?.start_s ?? 0);
          return 'go';
        }}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Ir para Solo de piano, em 4:01' }));
    expect(engine.seek).toHaveBeenCalledWith(241);
    expect(engine.setLoop).not.toHaveBeenCalled();
    expect(engine.getLoop()).toBeNull();
  });

  it('o trecho atual fica destacado e acompanha a posição', async () => {
    const engine = fakeEngine(50);
    inRouter(
      <JumpGrid
        sections={sections}
        engine={engine as unknown as AudioEngine}
        loopId={null}
        onPick={(id) => {
          engine.seek(sections.find((x) => x.id === id)?.start_s ?? 0);
          return 'go';
        }}
      />,
    );
    // Com o cursor dentro, o próximo toque liga o loop (#160): o rótulo diz isso.
    const tema = await screen.findByRole('button', { name: 'Ouvir Tema em loop, em 0:41' });
    expect(tema).toHaveAttribute('aria-current', 'true');
    expect(tema).toHaveTextContent('0:41 · agora');

    await userEvent.click(screen.getByRole('button', { name: 'Ir para Solo de bateria, em 7:12' }));
    expect(
      await screen.findByRole('button', { name: 'Ouvir Solo de bateria em loop, em 7:12' }),
    ).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('button', { name: 'Ir para Tema, em 0:41' })).not.toHaveAttribute(
      'aria-current',
    );
  });

  it('trechos sobrepostos: todos os que contêm o cursor ficam destacados (#160)', async () => {
    const overlapping = [
      makeSection({ name: 'Verso', start_s: 0, end_s: 60 }),
      makeSection({ name: 'Ponte', start_s: 30, end_s: 90 }),
      makeSection({ name: 'Refrão', start_s: 90, end_s: 120 }),
    ];
    const engine = fakeEngine(40);
    inRouter(
      <JumpGrid
        sections={overlapping}
        engine={engine as unknown as AudioEngine}
        loopId={null}
        onPick={() => null}
      />,
    );
    expect(
      await screen.findByRole('button', { name: 'Ouvir Verso em loop, em 0:00' }),
    ).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('button', { name: 'Ouvir Ponte em loop, em 0:30' })).toHaveAttribute(
      'aria-current',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Ir para Refrão, em 1:30' })).not.toHaveAttribute(
      'aria-current',
    );
  });

  it('sem trechos, mostra onde eles vão aparecer', () => {
    inRouter(<JumpGrid sections={[]} engine={null} loopId={null} onPick={() => null} />);
    expect(screen.getByText('Os trechos que você marcar aparecem aqui')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('com mais de 4, mostra os 3 primeiros e "Todos · N" com a lista inteira', async () => {
    const more = [...sections, makeSection({ name: 'Final', start_s: 500, end_s: 560 })];
    const engine = fakeEngine(510);
    // Como o editor: fora do trecho vai para o começo; dentro, liga o loop.
    const onPick = vi.fn((id: string) =>
      id === more[4]?.id ? ('loop' as const) : ('go' as const),
    );
    inRouter(
      <JumpGrid
        sections={more}
        engine={engine as unknown as AudioEngine}
        loopId={null}
        onPick={onPick}
      />,
    );

    expect(screen.getAllByRole('button', { name: /^(Ir para|Ouvir) / })).toHaveLength(3);
    expect(screen.queryByRole('button', { name: 'Ir para Solo de bateria, em 7:12' })).toBeNull();
    const all = screen.getByRole('button', { name: 'Todos os 5 trechos' });
    expect(all).toHaveTextContent('Todos · 5');

    await userEvent.click(all);
    const sheet = await screen.findByRole('dialog', { name: 'Ir para' });
    const keys = within(sheet).getAllByRole('button', { name: /^(Ir para|Ouvir) / });
    expect(keys).toHaveLength(5);
    // Ir para o começo deixa a lista aberta, para o 2º toque ligar o loop ali mesmo (#160).
    await userEvent.click(within(sheet).getByRole('button', { name: 'Ir para Intro, em 0:00' }));
    expect(onPick).toHaveBeenCalledWith(more[0]?.id);
    expect(screen.getByRole('dialog', { name: 'Ir para' })).toBeInTheDocument();
    // A numeração é a da ordem do tempo, igual à da grade; o atual fica marcado.
    const final = await within(sheet).findByRole('button', {
      name: 'Ouvir Final em loop, em 8:20',
    });
    expect(final).toHaveAttribute('aria-current', 'true');
    // Ligar o loop fecha a lista.
    await userEvent.click(final);
    expect(onPick).toHaveBeenCalledWith(more[4]?.id);
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('com loop, a tecla em loop fica em tinta e desliga; as outras só vão para o começo (#160)', async () => {
    const engine = fakeEngine(50);
    const onPick = vi.fn();
    const { rerender } = inRouter(
      <JumpGrid
        sections={sections}
        engine={engine as unknown as AudioEngine}
        loopId={sections[1]?.id ?? null}
        onPick={onPick}
      />,
    );
    const looping = screen.getByRole('button', { name: 'Desligar o loop de Tema, em 0:41' });
    expect(looping).toHaveAttribute('aria-pressed', 'true');
    expect(looping).toHaveTextContent('0:41–2:10 · loop');
    expect(looping).not.toHaveAttribute('aria-current');
    const other = screen.getByRole('button', { name: 'Ir para Intro, em 0:00' });
    expect(other).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(other);
    expect(onPick).toHaveBeenCalledWith(sections[0]?.id);

    // Tocou fora do loop na onda: a tecla em loop dá o tranco.
    rerender(
      <MemoryRouter>
        <JumpGrid
          sections={sections}
          engine={engine as unknown as AudioEngine}
          loopId={sections[1]?.id ?? null}
          nudging
          onPick={onPick}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: /^Desligar o loop de Tema/ }).className).toMatch(
      /nudge/,
    );
  });
});
