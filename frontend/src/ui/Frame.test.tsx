import { render, screen } from '@testing-library/react';

import { Frame } from './Frame';

describe('Frame', () => {
  it('moldura laranja por padrão e vermelha na falha', () => {
    const { rerender } = render(<Frame data-testid="f">Música</Frame>);
    const frame = screen.getByTestId('f');
    expect(frame).toHaveTextContent('Música');
    expect(frame).toHaveClass('frame');
    expect(frame).not.toHaveClass('bad');
    rerender(
      <Frame data-testid="f" tone="bad">
        Música
      </Frame>,
    );
    expect(screen.getByTestId('f')).toHaveClass('bad');
  });
});
