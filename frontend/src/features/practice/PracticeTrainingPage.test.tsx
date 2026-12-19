import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import { makeHistory, makeRudiments, makeSummary } from '../../test/fixtures';
import { renderApp } from '../../test/render';
import { server } from '../../test/server';

const SUMMARY = makeSummary({
  dias: [
    { dia: '2026-12-15', tentativas: 2 },
    { dia: '2026-12-16', tentativas: 3 },
  ],
  dias_nesta_semana: 2,
  ganho: { bpm: 30, rudimentos: 4, desde: '2026-11-17' },
  tocado_ms_mapa: 47 * 60000,
  tocado_ms_semana: 9 * 60000,
  tentativas_no_mes: 18,
  limpas_no_mes: 11,
  rudimentos_tocados: 2,
  rudimentos_recentes: [16, 1],
});

function withTraining() {
  server.use(
    http.get('*/api/practice/summary', () => HttpResponse.json(SUMMARY)),
    http.get('*/api/practice/attempts', () =>
      HttpResponse.json({ ...makeHistory(), history: null }),
    ),
    http.get('*/api/practice/rudiments', () =>
      HttpResponse.json({
        items: makeRudiments({
          16: { attempts: 12, clean_bpm: 78, first_clean: { bpm: 62, at: '2026-11-10T22:40:00Z' } },
          1: { attempts: 2 },
        }),
      }),
    ),
  );
}

describe('Seu treino (#297)', () => {
  it('o painel da lista usa o resumo e abre a página', async () => {
    withTraining();
    const { router } = renderApp('/pratica');
    expect(await screen.findByText('+30 BPM')).toBeInTheDocument();
    expect(screen.getByText('somando 4 rudimentos que subiram desde 17/11')).toBeInTheDocument();
    expect(screen.getByText('47 min')).toBeInTheDocument();
    expect(screen.getByText('2 dias nesta semana')).toBeInTheDocument();
    expect(
      screen.getByRole('img', {
        name: 'Calendário das últimas 7 semanas, uma coluna por semana e uma linha por dia: 2 dias com treino',
      }),
    ).toBeInTheDocument();
    // Hoje (17/12, pelo resumo) ainda sem treino: o azul na legenda.
    expect(screen.getByText('hoje, sem treino ainda')).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('link', { name: 'Abrir Seu treino: 2 dias nesta semana' }),
    );
    expect(router.state.location.pathname).toBe('/pratica/treino');
  });

  it('a página: o mapa, os quatro números e as duas listas', async () => {
    withTraining();
    const { router } = renderApp('/pratica/treino');
    expect(
      await screen.findByRole('heading', { name: 'Seu treino', level: 1 }),
    ).toBeInTheDocument();
    expect(screen.getByText('7 semanas, até hoje')).toBeInTheDocument();
    expect(screen.getByText('+30 BPM')).toBeInTheDocument();
    expect(screen.getByText('somando 4 rudimentos')).toBeInTheDocument();
    expect(screen.getByText('9 min nesta semana')).toBeInTheDocument();
    expect(screen.getByText('Tentativas limpas')).toBeInTheDocument();
    expect(screen.getByText(/^11/)).toHaveTextContent('11 de 18');

    // Seus rudimentos, do último tocado ao primeiro, abrem o histórico.
    const yours = screen
      .getAllByRole('link')
      .filter((l) => l.getAttribute('href')?.endsWith('/historico'));
    expect(yours.map((l) => l.getAttribute('href'))).toEqual([
      '/pratica/16/historico',
      '/pratica/1/historico',
    ]);
    expect(yours[0]).toHaveTextContent('+16 BPM desde 10/11');

    // Últimas tentativas por dia, com o nome do rudimento.
    const day = screen.getByRole('region', { name: '15/12' });
    expect(within(day).getByRole('button')).toHaveTextContent('Single Paradiddle');
    expect(within(day).getByRole('button')).toHaveTextContent('78 BPM · 100% no tempo');

    await userEvent.click(yours[0] as HTMLElement);
    expect(router.state.location.pathname).toBe('/pratica/16/historico');
    expect(router.state.location.state).toEqual({ from: 'treino' });
    expect(await screen.findByRole('button', { name: 'Voltar ao seu treino' })).toBeInTheDocument();
  });

  it('sem tentativa ainda: o mapa zerado e um convite', async () => {
    renderApp('/pratica/treino');
    expect(
      await screen.findByText('Nenhuma tentativa ainda. Escolha um rudimento e toque uma vez.'),
    ).toBeInTheDocument();
    expect(screen.getByText('0 BPM')).toBeInTheDocument();
    expect(screen.getByText('nenhum subiu ainda')).toBeInTheDocument();
  });
});
