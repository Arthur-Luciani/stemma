import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

import { formatDb } from '../../lib/format';
import { Fader } from './Fader';
import { MetricsBadge } from './MetricsBadge';
import type { MixPreset } from '../../api/types';
import { makeDefaultPresets, makeSection } from '../../test/fixtures';
import { MuteSoloButton } from './MuteSoloButton';
import { PanControl } from './PanControl';
import { AllPresetsPopover } from './AllPresetsPopover';
import { rulerTicks, useTimelineGesture } from './timeline';
import { TimeRuler } from './TimeRuler';

/** Retângulo de 200×40 em (0, 0) para o elemento (o jsdom não faz layout). */
function stubRect(el: Element) {
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    right: 200,
    bottom: 40,
    width: 200,
    height: 40,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
}

function ControlledFader({ initial = 50 }: { initial?: number }) {
  const [value, setValue] = useState(initial);
  return (
    <Fader value={value} onChange={setValue} label="Volume de Voz" color="var(--stem-vocals)" />
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Fader', () => {
  it('é um slider acessível que anda com o teclado', async () => {
    render(<ControlledFader />);
    const fader = screen.getByRole('slider', { name: 'Volume de Voz' });
    expect(fader).toHaveAttribute('aria-valuenow', '50');
    expect(fader).toHaveAttribute('aria-valuetext', '50%');
    fader.focus();
    await userEvent.keyboard('{ArrowRight}{ArrowRight}');
    expect(fader).toHaveAttribute('aria-valuenow', '52');
    await userEvent.keyboard('{PageDown}');
    expect(fader).toHaveAttribute('aria-valuenow', '42');
    await userEvent.keyboard('{Home}');
    expect(fader).toHaveAttribute('aria-valuenow', '0');
    await userEvent.keyboard('{End}{ArrowUp}');
    expect(fader).toHaveAttribute('aria-valuenow', '100');
  });

  it('arrastar leva ao ponto tocado', () => {
    render(<ControlledFader initial={30} />);
    const fader = screen.getByRole('slider');
    stubRect(fader);
    fireEvent.pointerDown(fader, { clientX: 50, pointerId: 1, button: 0 });
    expect(fader).toHaveAttribute('aria-valuenow', '25');
    fireEvent.pointerMove(fader, { clientX: 150, pointerId: 1 });
    expect(fader).toHaveAttribute('aria-valuenow', '75');
    fireEvent.pointerUp(fader, { clientX: 150, pointerId: 1 });
    // Sem captura, mover não muda nada.
    fireEvent.pointerMove(fader, { clientX: 10, pointerId: 1 });
    expect(fader).toHaveAttribute('aria-valuenow', '75');
  });

  it('duplo toque volta a 100%', () => {
    render(<ControlledFader initial={30} />);
    const fader = screen.getByRole('slider');
    stubRect(fader);
    fireEvent.pointerDown(fader, { clientX: 20, pointerId: 1, button: 0 });
    fireEvent.pointerUp(fader, { clientX: 20, pointerId: 1 });
    expect(fader).toHaveAttribute('aria-valuenow', '10');
    fireEvent.pointerDown(fader, { clientX: 20, pointerId: 2, button: 0 });
    expect(fader).toHaveAttribute('aria-valuenow', '100');
  });
});

describe('PanControl', () => {
  function ControlledPan({ variant }: { variant: 'slider' | 'wide' }) {
    const [value, setValue] = useState(0);
    return <PanControl value={value} onChange={setValue} label="Pan de Baixo" variant={variant} />;
  }

  it('mostra C/L/R e anda de 1% no teclado', async () => {
    render(<ControlledPan variant="slider" />);
    const pan = screen.getByRole('slider', { name: 'Pan de Baixo' });
    expect(pan).toHaveAttribute('aria-valuetext', 'C');
    pan.focus();
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}{ArrowLeft}');
    expect(pan).toHaveAttribute('aria-valuetext', 'L3');
    await userEvent.keyboard('{End}');
    expect(pan).toHaveAttribute('aria-valuetext', 'R100');
  });

  it('slider: clique leva ao ponto tocado', () => {
    render(<ControlledPan variant="slider" />);
    const pan = screen.getByRole('slider');
    stubRect(pan);
    fireEvent.pointerDown(pan, { clientX: 50, pointerId: 1, button: 0 });
    expect(pan).toHaveAttribute('aria-valuetext', 'L50');
  });

  it('duplo toque centraliza', () => {
    render(<ControlledPan variant="slider" />);
    const pan = screen.getByRole('slider');
    stubRect(pan);
    fireEvent.pointerDown(pan, { clientX: 150, pointerId: 1, button: 0 });
    fireEvent.pointerUp(pan, { clientX: 150, pointerId: 1 });
    expect(pan).toHaveAttribute('aria-valuetext', 'R50');
    fireEvent.pointerDown(pan, { clientX: 150, pointerId: 2, button: 0 });
    expect(pan).toHaveAttribute('aria-valuetext', 'C');
  });
});

describe('MuteSoloButton', () => {
  it('é um botão de alternar com rótulo do stem', async () => {
    const onToggle = vi.fn();
    render(<MuteSoloButton kind="solo" active stem="Bateria" onToggle={onToggle} />);
    const button = screen.getByRole('button', { name: 'Solo de Bateria' });
    expect(button).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(button);
    expect(onToggle).toHaveBeenCalledOnce();
  });
});

describe('AllPresetsPopover ("Todos · N" do PC, #116)', () => {
  const presets = makeDefaultPresets();
  const named = (name: string): MixPreset => {
    const found = presets.find((p) => p.name === name);
    if (!found) throw new Error(name);
    return found;
  };

  it('lista todos (os da Mixagem primeiro e marcados); clicar aplica e fecha', async () => {
    const onApply = vi.fn();
    render(
      <AllPresetsPopover
        presets={presets}
        active={named('Sem baixo')}
        onApply={onApply}
        onManage={vi.fn()}
      />,
    );
    await userEvent.click(
      screen.getByRole('button', { name: `Todos · ${String(presets.length)}` }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Todos os presets' });
    expect(within(dialog).getAllByRole('listitem')[0]).toHaveTextContent('Original');
    expect(
      within(dialog).getByRole('button', { name: /Original.*na Mixagem/ }),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /Sem baixo.*ativo/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: /Só voz/ }));
    expect(onApply).toHaveBeenCalledWith(named('Só voz'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('Gerenciar abre o painel; Esc fecha', async () => {
    const onManage = vi.fn();
    render(
      <AllPresetsPopover presets={presets} active={null} onApply={vi.fn()} onManage={onManage} />,
    );
    const trigger = screen.getByRole('button', { name: /Todos/ });
    await userEvent.click(trigger);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    await userEvent.click(trigger);
    await userEvent.click(screen.getByRole('button', { name: 'Gerenciar' }));
    expect(onManage).toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('TimeRuler (#116)', () => {
  it('marca o começo de cada trecho com o número, e o ativo fica destacado', () => {
    const intro = makeSection({ id: 'i', start_s: 0, end_s: 40 });
    const solo = makeSection({ id: 's', start_s: 120, end_s: 180 });
    const { container } = render(
      <TimeRuler duration={240} sections={[intro, solo]} activeId="s" />,
    );
    const marks = [...container.querySelectorAll('span')].filter((el) =>
      /^\d$/.test(el.textContent),
    );
    expect(marks.map((m) => m.textContent)).toEqual(['1', '2']);
    expect(marks[1]?.getAttribute('style')).toContain('50%');
    expect(marks[1]?.className).toMatch(/active/);
    expect(marks[0]?.className).not.toMatch(/active/);
  });
});

describe('MetricsBadge', () => {
  it('formata LUFS e dBTP (positivo em destaque) e mostra — sem medida', () => {
    expect(formatDb(-10.64)).toBe('−10.6');
    expect(formatDb(0.9, true)).toBe('+0.9');
    const { rerender } = render(<MetricsBadge metrics={{ lufs: -10.6, true_peak_db: 0.9 }} />);
    expect(screen.getByText('+0.9')).toHaveClass(/clip/);
    rerender(<MetricsBadge metrics={null} />);
    expect(screen.getAllByText('—')).toHaveLength(2);
  });
});

describe('linha do tempo', () => {
  it('rulerTicks escolhe o passo para caber até 8 marcas', () => {
    expect(rulerTicks(221)).toEqual([0, 30, 60, 90, 120, 150, 180, 210]);
    expect(rulerTicks(40)).toEqual([0, 10, 20, 30]);
    expect(rulerTicks(0)).toEqual([]);
  });

  function Timeline({
    onSeek,
    onScrub,
  }: {
    onSeek: () => void;
    onScrub: (s: number | null) => void;
  }) {
    const { handlers } = useTimelineGesture({ duration: 100, onSeek, onScrub });
    return <div data-testid="timeline" {...handlers} />;
  }

  it('toque faz seek; arrastar só move o cursor e faz seek ao soltar (sem loop)', () => {
    const onSeek = vi.fn();
    const onScrub = vi.fn();
    render(<Timeline onSeek={onSeek} onScrub={onScrub} />);
    const el = screen.getByTestId('timeline');
    stubRect(el);

    fireEvent.pointerDown(el, { clientX: 100, pointerId: 1, button: 0 });
    fireEvent.pointerUp(el, { clientX: 100, pointerId: 1 });
    expect(onSeek).toHaveBeenLastCalledWith(50);

    fireEvent.pointerDown(el, { clientX: 100, pointerId: 2, button: 0 });
    fireEvent.pointerMove(el, { clientX: 40, pointerId: 2 });
    expect(onScrub).toHaveBeenLastCalledWith(20);
    expect(onSeek).toHaveBeenCalledOnce();
    fireEvent.pointerUp(el, { clientX: 40, pointerId: 2 });
    expect(onScrub).toHaveBeenLastCalledWith(null);
    expect(onSeek).toHaveBeenLastCalledWith(20);

    fireEvent.pointerDown(el, { clientX: 100, pointerId: 3, button: 0 });
    fireEvent.pointerCancel(el, { pointerId: 3 });
    expect(onScrub).toHaveBeenLastCalledWith(null);
    expect(onSeek).toHaveBeenCalledTimes(2);
  });
});
