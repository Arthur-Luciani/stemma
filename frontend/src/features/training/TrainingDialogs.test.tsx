import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';

import { AudioEngine } from '../../audio/AudioEngine';
import { fakeAudio } from '../../test/audio';
import { makeSession } from '../../test/fixtures';
import { testQueryClient } from '../../test/render';
import { ToastProvider } from '../../ui/Toast';
import { TrainingPopover } from './TrainingDialogs';

function renderPopover(limit?: () => number | null, anchorLeft = 0) {
  if (anchorLeft) {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      return (this.className.includes('anchor')
        ? { left: anchorLeft }
        : { top: 0 }) as unknown as DOMRect;
    });
  }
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
  afterEach(() => {
    vi.restoreAllMocks();
    window.innerWidth = 1024;
  });

  it('a altura máxima vai até o rodapé de atalhos, com folga', () => {
    // No jsdom o topo da janelinha é 0: com o rodapé em 500, sobram 500 − 16 de folga.
    const dialog = renderPopover(() => 500);
    expect(dialog).toHaveStyle({ maxHeight: '484px' });
  });

  it('com o rodapé escondido e sem medida, vale o teto do CSS', () => {
    const dialog = renderPopover(() => null);
    expect(dialog.style.maxHeight).toBe('');
  });

  it('tem 720 px, em duas colunas, quando cabe na janela', () => {
    window.innerWidth = 1366;
    const dialog = renderPopover(() => 500, 300);
    expect(dialog).toHaveStyle({ width: '720px', left: '0px' });
  });

  it('numa janela estreita desliza para a esquerda até caber, com a folga da borda', () => {
    window.innerWidth = 900;
    const dialog = renderPopover(() => 500, 600);
    // O botão está em 600: para a borda direita ficar a 24 px da tela, a janelinha começa em 156.
    expect(dialog).toHaveStyle({ width: '720px', left: '-444px' });
  });

  it('só encolhe se a tela for menor que a janelinha', () => {
    window.innerWidth = 600;
    const dialog = renderPopover(() => 500, 400);
    expect(dialog).toHaveStyle({ width: '552px', left: '-376px' });
  });

  it('as teclas do Treino passam pelo diálogo (data-training-shortcuts)', () => {
    const dialog = renderPopover();
    expect(dialog).toHaveAttribute('data-training-shortcuts');
  });
});
