import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';

import { AudioEngine } from '../../audio/AudioEngine';
import { fakeAudio } from '../../test/audio';
import { makeSession } from '../../test/fixtures';
import { testQueryClient } from '../../test/render';
import { ToastProvider } from '../../ui/Toast';
import { TrainingPopover } from './TrainingDialogs';

function renderPopover(limit?: () => number | null) {
  const engine = new AudioEngine({ ...fakeAudio().options, tickMs: 25 });
  render(
    <QueryClientProvider client={testQueryClient()}>
      <ToastProvider>
        <TrainingPopover
          session={makeSession({ stems: ['vocals', 'drums', 'bass', 'other'], bpm: 120 })}
          engine={engine}
          open
          onOpen={() => undefined}
          onClose={() => undefined}
          limit={limit}
        />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return screen.getByRole('dialog', { name: 'Treino' });
}

describe('TrainingPopover (PC)', () => {
  it('a altura máxima vai até o rodapé de atalhos, com folga', () => {
    // No jsdom o topo da janelinha é 0: com o rodapé em 500, sobram 500 − 16 de folga.
    const dialog = renderPopover(() => 500);
    expect(dialog).toHaveStyle({ maxHeight: '484px' });
  });

  it('com o rodapé escondido e sem medida, vale o teto do CSS', () => {
    const dialog = renderPopover(() => null);
    expect(dialog.style.maxHeight).toBe('');
  });

  it('as teclas do Treino passam pelo diálogo (data-training-shortcuts)', () => {
    const dialog = renderPopover();
    expect(dialog).toHaveAttribute('data-training-shortcuts');
  });
});
