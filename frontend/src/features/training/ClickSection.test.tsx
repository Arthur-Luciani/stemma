import { readFileSync } from 'node:fs';

import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AudioEngine } from '../../audio/AudioEngine';
import { fakeAudio } from '../../test/audio';
import { strings } from '../../strings';
import { ClickSection } from './ClickSection';
import type { Tempo } from './useTraining';

const t = strings.training.click;

const tempo = (over: Partial<Tempo> = {}): Tempo => ({
  bpm: 120,
  status: 'high',
  measuring: false,
  measuringBeats: false,
  hasBeats: true,
  save: () => undefined,
  saving: false,
  downbeatOffset: 0,
  saveDownbeat: () => undefined,
  ...over,
});

const engineFor = () => new AudioEngine(fakeAudio().options);

describe('ClickSection (teclas, #249)', () => {
  it('a tecla Clique liga e desliga; a Contagem só vale com ele ligado', async () => {
    const engine = engineFor();
    render(<ClickSection engine={engine} tempo={tempo()} desktop={false} />);
    const click = screen.getByRole('button', { name: t.aria });
    const count = screen.getByRole('button', { name: t.countAria });
    expect(click).toHaveAttribute('aria-pressed', 'false');
    expect(count).toBeDisabled();
    expect(count).toHaveTextContent(t.countOff);
    await userEvent.click(click);
    expect(engine.clickSettings.enabled).toBe(true);
    expect(click).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(t.subOn)).toBeInTheDocument();
    expect(count).toBeEnabled();
    expect(count).toHaveTextContent(t.countOn);
    expect(engine.clickSettings.countIn).toBe(false);
    await userEvent.click(count);
    expect(engine.clickSettings.countIn).toBe(true);
    expect(count).toHaveTextContent(t.countOn);
    expect(count).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(click);
    expect(engine.clickSettings.enabled).toBe(false);
  });

  it('no PC o apoio manda para a faixa Clique e a tecla mostra o atalho C', async () => {
    render(<ClickSection engine={engineFor()} tempo={tempo()} desktop />);
    await userEvent.click(screen.getByRole('button', { name: t.ariaPc }));
    expect(screen.getByText(t.subOnPc)).toBeInTheDocument();
    expect(screen.getByText('C')).toBeInTheDocument();
  });

  it('sem batidas medidas o clique fica indisponível, com a explicação fora da tecla', () => {
    render(
      <ClickSection engine={engineFor()} tempo={tempo({ hasBeats: false })} desktop={false} />,
    );
    const note = screen.getByText(t.subNone);
    expect(note.tagName).toBe('P');
    expect(screen.getByRole('button', { name: t.aria })).toBeDisabled();
  });

  it('enquanto mede avisa que está medindo', () => {
    render(
      <ClickSection
        engine={engineFor()}
        tempo={tempo({ hasBeats: null, measuringBeats: true })}
        desktop={false}
      />,
    );
    expect(screen.getByText(t.subMeasuring)).toBeInTheDocument();
  });

  it('o Tempo 1 só aparece com o clique ligado', async () => {
    render(<ClickSection engine={engineFor()} tempo={tempo()} desktop={false} />);
    expect(screen.queryByRole('group', { name: t.beatOneGroup })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: t.aria }));
    const group = screen.getByRole('group', { name: t.beatOneGroup });
    expect(group.children).toHaveLength(4);
    expect(screen.getByText(t.beatOneAsDetected)).toBeInTheDocument();
    expect(screen.getByText(t.beatOneHint)).toBeInTheDocument();
  });

  it('as quatro teclas ficam no lugar: a do Tempo 1 tem o número 1 e a borda laranja', () => {
    const engine = engineFor();
    engine.setClickEnabled(true);
    render(<ClickSection engine={engine} tempo={tempo({ downbeatOffset: 2 })} desktop={false} />);
    const keys = screen.getByRole('group', { name: t.beatOneGroup }).children;
    // Offset 2: a terceira tecla abre o compasso; as outras contam a partir dela.
    expect(Array.from(keys).map((key) => key.textContent)).toEqual(['3', '4', '1', '2']);
    expect(keys[2]).toHaveAccessibleName(t.beatKeyOne(1));
    expect(keys[2]?.className).toMatch(/one/);
    expect(keys[0]).toHaveAccessibleName(t.beatKey(3, false));
    expect(screen.getByText(t.beatOneShifted(2))).toBeInTheDocument();
  });

  it('tocar numa tecla faz dela o Tempo 1 (a que já é o 1 não grava de novo)', async () => {
    const save = vi.fn();
    const engine = engineFor();
    engine.setClickEnabled(true);
    render(<ClickSection engine={engine} tempo={tempo({ saveDownbeat: save })} desktop={false} />);
    await userEvent.click(screen.getByRole('button', { name: t.beatKey(3, false) }));
    expect(save).toHaveBeenCalledExactlyOnceWith(2);
    await userEvent.click(screen.getByRole('button', { name: t.beatKeyOne(1) }));
    expect(save).toHaveBeenCalledOnce();
  });

  it('no PC a dica e o rótulo da tecla falam de Enter', () => {
    const engine = engineFor();
    engine.setClickEnabled(true);
    render(<ClickSection engine={engine} tempo={tempo()} desktop />);
    expect(screen.getByText(t.beatOneHintPc)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: t.beatKey(2, true) })).toBeInTheDocument();
  });

  it('as teclas acendem com a batida de agora, fora do React, e apagam ao parar', () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
    const engine = engineFor();
    engine.setClickEnabled(true);
    let slot: number | null = 1;
    vi.spyOn(engine, 'beatSlot').mockImplementation(() => slot);
    render(<ClickSection engine={engine} tempo={tempo()} desktop={false} />);
    const keys = Array.from(screen.getByRole('group', { name: t.beatOneGroup }).children);
    const lit = () => keys.map((key) => /\bcur\b/.test(key.className));
    expect(lit()).toEqual([false, false, false, false]);
    act(() => frames.shift()?.(0));
    expect(lit()).toEqual([false, true, false, false]);
    slot = 2;
    act(() => frames.shift()?.(16));
    expect(lit()).toEqual([false, false, true, false]);
    slot = null;
    act(() => frames.shift()?.(32));
    expect(lit()).toEqual([false, false, false, false]);
    vi.unstubAllGlobals();
  });

  it('o toque nas teclas tem alvo de pelo menos 44 px', () => {
    const css = readFileSync('src/features/training/ClickSection.module.css', 'utf8');
    expect(css).toMatch(/\.row > \*\s*{[^}]*height: 64px/);
    expect(css).toMatch(/\.beats > \.beat\s*{[^}]*height: 52px/);
    expect(readFileSync('src/features/training/Key.module.css', 'utf8')).toMatch(
      /min-height: var\(--touch-min\)/,
    );
  });
});
