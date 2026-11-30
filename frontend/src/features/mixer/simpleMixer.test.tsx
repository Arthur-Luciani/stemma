import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { MixPreset } from '../../api/types';
import type { AudioEngine } from '../../audio/AudioEngine';
import { makeDefaultPresets, makePreset } from '../../test/fixtures';
import { JumpGrid } from './JumpGrid';
import { PresetKeys } from './PresetKeys';
import { simplePresets } from './presets';
import { sectionAt, type JumpSection } from './sections';

const presets = makeDefaultPresets();
const named = (name: string): MixPreset => {
  const found = presets.find((p) => p.name === name);
  if (!found) throw new Error(name);
  return found;
};

describe('simplePresets', () => {
  it('pega os 3 primeiros visíveis, na ordem do usuário', () => {
    const list = [
      { ...named('Original') },
      { ...named('Sem voz'), visible: false },
      ...presets.slice(2),
    ];
    expect(simplePresets(list, named('Sem bateria')).keys.map((p) => p.name)).toEqual([
      'Original',
      'Sem bateria',
      'Sem baixo',
    ]);
    expect(simplePresets(list, named('Sem bateria')).aside).toBeNull();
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
});

describe('Ir para', () => {
  const sections: JumpSection[] = [
    { id: '1', name: 'Intro', a: 0, b: 41 },
    { id: '2', name: 'Tema', a: 41, b: 130 },
    { id: '3', name: 'Solo de piano', a: 241, b: 333 },
    { id: '4', name: 'Solo de bateria', a: 432, b: 485 },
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
    render(
      <JumpGrid
        sections={sections}
        engine={engine as unknown as AudioEngine}
        onJump={(seconds) => {
          engine.seek(seconds);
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
    render(
      <JumpGrid
        sections={sections}
        engine={engine as unknown as AudioEngine}
        onJump={(seconds) => {
          engine.seek(seconds);
        }}
      />,
    );
    const tema = screen.getByRole('button', { name: 'Ir para Tema, em 0:41' });
    await waitFor(() => {
      expect(tema).toHaveAttribute('aria-current', 'true');
    });
    expect(tema).toHaveTextContent('0:41 · agora');

    await userEvent.click(screen.getByRole('button', { name: 'Ir para Solo de bateria, em 7:12' }));
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Ir para Solo de bateria, em 7:12' }),
      ).toHaveAttribute('aria-current', 'true');
    });
    expect(tema).not.toHaveAttribute('aria-current');
  });

  it('sem trechos, mostra onde eles vão aparecer', () => {
    render(<JumpGrid sections={[]} engine={null} onJump={vi.fn()} />);
    expect(screen.getByText('Os trechos que você marcar aparecem aqui')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
