import { act, fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';

import { usePresence } from './usePresence';

function Box({ open, animated }: { open: boolean; animated: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const { mounted, closing } = usePresence(open, ref);
  if (!mounted) return null;
  return (
    <div
      ref={ref}
      data-testid="box"
      data-closing={closing}
      style={animated ? { animationName: 'sai' } : undefined}
    />
  );
}

describe('usePresence', () => {
  it('sem animação de saída (jsdom, menos movimento), desmonta na hora', () => {
    const { rerender } = render(<Box open animated={false} />);
    rerender(<Box open={false} animated={false} />);
    expect(screen.queryByTestId('box')).toBeNull();
  });

  it('com animação, fica montado fechando até o animationend', () => {
    const { rerender } = render(<Box open animated />);
    rerender(<Box open={false} animated />);
    const box = screen.getByTestId('box');
    expect(box).toHaveAttribute('data-closing', 'true');
    act(() => {
      fireEvent.animationEnd(box);
    });
    expect(screen.queryByTestId('box')).toBeNull();
  });

  it('abrir de novo no meio da saída cancela a saída', () => {
    const { rerender } = render(<Box open animated />);
    rerender(<Box open={false} animated />);
    rerender(<Box open animated />);
    expect(screen.getByTestId('box')).toHaveAttribute('data-closing', 'false');
  });
});
