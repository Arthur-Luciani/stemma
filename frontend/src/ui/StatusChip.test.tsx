import { render, screen } from '@testing-library/react';

import { StatusChip } from './StatusChip';

describe('StatusChip', () => {
  it.each([
    ['draft', {}, 'Rascunho'],
    ['queued', { position: 2 }, 'Na fila · 2º'],
    ['queued', {}, 'Na fila'],
    ['separating', { progress: 61.6 }, 'Separando 62%'],
    ['downloading', { progress: 5 }, 'Baixando 5%'],
    ['ready', {}, 'Pronta'],
    ['failed', {}, 'Falhou'],
  ] as const)('%s → %s', (state, props, text) => {
    render(<StatusChip state={state} {...props} />);
    expect(screen.getByText(text)).toBeInTheDocument();
  });
});

describe('StatusChip: marca', () => {
  it.each([
    ['draft', 'hollow'],
    ['queued', 'hollow'],
    ['separating', 'half'],
    ['ready', null],
    ['failed', null],
  ] as const)('%s usa a forma %s', (state, shape) => {
    const { container } = render(<StatusChip state={state} />);
    const dot = container.querySelector('.dot');
    expect(dot).not.toBeNull();
    for (const other of ['hollow', 'half']) {
      expect(dot?.classList.contains(other)).toBe(other === shape);
    }
  });
});
