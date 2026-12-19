import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { http, HttpResponse } from 'msw';

import { makeRudiments, makeSummary } from '../../test/fixtures';
import { renderApp, renderWithProviders } from '../../test/render';
import { server } from '../../test/server';
import { ContinueCard, RudimentRow } from './PracticeListPage';
import { trainingOf } from './training';
import { TrainingPanel } from './TrainingPanel';

const rud = (nome: string) => {
  const r = makeRudiments().find((x) => x.nome === nome);
  if (!r) throw new Error(nome);
  return r;
};

const familyNames = () => screen.queryAllByRole('heading', { level: 2 }).map((h) => h.textContent);

describe('lista dos rudimentos (#292)', () => {
  it('os 40, por família, com o emblema e "nunca tocado" enquanto não há tentativas', async () => {
    renderApp('/pratica');
    expect(await screen.findByRole('link', { name: /^Single Paradiddle\s?nunca/ })).toHaveAttribute(
      'href',
      '/pratica/16',
    );
    expect(familyNames()).toEqual(['Seu treino', 'Rulos', 'Diddles', 'Flams', 'Drags']);
    const rulos = screen.getByRole('region', { name: 'Rulos' });
    expect(within(rulos).getAllByRole('link')).toHaveLength(15);
    expect(within(rulos).getByText('0 de 15 tocados')).toBeInTheDocument();
    expect(screen.getAllByText('nunca tocado')).toHaveLength(40);
    // Sem tentativa ainda, não há o que continuar.
    expect(screen.queryByText('Continuar')).not.toBeInTheDocument();
  });

  it('a busca filtra pelo nome e fica na URL', async () => {
    const { router } = renderApp('/pratica');
    const search = await screen.findByRole('searchbox', { name: 'Buscar rudimento' });
    await userEvent.type(search, 'paradiddle');
    expect(familyNames()).toEqual(['Seu treino', 'Diddles', 'Flams', 'Drags']);
    expect(screen.queryByRole('link', { name: /Single Stroke Roll/ })).not.toBeInTheDocument();
    expect(router.state.location.search).toBe('?q=paradiddle');
    await userEvent.clear(search);
    await userEvent.type(search, 'zzz');
    expect(screen.getByText('Nenhum rudimento com esse nome.')).toBeInTheDocument();
  });

  it('os filtros: uma família, ou só os já tocados', async () => {
    renderApp('/pratica?f=Flams');
    await screen.findByRole('link', { name: /^Flam Tap/ });
    expect(screen.getByRole('button', { name: 'Flams' })).toHaveAttribute('aria-pressed', 'true');
    expect(familyNames()).toEqual(['Seu treino', 'Flams']);
    await userEvent.click(screen.getByRole('button', { name: 'Já toquei' }));
    expect(screen.getByText('Nenhum rudimento tocado ainda.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Todos' }));
    expect(familyNames()).toHaveLength(5);
  });

  it('o treino de cada rudimento vem das tentativas guardadas (#295)', async () => {
    server.use(
      http.get('*/api/practice/rudiments', () =>
        HttpResponse.json({
          items: makeRudiments({
            16: {
              attempts: 5,
              clean_bpm: 84,
              first_clean: { bpm: 72, at: '2026-11-10T22:40:00Z' },
              last_attempt: {
                id: '0b6f0d1e-6a84-4a3b-9d5e-2f3a1c7b8e90',
                at: '2026-12-18T22:00:00Z',
                bpm: 88,
                clean: false,
              },
            },
            1: {
              attempts: 2,
              last_attempt: {
                id: '1b6f0d1e-6a84-4a3b-9d5e-2f3a1c7b8e90',
                at: '2026-12-10T22:00:00Z',
                bpm: 100,
                clean: false,
              },
            },
          }),
        }),
      ),
    );
    renderApp('/pratica');
    const paradiddle = await screen.findByRole('link', { name: /^Single Paradiddle\s?\+12 BPM/ });
    expect(paradiddle).toHaveTextContent('+12 BPM desde 10/11');
    expect(screen.getByRole('link', { name: /^Single Stroke Roll/ })).toHaveTextContent(
      '2 tentativas, nenhuma limpa ainda',
    );
    expect(screen.getAllByText('nunca tocado')).toHaveLength(38);
    // O Continuar é o tocado por último, 4 acima do limpo.
    expect(screen.getByRole('link', { name: 'Praticar a 88 BPM' })).toHaveAttribute(
      'href',
      '/pratica/16?bpm=88',
    );
  });

  it('a linha mostra a evolução em texto e o BPM limpo', () => {
    const progress = {
      attempts: 12,
      cleanBpm: 78,
      firstClean: { bpm: 62, at: '2026-11-10T22:40:00Z' },
      lastAttemptAt: '2026-12-15T23:00:00Z',
    };
    renderWithProviders(<RudimentRow rudiment={rud('Single Paradiddle')} progress={progress} />);
    const link = screen.getByRole('link');
    expect(link).toHaveTextContent('+16 BPM desde 10/11');
    expect(link).toHaveTextContent('78BPM limpo');
  });

  it('o Continuar abre a tela de praticar 4 acima do limpo', () => {
    renderWithProviders(
      <ContinueCard
        rudiment={rud('Single Paradiddle')}
        progress={{
          attempts: 3,
          cleanBpm: 78,
          firstClean: { bpm: 78, at: '2026-12-01T22:00:00Z' },
          lastAttemptAt: '2026-12-15T23:00:00Z',
        }}
      />,
    );
    expect(screen.getByRole('link', { name: 'Praticar a 82 BPM' })).toHaveAttribute(
      'href',
      '/pratica/16?bpm=82',
    );
    expect(screen.getByText('limpo desde 01/12')).toBeInTheDocument();
  });

  it('o Seu treino: 7 semanas até hoje, com o dia de hoje marcado e os números do mês', () => {
    renderWithProviders(
      <TrainingPanel
        played={6}
        total={40}
        summary={trainingOf(
          makeSummary({
            dias: [
              { dia: '2026-12-15', tentativas: 2 },
              { dia: '2026-12-16', tentativas: 3 },
            ],
            dias_nesta_semana: 2,
            ganho: { bpm: 30, rudimentos: 4, desde: '2026-11-17' },
            tocado_ms_mapa: 47 * 60000,
          }),
        )}
      />,
    );
    expect(screen.getByText('2 dias nesta semana')).toBeInTheDocument();
    expect(
      screen.getByRole('img', {
        name: 'Calendário das últimas 7 semanas, uma coluna por semana e uma linha por dia: 2 dias com treino',
      }),
    ).toBeInTheDocument();
    expect(screen.getByText('+30 BPM')).toBeInTheDocument();
    expect(screen.getByText('somando 4 rudimentos que subiram desde 17/11')).toBeInTheDocument();
    expect(screen.getByText('47 min')).toBeInTheDocument();
    expect(screen.getByText('hoje, sem treino ainda')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Abrir Seu treino: 2 dias nesta semana' }),
    ).toHaveAttribute('href', '/pratica/treino');
  });
});
