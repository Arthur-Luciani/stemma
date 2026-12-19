import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import { makeAttempt, makeHistory, makeRudiments } from '../../test/fixtures';
import { renderApp } from '../../test/render';
import { server } from '../../test/server';

/** O Paradiddle com as 12 tentativas do protótipo (BPM limpo 78, primeira limpa 62 em 10/11). */
function withHistory() {
  server.use(
    http.get('*/api/practice/attempts', ({ request }) => {
      const rudiment = new URL(request.url).searchParams.get('rudiment');
      return HttpResponse.json(rudiment === '16' ? makeHistory() : { items: [], history: null });
    }),
    http.get('*/api/practice/rudiments', () =>
      HttpResponse.json({
        items: makeRudiments({
          16: {
            attempts: 12,
            clean_bpm: 78,
            first_clean: { bpm: 62, at: '2026-11-10T22:40:00Z' },
          },
        }),
      }),
    ),
  );
}

describe('histórico do rudimento (#297)', () => {
  it('o cartão, o gráfico em degraus e as tentativas por dia', async () => {
    withHistory();
    renderApp('/pratica/16/historico');
    expect(await screen.findByRole('heading', { name: 'Single Paradiddle' })).toBeInTheDocument();
    expect(screen.getByText('Diddles · nº 16 · limpo 78')).toBeInTheDocument();
    expect(screen.getByText('78')).toBeInTheDocument();
    expect(screen.getByText('+16')).toBeInTheDocument();
    expect(screen.getAllByText('desde 10/11')).toHaveLength(2);
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('8 limpas')).toBeInTheDocument();
    expect(screen.getByText('2,7 min')).toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: 'Tentativas por BPM; a linha em degraus é o BPM limpo' }),
    ).toBeInTheDocument();
    // Lista por dia, a mais nova em cima, com a marca de BPM limpo novo.
    const days = screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'));
    expect(days[0]).toBe('15/12');
    expect(days).toContain('13/12');
    expect(screen.getAllByRole('img', { name: 'BPM limpo novo' })).toHaveLength(8);
    expect(screen.getAllByText('≈ microfone')).toHaveLength(2);
    expect(screen.getAllByText('não limpa')).toHaveLength(4);
  });

  it('as abas de ícone comparam o começo com o fim', async () => {
    withHistory();
    const { router } = renderApp('/pratica/16/historico');
    expect(
      await screen.findByRole('heading', { name: 'Está ficando no clique?' }),
    ).toBeInTheDocument();
    expect(screen.getByText('mais firme, 3 ms')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: 'Mãos' }));
    expect(router.state.location.search).toBe('?aba=maos');
    expect(
      screen.getByRole('heading', { name: 'As mãos estão se igualando?' }),
    ).toBeInTheDocument();
    expect(screen.getByText('iguais')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: 'Dinâmica' }));
    expect(screen.getByRole('heading', { name: 'Os acentos estão saindo?' })).toBeInTheDocument();
    expect(screen.getByText('saindo')).toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: 'Acentos certos por tentativa, em porcentagem' }),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: 'Notas' }));
    expect(screen.getByRole('heading', { name: 'Qual nota escapa sempre?' })).toBeInTheDocument();
    expect(screen.getByText('a 4ª, o R')).toBeInTheDocument();
    expect(screen.getByText('últimas 5 · atraso médio em ms')).toBeInTheDocument();
    expect(
      screen.getByText('A 4ª nota, o R, saiu fora em 4 das últimas 5 tentativas.'),
    ).toBeInTheDocument();
    const sheet = screen.getByRole('img', {
      name: 'Atraso médio de cada nota nas últimas tentativas',
    });
    expect(sheet).toBeInTheDocument();
  });

  it('a tentativa abre o resultado, que volta para o histórico', async () => {
    withHistory();
    const { router } = renderApp('/pratica/16/historico');
    const day = await screen.findByRole('region', { name: '15/12' });
    await userEvent.click(within(day).getByRole('button'));
    const id = makeHistory().items[0]?.id ?? '';
    expect(router.state.location.pathname).toBe(`/pratica/16/tentativas/${id}`);
    expect(router.state.location.state).toEqual({ from: 'historico' });
  });

  it('sem tentativa ainda', async () => {
    renderApp('/pratica/1/historico');
    expect(
      await screen.findByText(
        'Nenhuma tentativa ainda. Toque uma vez em Praticar e ela aparece aqui.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
  });

  it('o ‹ volta para a tela de praticar, de onde o "Histórico" abriu', async () => {
    withHistory();
    const { router } = renderApp('/pratica/16?bpm=82');
    await userEvent.click(await screen.findByRole('link', { name: 'Histórico' }));
    expect(router.state.location.pathname).toBe('/pratica/16/historico');
    await userEvent.click(await screen.findByRole('button', { name: 'Voltar a praticar' }));
    expect(router.state.location.pathname).toBe('/pratica/16');
    expect(router.state.location.search).toBe('?bpm=82');
  });

  it('do resultado, o "Histórico" toma o lugar dele e o ‹ volta para praticar', async () => {
    withHistory();
    const { router } = renderApp('/pratica/16?bpm=86');
    await screen.findByRole('heading', { name: 'Single Paradiddle' });
    await act(() =>
      router.navigate(`/pratica/16/tentativas/${makeAttempt('limpa').id}`, {
        state: { from: 'praticar' },
      }),
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Histórico' }));
    expect(router.state.location.pathname).toBe('/pratica/16/historico');
    await userEvent.click(await screen.findByRole('button', { name: 'Voltar a praticar' }));
    expect(router.state.location.pathname).toBe('/pratica/16');
  });
});
