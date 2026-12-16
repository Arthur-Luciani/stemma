import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';

import { useUrlParam } from '../../app/useUrlParam';
import { AudioEngine } from '../../audio/AudioEngine';
import { fakeAudio } from '../../test/audio';
import { makeSession } from '../../test/fixtures';
import { testQueryClient } from '../../test/render';
import { ToastProvider } from '../../ui/Toast';
import { strings } from '../../strings';
import { TRAINING_PARAM } from './training';
import { TrainingDrawer } from './TrainingDrawer';
import { TrainingHandle } from './TrainingHandle';
import { TrainingDrag, TrainingDragContext } from './trainingDrag';

const session = makeSession({ stems: ['vocals', 'drums', 'bass', 'other'], bpm: 120 });

function Screen({ drag }: { drag: TrainingDrag }) {
  const [training, , close] = useUrlParam(TRAINING_PARAM);
  const engine = new AudioEngine(fakeAudio().options);
  return (
    <TrainingDragContext.Provider value={drag}>
      <TrainingHandle session={session} engine={engine} />
      <TrainingDrawer session={session} engine={engine} open={training !== null} onClose={close} />
    </TrainingDragContext.Provider>
  );
}

function setup(url = '/sessions/x') {
  const drag = new TrainingDrag();
  render(
    <QueryClientProvider client={testQueryClient()}>
      <ToastProvider>
        <MemoryRouter initialEntries={[url]}>
          <Screen drag={drag} />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { drag, handle: screen.getByRole('button', { name: /^Treino/ }) };
}

const dialog = () => screen.queryByRole('dialog', { name: strings.training.panelTitle });

describe('TrainingDrawer (celular, #249)', () => {
  it('fechada, não monta nada; aberta pela URL, o foco vai para "Fechar"', () => {
    setup('/sessions/x?treino=1');
    expect(dialog()).toBeInTheDocument();
    expect(screen.getByRole('button', { name: strings.training.closeAria })).toHaveFocus();
  });

  it('tocar no puxador abre; "Fechar" fecha e o foco volta ao puxador', async () => {
    const { handle } = setup();
    expect(dialog()).toBeNull();
    await userEvent.click(handle);
    expect(dialog()).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: strings.training.closeAria }));
    await waitFor(() => {
      expect(dialog()).toBeNull();
    });
    expect(handle).toHaveFocus();
  });

  it('Esc fecha', async () => {
    const { handle } = setup();
    await userEvent.click(handle);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => {
      expect(dialog()).toBeNull();
    });
  });

  it('o Tab fica preso na gaveta', async () => {
    const { handle } = setup();
    await userEvent.click(handle);
    await userEvent.tab({ shift: true });
    expect(dialog()?.contains(document.activeElement)).toBe(true);
  });

  it('o véu fecha a gaveta ao toque', async () => {
    const { handle } = setup();
    await userEvent.click(handle);
    await userEvent.click(screen.getByTestId('modal-scrim'));
    await waitFor(() => {
      expect(dialog()).toBeNull();
    });
  });

  it('arrastar o puxador monta a gaveta e, passando do limite, deixa-a aberta', async () => {
    const { drag, handle } = setup();
    drag.setHeight(600);
    vi.spyOn(handle, 'getBoundingClientRect').mockReturnValue({ top: 700 } as DOMRect);
    const key = { pointerId: 1, button: 0 };
    fireEvent.pointerDown(handle, { ...key, clientY: 740 });
    fireEvent.pointerMove(handle, { ...key, clientY: 400 });
    expect(dialog()).toBeInTheDocument();
    expect(dialog()?.parentElement).toHaveAttribute('data-drag', 'active');
    // A posição vai direto ao elemento, sem passar pelo React.
    expect(dialog()?.style.transform).toMatch(/^translateY\(/);
    fireEvent.pointerUp(handle, { ...key, clientY: 100 });
    await waitFor(() => {
      expect(dialog()?.parentElement).not.toHaveAttribute('data-drag');
    });
    expect(dialog()).toHaveAttribute('aria-modal', 'true');
    expect(dialog()?.style.transform).toBe('');
    vi.restoreAllMocks();
  });

  it('soltar antes do limite devolve a gaveta: nada fica aberto', async () => {
    const { drag, handle } = setup();
    drag.setHeight(600);
    vi.spyOn(handle, 'getBoundingClientRect').mockReturnValue({ top: 700 } as DOMRect);
    vi.spyOn(performance, 'now').mockReturnValueOnce(0).mockReturnValue(5000);
    const key = { pointerId: 1, button: 0 };
    fireEvent.pointerDown(handle, { ...key, clientY: 740 });
    fireEvent.pointerMove(handle, { ...key, clientY: 700 });
    expect(dialog()).toBeInTheDocument();
    fireEvent.pointerUp(handle, { ...key, clientY: 700 });
    await waitFor(() => {
      expect(dialog()).toBeNull();
    });
    expect(handle).toHaveAttribute('aria-expanded', 'false');
    vi.restoreAllMocks();
  });

  it('o selo e a alça: título, ícone e "Fechar" na alça de cima', async () => {
    const { handle } = setup();
    await userEvent.click(handle);
    expect(screen.getByRole('heading', { name: 'Treino' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: strings.training.closeAria })).toHaveTextContent(
      strings.training.close,
    );
  });
});
