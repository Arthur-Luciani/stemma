import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';

import { AudioEngine } from '../../audio/AudioEngine';
import type { Ramp } from '../../audio/ramp';
import { fakeAudio } from '../../test/audio';
import { strings } from '../../strings';
import { makeSession } from '../../test/fixtures';
import { handleSummary } from './training';
import { TrainingHandle } from './TrainingHandle';
import { TrainingDrag, TrainingDragContext } from './trainingDrag';

const ramp: Ramp = { bpm: 120, start: 96, step: 5, end: 120 };

describe('handleSummary', () => {
  it('no original, sem rampa nem clique, não há resumo', () => {
    expect(handleSummary(100, 120, null, false)).toBeNull();
  });

  it('velocidade fora do original em BPM (ou em %, sem BPM)', () => {
    expect(handleSummary(110, 120, null, false)).toBe('132 BPM');
    expect(handleSummary(85, null, null, false)).toBe('85%');
  });

  it('o clique entra depois, mesmo no original', () => {
    expect(handleSummary(110, 120, null, true)).toBe('132 BPM · Clique');
    expect(handleSummary(100, 120, null, true)).toBe('Clique');
  });

  it('a rampa mostra a faixa que ela percorre, não a velocidade de agora', () => {
    expect(handleSummary(80, 120, ramp, false)).toBe('96 → 120 BPM');
    expect(handleSummary(90, 120, ramp, true)).toBe('96 → 120 BPM · Clique');
    expect(handleSummary(70, null, { ...ramp, bpm: null, start: 70, end: 100 }, false)).toBe(
      '70 → 100%',
    );
  });
});

describe('strings.training.handleAria', () => {
  it('lê o resumo por extenso', () => {
    const open = 'Tocar ou arrastar para cima abre o painel.';
    expect(strings.training.handleAria(null)).toBe(`Treino. ${open}`);
    expect(strings.training.handleAria('132 BPM · Clique')).toBe(
      `Treino: 132 BPM, Clique. ${open}`,
    );
    expect(strings.training.handleAria('96 → 120 BPM')).toBe(`Treino: 96 até 120 BPM. ${open}`);
  });
});

function Search() {
  return <output data-testid="search">{useLocation().search}</output>;
}

describe('TrainingHandle', () => {
  const idle = 'Treino. Tocar ou arrastar para cima abre o painel.';

  it('sem engine mostra o que há dentro; o toque abre a gaveta pela URL (?treino=1)', async () => {
    render(
      <MemoryRouter initialEntries={['/sessions/x?view=trechos']}>
        <TrainingHandle session={makeSession({ bpm: 120 })} engine={null} />
        <Search />
      </MemoryRouter>,
    );
    const handle = screen.getByRole('button', { name: idle });
    expect(handle).toHaveTextContent('Treino');
    expect(handle).toHaveTextContent(strings.training.handleIdle);
    expect(handle).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(handle);
    expect(screen.getByTestId('search')).toHaveTextContent('?view=trechos&treino=1');
    expect(handle).toHaveAttribute('aria-expanded', 'true');
  });

  it('Enter e Espaço também abrem (acessível pelo teclado)', async () => {
    render(
      <MemoryRouter initialEntries={['/sessions/x']}>
        <TrainingHandle session={makeSession({ bpm: 120 })} engine={null} />
        <Search />
      </MemoryRouter>,
    );
    const handle = screen.getByRole('button', { name: idle });
    handle.focus();
    await userEvent.keyboard('{Enter}');
    expect(screen.getByTestId('search')).toHaveTextContent('?treino=1');
  });

  it('com o Treino ativo, o selo laranja mostra o resumo e o ícone enche de tinta', () => {
    const engine = new AudioEngine(fakeAudio().options);
    engine.setSpeed(0.8);
    render(
      <MemoryRouter>
        <TrainingHandle session={makeSession({ bpm: 120 })} engine={engine} />
      </MemoryRouter>,
    );
    const handle = screen.getByRole('button', {
      name: 'Treino: 96 BPM. Tocar ou arrastar para cima abre o painel.',
    });
    expect(handle.querySelector('[data-seal]')).toHaveTextContent('96 BPM');
    expect(handle).not.toHaveTextContent(strings.training.handleIdle);
    expect(handle.className).toMatch(/\bon\b/);
  });
});

describe('arrastar o puxador (#249)', () => {
  const key = { pointerId: 1, button: 0 };

  function setup(height = 600) {
    const drag = new TrainingDrag();
    drag.setHeight(height);
    render(
      <MemoryRouter initialEntries={['/sessions/x']}>
        <TrainingDragContext.Provider value={drag}>
          <TrainingHandle session={makeSession({ bpm: 120 })} engine={null} />
        </TrainingDragContext.Provider>
        <Search />
      </MemoryRouter>,
    );
    const handle = screen.getByRole('button', { name: /^Treino/ });
    vi.spyOn(handle, 'getBoundingClientRect').mockReturnValue({ top: 700 } as DOMRect);
    return { drag, handle };
  }

  it('um arrasto curto e devagar não abre; o toque que vem depois do arrasto não conta', () => {
    const { drag, handle } = setup();
    vi.spyOn(performance, 'now').mockReturnValueOnce(0).mockReturnValue(1000);
    fireEvent.pointerDown(handle, { ...key, clientY: 740 });
    fireEvent.pointerMove(handle, { ...key, clientY: 735 });
    expect(drag.dragging).toBe(false);
    fireEvent.pointerMove(handle, { ...key, clientY: 700 });
    expect(drag.dragging).toBe(true);
    fireEvent.pointerUp(handle, { ...key, clientY: 700 });
    expect(drag.dragging).toBe(false);
    expect(drag.decided).toBe('close');
    fireEvent.click(handle);
    expect(screen.getByTestId('search')).toHaveTextContent('');
    vi.restoreAllMocks();
  });

  it('puxar além de 38% da altura, ou rápido, abre pela URL', () => {
    const { drag, handle } = setup();
    fireEvent.pointerDown(handle, { ...key, clientY: 740 });
    fireEvent.pointerMove(handle, { ...key, clientY: 300 });
    expect(drag.dragging).toBe(true);
    fireEvent.pointerUp(handle, { ...key, clientY: 300 });
    expect(drag.decided).toBe('open');
    expect(screen.getByTestId('search')).toHaveTextContent('?treino=1');
  });

  it('arrastar para baixo a partir do puxador não faz nada', () => {
    const { drag, handle } = setup();
    fireEvent.pointerDown(handle, { ...key, clientY: 740 });
    fireEvent.pointerMove(handle, { ...key, clientY: 790 });
    expect(drag.dragging).toBe(false);
  });
});

describe('TrainingDrag (canal de arrasto)', () => {
  const start = (source: 'handle' | 'sheet', top: number) => {
    const drag = new TrainingDrag();
    drag.setHeight(600);
    // A janela do jsdom tem 768 px de altura: a gaveta aberta começa em 168.
    drag.begin(source, top, 0, 0);
    return drag;
  };

  it('a borda de cima da gaveta acompanha o dedo, sem passar dos limites', () => {
    const drag = start('handle', 712);
    drag.move(-100, 0, 500);
    // 712 − 100 − 168 = 444 px abaixo da posição aberta.
    expect(drag.offset).toBe(444);
    expect(drag.progress).toBeCloseTo(1 - 444 / 600);
    drag.move(-900, 0, 1000);
    expect(drag.offset).toBe(0);
    drag.move(300, 0, 1500);
    expect(drag.offset).toBe(600);
  });

  it('do puxador: passou de 38% abre; senão fecha; subir rápido abre', () => {
    let drag = start('handle', 712);
    drag.move(-300, 0, 1000);
    expect(drag.end()).toBe('open');
    drag = start('handle', 712);
    drag.move(-150, 0, 1000);
    expect(drag.end()).toBe('close');
    drag = start('handle', 712);
    drag.move(-60, 0, 40);
    expect(drag.end()).toBe('open');
  });

  it('da alça da gaveta: desceu 28% fecha; senão volta; descer rápido fecha', () => {
    let drag = start('sheet', 168);
    drag.move(200, 0, 1000);
    expect(drag.end()).toBe('close');
    drag = start('sheet', 168);
    drag.move(100, 0, 1000);
    expect(drag.end()).toBe('open');
    drag = start('sheet', 168);
    drag.move(40, 0, 50);
    expect(drag.end()).toBe('close');
  });

  it('ao soltar avisa a posição de partida e guarda a decisão até a URL alcançar', () => {
    const drag = start('handle', 712);
    const released = vi.fn();
    drag.onRelease(released);
    drag.move(-300, 0, 1000);
    drag.end();
    expect(released).toHaveBeenCalledWith(244);
    expect(drag.decided).toBe('open');
    drag.settle();
    expect(drag.decided).toBeNull();
  });
});
