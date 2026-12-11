import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { strings } from '../../strings';
import { ClickLane } from './ClickLane';

describe('ClickLane', () => {
  it('mostra o volume e o mudo troca', async () => {
    const onMute = vi.fn();
    render(<ClickLane click={{ volume: 70, mute: false }} onVolume={vi.fn()} onMute={onMute} />);
    expect(screen.getByText('70%')).toBeInTheDocument();
    expect(
      screen.getByRole('slider', { name: strings.training.click.laneVolume }),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: strings.mixer.mute(strings.training.click.lane) }),
    );
    expect(onMute).toHaveBeenCalledOnce();
  });

  it('muda o volume pelo teclado', async () => {
    const onVolume = vi.fn();
    render(<ClickLane click={{ volume: 70, mute: false }} onVolume={onVolume} onMute={vi.fn()} />);
    screen.getByRole('slider').focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(onVolume).toHaveBeenCalled();
  });

  it('mudo apaga o valor', () => {
    render(<ClickLane click={{ volume: 70, mute: true }} onVolume={vi.fn()} onMute={vi.fn()} />);
    expect(screen.getByText(strings.mixer.mixing.muted)).toBeInTheDocument();
  });
});
