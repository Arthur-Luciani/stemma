import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import { makeAttempt, type AttemptExample } from '../../test/fixtures';
import { renderApp } from '../../test/render';
import { server } from '../../test/server';

const url = (key: AttemptExample, n = 16) =>
  `/pratica/${String(n)}/tentativas/${makeAttempt(key).id}`;

/** Abre o resultado por cima da tela de praticar, como quando a tentativa acaba. */
async function fromPractice(key: AttemptExample, bpm = 86) {
  const app = renderApp(`/pratica/16?bpm=${String(bpm)}`);
  await screen.findByRole('heading', { name: 'Single Paradiddle' });
  await act(() => app.router.navigate(url(key), { state: { from: 'practice' } }));
  await screen.findByRole('tablist', { name: 'Análises' });
  return app;
}

describe('resultado da tentativa (#296)', () => {
  it('limpa: % no tempo, Limpa, BPM limpo novo e o critério cumprido', async () => {
    renderApp(url('clean'));
    expect(await screen.findByRole('heading', { name: 'Single Paradiddle' })).toBeInTheDocument();
    expect(screen.getByText('100%')).toBeInTheDocument();
    expect(screen.getByText('Limpa')).toBeInTheDocument();
    expect(screen.getByText('BPM limpo novo')).toBeInTheDocument();
    expect(screen.getByText('a 82 BPM · 4 de 4 compassos · MIDI')).toBeInTheDocument();
    const crit = screen.getByRole('list', { name: 'Critério de limpa' });
    expect(within(crit).getByText('precisa 90%')).toBeInTheDocument();
    expect(within(crit).getByText('16 de 16')).toBeInTheDocument();
    // Tempo é a aba que abre.
    expect(screen.getByRole('tab', { name: 'Tempo' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { name: 'Ficou no clique?' })).toBeInTheDocument();
    expect(screen.getByText('Subir para 86')).toBeInTheDocument();
  });

  it('não limpa: o motivo sob o veredito e as quatro abas por ícone', async () => {
    const { router } = renderApp(url('escapes'));
    expect(await screen.findByText('Não limpa')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Faltou 4% no tempo, porque a 4ª nota, o R, chega 33 ms atrasada. E 4 de 16 acentos saíram fracos.',
      ),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: 'Mãos' }));
    expect(router.state.location.search).toBe('?aba=maos');
    expect(screen.getByRole('heading', { name: 'Alguma nota escapa?' })).toBeInTheDocument();
    expect(screen.getByText('a 4ª, o R')).toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: 'Atraso médio de cada nota em ms' }),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: 'Dinâmica' }));
    expect(screen.getByRole('heading', { name: 'Os acentos saíram?' })).toBeInTheDocument();
    expect(screen.getByText('4 de 16 fracos')).toBeInTheDocument();
    expect(screen.getByText('força de cada nota · velocidade MIDI')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: 'Notas' }));
    expect(screen.getByRole('heading', { name: 'Onde errou?' })).toBeInTheDocument();
    expect(screen.getByText('4 compassos')).toBeInTheDocument();
    // Tocar numa casa abre as notas daquele compasso.
    await userEvent.click(screen.getByRole('button', { name: /^Compasso 3:/ }));
    expect(
      screen.getByRole('img', { name: 'Compasso 3: força e atraso de cada nota' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/^compasso 3 de 4 · /)).toBeInTheDocument();
  });

  it('as setas andam pelos compassos com problema', async () => {
    renderApp(`${url('rushed')}?aba=notas`);
    expect(await screen.findByText('compassos 3 e 4')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Compasso com problema anterior' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Próximo compasso com problema' }));
    expect(screen.getByText(/^compasso 3 de 4/)).toBeInTheDocument();
    expect(screen.getByText('parou no compasso 3')).toBeInTheDocument();
  });

  it('microfone avisa o ≈, e sem força a Dinâmica fica "não medido"', async () => {
    const mic = renderApp(`${url('microphone')}?aba=dinamica`);
    expect(await screen.findByText('≈ 16 de 16')).toBeInTheDocument();
    expect(screen.getByText('força de cada nota · ≈ pelo volume')).toBeInTheDocument();
    mic.unmount();

    renderApp(`${url('noForce')}?aba=dinamica`);
    expect(
      await screen.findByText(
        'A força não foi medida nesta tentativa: só o tempo decidiu se ficou limpa.',
      ),
    ).toBeInTheDocument();
    expect(screen.getAllByText('não medido')).toHaveLength(2);
  });

  it('a linha do forte é a da tentativa, e fica no alto quando o corte passa de 1 (#359)', async () => {
    const strongLine = async (threshold: number | null) => {
      const a = makeAttempt('clean');
      const totals = { ...a.result.totals, strong_threshold: threshold };
      server.use(
        http.get('/api/practice/attempts/:id', () =>
          HttpResponse.json({ ...a, result: { ...a.result, totals } }),
        ),
      );
      const app = renderApp(`${url('clean')}?aba=dinamica`);
      const sheet = await screen.findByRole('img', {
        name: 'Força média de cada nota, com o quanto variou',
      });
      const line = sheet.querySelector<HTMLElement>('[style*="--strong"]');
      const value = line?.style.getPropertyValue('--strong') ?? null;
      app.unmount();
      return value;
    };
    expect(await strongLine(0.442)).toBe('0.442');
    expect(await strongLine(1.53)).toBe('1');
    expect(await strongLine(null)).toBeNull();
  });

  it('numa grade de fusas a folha pagina por tempos', async () => {
    renderApp(`${url('seventeen', 15)}?aba=maos`);
    expect(
      await screen.findByRole('heading', { name: 'Seventeen Stroke Roll' }),
    ).toBeInTheDocument();
    const second = screen.getByRole('button', { name: 'Mostrar t. 3–4' });
    await userEvent.click(second);
    expect(second).toHaveAttribute('aria-pressed', 'true');
  });

  it('"Descer para 82" volta à tela de praticar já no andamento novo', async () => {
    const { router } = await fromPractice('escapes');
    await userEvent.click(screen.getByRole('button', { name: 'Descer para 82' }));
    expect(await screen.findByRole('button', { name: 'Tocar' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/pratica/16');
    expect(router.state.location.search).toBe('?bpm=82');
    // Voltou no histórico: a tela de praticar não ficou duas vezes.
    expect(router.state.historyAction).toBe('REPLACE');
  });

  it('"Tocar de novo" volta no mesmo andamento', async () => {
    const { router } = await fromPractice('escapes');
    await userEvent.click(screen.getByRole('button', { name: 'Tocar de novo' }));
    expect(await screen.findByRole('button', { name: 'Tocar' })).toBeInTheDocument();
    expect(router.state.location.search).toBe('?bpm=86');
  });

  it('vindo do histórico, o pé diz "Praticar a N BPM"', async () => {
    const app = renderApp('/pratica/16');
    await screen.findByRole('heading', { name: 'Single Paradiddle' });
    await act(() => app.router.navigate(url('escapes'), { state: { from: 'history' } }));
    const go = await screen.findByRole('button', { name: 'Praticar a 86 BPM' });
    expect(screen.queryByRole('button', { name: 'Tocar de novo' })).not.toBeInTheDocument();
    await userEvent.click(go);
    expect(app.router.state.location.search).toBe('?bpm=86');
  });

  it('tentativa que não existe', async () => {
    renderApp('/pratica/16/tentativas/00000000-0000-0000-0000-000000000000');
    expect(await screen.findByText('Essa tentativa não está guardada.')).toBeInTheDocument();
  });
});
