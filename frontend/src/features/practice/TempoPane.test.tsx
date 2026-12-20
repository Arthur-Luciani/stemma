import { render, screen } from '@testing-library/react';

import { makeAttempt } from '../../test/fixtures';
import { TempoPane } from './ResultPanes';

describe('aba Tempo com o som pelo Bluetooth (adendo de 19/12 da ADR 0039)', () => {
  it('no lugar do "Em média", o atraso calculado e quanto ele andou; "no clique" vira "regular"', () => {
    const base = makeAttempt('limpa');
    const attempt = makeAttempt('limpa', {
      audio_output: 'bluetooth',
      result: {
        ...base.result,
        som: {
          saida: 'bluetooth',
          atraso_ms: 151.4,
          atraso_min_ms: 92,
          atraso_max_ms: 203.6,
          casas: 0,
        },
      },
    });
    render(<TempoPane attempt={attempt} />);
    expect(screen.getByText('Som pelo Bluetooth')).toBeInTheDocument();
    expect(screen.getByText('≈ 151 ms')).toBeInTheDocument();
    expect(screen.getByText('atraso de 92 a 204 ms')).toBeInTheDocument();
    expect(screen.getByText('regular')).toBeInTheDocument();
    expect(screen.queryByText('Em média')).not.toBeInTheDocument();
  });

  it('no alto-falante, com o encaixe puxado uma nota, pede para calibrar de novo', () => {
    const base = makeAttempt('limpa');
    const attempt = makeAttempt('limpa', {
      result: { ...base.result, som: { saida: 'speaker', casas: 1 } },
    });
    render(<TempoPane attempt={attempt} />);
    expect(screen.getByText('1 nota depois · calibre de novo')).toBeInTheDocument();
  });

  it('no alto-falante, continua o "Em média"', () => {
    render(<TempoPane attempt={makeAttempt('limpa')} />);
    expect(screen.getByText('Em média')).toBeInTheDocument();
    expect(screen.queryByText('Som pelo Bluetooth')).not.toBeInTheDocument();
  });
});
