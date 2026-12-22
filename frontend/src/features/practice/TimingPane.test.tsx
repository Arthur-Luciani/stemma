import { render, screen } from '@testing-library/react';

import { makeAttempt } from '../../test/fixtures';
import { TimingPane } from './ResultPanes';

describe('aba Tempo: "Em média"', () => {
  it('no clique, com o sinal da média', () => {
    render(<TimingPane attempt={makeAttempt('escapes')} />);
    expect(screen.getByText('Em média')).toBeInTheDocument();
    expect(screen.getByText('no clique')).toBeInTheDocument();
    expect(screen.getByText('+3 ms')).toBeInTheDocument();
  });

  it('fora do clique, diz o lado e quanto', () => {
    render(<TimingPane attempt={makeAttempt('rushed')} />);
    expect(screen.getByText('adiantado')).toBeInTheDocument();
    expect(screen.getByText('9 ms')).toBeInTheDocument();
  });
});
