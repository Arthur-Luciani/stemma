import { readFileSync } from 'node:fs';

import { render, screen } from '@testing-library/react';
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

describe('ClickSection', () => {
  it('liga o clique e mostra a contagem de 1 compasso', async () => {
    const engine = engineFor();
    render(<ClickSection engine={engine} tempo={tempo()} desktop={false} />);
    expect(screen.queryByRole('switch', { name: t.countAria })).toBeNull();
    await userEvent.click(screen.getByRole('switch', { name: t.switchAria }));
    expect(engine.clickSettings.enabled).toBe(true);
    expect(screen.getByText(t.subOn)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('switch', { name: t.countAria }));
    expect(engine.clickSettings.countIn).toBe(true);
  });

  it('no PC o apoio manda para a faixa Clique do mixer', async () => {
    render(<ClickSection engine={engineFor()} tempo={tempo()} desktop />);
    await userEvent.click(screen.getByRole('switch', { name: t.switchAria }));
    expect(screen.getByText(t.subOnPc)).toBeInTheDocument();
    expect(screen.getByText(t.subOnPc)).toHaveTextContent('volume na faixa Clique');
  });

  it('sem batidas medidas o clique fica indisponível, com a explicação', () => {
    render(
      <ClickSection engine={engineFor()} tempo={tempo({ hasBeats: false })} desktop={false} />,
    );
    expect(screen.getByText(t.subNone)).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: t.switchAria })).toBeDisabled();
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
    await userEvent.click(screen.getByRole('switch', { name: t.switchAria }));
    expect(screen.getByRole('group', { name: t.beatOneGroup })).toBeInTheDocument();
    expect(screen.getByText(t.beatOneAsDetected)).toBeInTheDocument();
  });

  it('‹ e › andam o Tempo 1 uma batida, em círculo de 0 a 3', async () => {
    const save = vi.fn();
    const engine = engineFor();
    engine.setClickEnabled(true);
    const { rerender } = render(
      <ClickSection engine={engine} tempo={tempo({ saveDownbeat: save })} desktop={false} />,
    );
    await userEvent.click(screen.getByRole('button', { name: t.beatOnePrev }));
    expect(save).toHaveBeenLastCalledWith(3);
    await userEvent.click(screen.getByRole('button', { name: t.beatOneNext }));
    expect(save).toHaveBeenLastCalledWith(1);
    rerender(
      <ClickSection
        engine={engine}
        tempo={tempo({ saveDownbeat: save, downbeatOffset: 3 })}
        desktop={false}
      />,
    );
    expect(screen.getByText(t.beatOneShifted(3))).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: t.beatOneNext }));
    expect(save).toHaveBeenLastCalledWith(0);
  });

  it('Aqui marca a batida mais próxima da posição atual como Tempo 1', async () => {
    const save = vi.fn();
    const engine = engineFor();
    engine.setBeats({ times: [0.5, 1, 1.5, 2, 2.5, 3], phase: 0 });
    engine.setClickEnabled(true);
    engine.seek(2.45);
    render(<ClickSection engine={engine} tempo={tempo({ saveDownbeat: save })} desktop />);
    await userEvent.click(screen.getByRole('button', { name: t.beatOneHereAria }));
    // A batida mais próxima de 2,45 s é a de índice 4: (4 − 0) mod 4 = 0, já é o Tempo 1.
    expect(save).not.toHaveBeenCalled();
    engine.seek(1.55);
    await userEvent.click(screen.getByRole('button', { name: t.beatOneHereAria }));
    expect(save).toHaveBeenCalledWith(2);
  });

  it('os botões do Tempo 1 têm alvo de toque de 44 px', () => {
    const css = readFileSync('src/features/training/ClickSection.module.css', 'utf8');
    expect(css).toMatch(/\.step,\s*\.here\s*{[^}]*height: 44px/);
    expect(css).toMatch(/\.step\s*{[^}]*width: 44px/);
  });
});
