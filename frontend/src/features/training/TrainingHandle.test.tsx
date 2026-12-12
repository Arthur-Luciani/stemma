import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';

import type { Ramp } from '../../audio/ramp';
import { strings } from '../../strings';
import { makeSession } from '../../test/fixtures';
import { handleSummary } from './training';
import { TrainingHandle } from './TrainingHandle';

const ramp: Ramp = { bpm: 120, start: 100, step: 5, end: 135 };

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
    expect(handleSummary(100, 120, ramp, false)).toBe('100 → 135 BPM');
    expect(handleSummary(125, 120, ramp, true)).toBe('100 → 135 BPM · Clique');
    expect(handleSummary(100, null, { ...ramp, bpm: null, start: 70, end: 110 }, false)).toBe(
      '70 → 110%',
    );
  });
});

describe('strings.training.handleAria', () => {
  it('lê o resumo por extenso', () => {
    expect(strings.training.handleAria(null)).toBe('Treino. Abrir o painel.');
    expect(strings.training.handleAria('132 BPM · Clique')).toBe(
      'Treino: 132 BPM, Clique. Abrir o painel.',
    );
    expect(strings.training.handleAria('100 → 135 BPM')).toBe(
      'Treino: 100 até 135 BPM. Abrir o painel.',
    );
  });
});

function Search() {
  return <output data-testid="search">{useLocation().search}</output>;
}

describe('TrainingHandle', () => {
  it('sem engine mostra "Treino"; o toque abre a gaveta pela URL (?treino=1)', async () => {
    render(
      <MemoryRouter initialEntries={['/sessions/x?view=trechos']}>
        <TrainingHandle session={makeSession({ bpm: 120 })} engine={null} />
        <Search />
      </MemoryRouter>,
    );
    const handle = screen.getByRole('button', { name: 'Treino. Abrir o painel.' });
    expect(handle).toHaveTextContent('Treino');
    expect(handle).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(handle);
    expect(screen.getByTestId('search')).toHaveTextContent('?view=trechos&treino=1');
    expect(handle).toHaveAttribute('aria-expanded', 'true');
  });
});
