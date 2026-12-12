import { render, screen } from '@testing-library/react';

import { Collapse } from './Collapse';

describe('Collapse', () => {
  it('mostra o conteúdo aberto e desmonta ao fechar (sem animação no jsdom)', () => {
    const { rerender } = render(
      <Collapse open>
        <p>dentro</p>
      </Collapse>,
    );
    expect(screen.getByText('dentro')).toBeInTheDocument();
    rerender(
      <Collapse open={false}>
        <p>dentro</p>
      </Collapse>,
    );
    expect(screen.queryByText('dentro')).not.toBeInTheDocument();
  });
});
