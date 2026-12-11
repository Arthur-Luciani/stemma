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
  ...over,
});

const engineFor = () => new AudioEngine(fakeAudio().options);

describe('ClickSection', () => {
  it('liga o clique e mostra a contagem de 1 compasso', async () => {
    const engine = engineFor();
    render(<ClickSection engine={engine} tempo={tempo()} />);
    expect(screen.queryByRole('switch', { name: t.countAria })).toBeNull();
    await userEvent.click(screen.getByRole('switch', { name: t.switchAria }));
    expect(engine.clickSettings.enabled).toBe(true);
    expect(screen.getByText(t.subOn)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('switch', { name: t.countAria }));
    expect(engine.clickSettings.countIn).toBe(true);
  });

  it('sem batidas medidas o clique fica indisponível, com a explicação', () => {
    render(<ClickSection engine={engineFor()} tempo={tempo({ hasBeats: false })} />);
    expect(screen.getByText(t.subNone)).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: t.switchAria })).toBeDisabled();
  });

  it('enquanto mede avisa que está medindo', () => {
    render(
      <ClickSection engine={engineFor()} tempo={tempo({ hasBeats: null, measuringBeats: true })} />,
    );
    expect(screen.getByText(t.subMeasuring)).toBeInTheDocument();
  });
});
