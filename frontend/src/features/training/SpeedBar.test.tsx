import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';

import { SpeedBar } from './SpeedBar';

/** Retângulo de 224×44 em (0, 0): com meio polegar de 12 px, 50% fica em x=12 e 150% em x=212. */
function stubRect(el: Element) {
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    right: 224,
    bottom: 44,
    width: 224,
    height: 44,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
}

/** `pointerdown` com o relógio do toque na mão (o `timeStamp` do evento é só de leitura). */
function tapAt(el: Element, { x, time, id }: { x: number; time: number; id: number }) {
  const event = new MouseEvent('pointerdown', {
    bubbles: true,
    clientX: x,
    clientY: 20,
    button: 0,
  });
  Object.defineProperty(event, 'pointerId', { value: id });
  Object.defineProperty(event, 'timeStamp', { value: time });
  fireEvent(el, event);
}

function Controlled({
  initial = 100,
  bpm = 120,
  touch = true,
}: {
  initial?: number;
  bpm?: number | null;
  touch?: boolean;
}) {
  const [pct, setPct] = useState(initial);
  return <SpeedBar pct={pct} bpm={bpm} onChange={setPct} touch={touch} />;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('SpeedBar', () => {
  it('mostra o BPM em destaque, a linha de apoio e a faixa em BPM', () => {
    render(<Controlled initial={110} />);
    expect(screen.getByText('132')).toBeInTheDocument();
    expect(screen.getByText('110% · original 120')).toBeInTheDocument();
    expect(screen.getByText('60 BPM')).toBeInTheDocument();
    expect(screen.getByText('120 · original')).toBeInTheDocument();
    expect(screen.getByText('180')).toBeInTheDocument();
    const slider = screen.getByRole('slider');
    expect(slider).toHaveAttribute('aria-valuemin', '50');
    expect(slider).toHaveAttribute('aria-valuemax', '150');
    expect(slider).toHaveAttribute('aria-valuenow', '110');
  });

  it('sem BPM medido, fica em %', () => {
    render(<Controlled initial={80} bpm={null} />);
    expect(screen.getByText('Velocidade em % (sem BPM medido)')).toBeInTheDocument();
    expect(screen.getByText('80% do original')).toBeInTheDocument();
    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.getByText('150%')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aumentar 5 por cento' })).toBeInTheDocument();
  });

  it('− e + andam 1 BPM por vez', () => {
    render(<Controlled initial={100} />);
    fireEvent.click(screen.getByRole('button', { name: 'Aumentar 1 BPM' }));
    expect(screen.getByText('121')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Diminuir 1 BPM' }));
    fireEvent.click(screen.getByRole('button', { name: 'Diminuir 1 BPM' }));
    expect(screen.getByText('119')).toBeInTheDocument();
  });

  it('a dica de voltar ao original só aparece fora do original', () => {
    const { rerender } = render(<SpeedBar pct={100} bpm={120} onChange={vi.fn()} touch />);
    expect(screen.queryByText(/Toque duas vezes/)).not.toBeInTheDocument();
    rerender(<SpeedBar pct={90} bpm={120} onChange={vi.fn()} touch />);
    expect(
      screen.getByText('Toque duas vezes na barra para voltar ao original'),
    ).toBeInTheDocument();
    rerender(<SpeedBar pct={90} bpm={120} onChange={vi.fn()} touch={false} />);
    expect(screen.getByText(/Clique duas vezes na barra ou aperte 0/)).toBeInTheDocument();
  });

  it('acima de 130% aparece o aviso leve; em 130% não', () => {
    const { rerender } = render(<SpeedBar pct={130} bpm={120} onChange={vi.fn()} touch />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    rerender(<SpeedBar pct={131} bpm={120} onChange={vi.fn()} touch />);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Acima de 130% o som pode ficar menos limpo.',
    );
  });

  it('toque e arrasto escolhem a velocidade (cai no BPM inteiro)', () => {
    render(<Controlled initial={100} />);
    const slider = screen.getByRole('slider');
    stubRect(slider);
    // x=112 é o meio: 100%.
    fireEvent.pointerDown(slider, { clientX: 162, pointerId: 1, button: 0 });
    expect(screen.getByText('150')).toBeInTheDocument();
    expect(slider).toHaveAttribute('aria-valuenow', '125');
    fireEvent.pointerMove(slider, { clientX: 12, pointerId: 1 });
    expect(slider).toHaveAttribute('aria-valuenow', '50');
    expect(screen.getByText('60')).toBeInTheDocument();
  });

  it('dois toques na barra voltam ao original, sem o segundo seguir o dedo', () => {
    render(<Controlled initial={100} />);
    const slider = screen.getByRole('slider');
    stubRect(slider);
    tapAt(slider, { x: 60, time: 1000, id: 1 });
    fireEvent.pointerUp(slider, { clientX: 60, pointerId: 1 });
    expect(slider).toHaveAttribute('aria-valuenow', '74');
    tapAt(slider, { x: 62, time: 1200, id: 2 });
    expect(slider).toHaveAttribute('aria-valuenow', '100');
    expect(screen.getByText('120')).toBeInTheDocument();
    // Mover depois do segundo toque não faz nada (não há captura).
    fireEvent.pointerMove(slider, { clientX: 200, pointerId: 2 });
    expect(slider).toHaveAttribute('aria-valuenow', '100');
  });

  it('dois toques devagar ou longe um do outro são dois ajustes', () => {
    render(<Controlled initial={100} />);
    const slider = screen.getByRole('slider');
    stubRect(slider);
    tapAt(slider, { x: 60, time: 1000, id: 1 });
    fireEvent.pointerUp(slider, { clientX: 60, pointerId: 1 });
    // Rápido, mas longe: outro ajuste.
    tapAt(slider, { x: 200, time: 1100, id: 2 });
    expect(slider).toHaveAttribute('aria-valuenow', '144');
    fireEvent.pointerUp(slider, { clientX: 200, pointerId: 2 });
    // Perto, mas devagar: outro ajuste.
    tapAt(slider, { x: 202, time: 1500, id: 3 });
    expect(slider).not.toHaveAttribute('aria-valuenow', '100');
  });

  it('setas, Page e Home/End mexem na velocidade e não chegam aos atalhos do mixer', () => {
    const outer = vi.fn();
    render(
      <div onKeyDown={outer}>
        <Controlled initial={100} />
      </div>,
    );
    const slider = screen.getByRole('slider');
    slider.focus();
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(screen.getByText('121')).toBeInTheDocument();
    fireEvent.keyDown(slider, { key: 'PageUp' });
    expect(slider).toHaveAttribute('aria-valuenow', '111');
    fireEvent.keyDown(slider, { key: 'End' });
    expect(slider).toHaveAttribute('aria-valuenow', '150');
    fireEvent.keyDown(slider, { key: 'Home' });
    expect(slider).toHaveAttribute('aria-valuenow', '50');
    expect(outer).not.toHaveBeenCalled();
  });
});
