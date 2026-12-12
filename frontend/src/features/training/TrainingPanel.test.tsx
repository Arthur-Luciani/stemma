import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import type { Session } from '../../api/types';
import { AudioEngine } from '../../audio/AudioEngine';
import { fakeAudio } from '../../test/audio';
import { makeSession } from '../../test/fixtures';
import { testQueryClient } from '../../test/render';
import { server } from '../../test/server';
import { ToastProvider } from '../../ui/Toast';
import { queryKeys } from '../../app/queryKeys';
import { strings } from '../../strings';
import { trainingSummary } from './training';
import { TrainingPanel } from './TrainingPanel';

function engineFor() {
  const audio = fakeAudio();
  return new AudioEngine({ ...audio.options, tickMs: 25 });
}

function renderPanel(
  session: Session,
  {
    engine = engineFor(),
    client = testQueryClient(),
  }: { engine?: AudioEngine; client?: QueryClient } = {},
) {
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <TrainingPanel session={session} engine={engine} open desktop={false} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { engine, client };
}

const ready = (over: Partial<Session> = {}) =>
  makeSession({ stems: ['vocals', 'drums', 'bass', 'other'], ...over });

describe('TrainingPanel', () => {
  it('mostra o BPM guardado, sem medir de novo', () => {
    let measured = 0;
    server.use(
      http.post('*/api/sessions/:id/tempo/measure', () => {
        measured += 1;
        return HttpResponse.json(ready());
      }),
    );
    renderPanel(ready({ bpm: 120, bpm_status: 'high' }));
    expect(screen.getByText('120 BPM')).toBeInTheDocument();
    expect(screen.getByText('confiança alta')).toBeInTheDocument();
    expect(screen.getByText('110% · original 120'.replace('110', '100'))).toBeInTheDocument();
    expect(measured).toBe(0);
  });

  it('música sem medição é medida ao abrir, uma vez, e o resultado aparece', async () => {
    let measured = 0;
    const session = ready({ bpm: null, bpm_status: null });
    server.use(
      http.post('*/api/sessions/:id/tempo/measure', () => {
        measured += 1;
        return HttpResponse.json({ ...session, bpm: 96.4, bpm_status: 'high' });
      }),
    );
    const client = testQueryClient();
    client.setQueryData(['sessions', 'detail', session.id], session);
    const tree = (current: Session) => (
      <QueryClientProvider client={client}>
        <ToastProvider>
          <TrainingPanel session={current} engine={engine} open desktop={false} />
        </ToastProvider>
      </QueryClientProvider>
    );
    const engine = engineFor();
    const { rerender } = render(tree(session));
    expect(screen.getByText('Medindo o ritmo…')).toBeInTheDocument();
    await waitFor(() => {
      expect(measured).toBe(1);
    });
    // O servidor avisa (evento ao vivo) e a música chega com o BPM.
    rerender(tree({ ...session, bpm: 96.4, bpm_status: 'high' }));
    expect(screen.getByText('96 BPM')).toBeInTheDocument();
    expect(measured).toBe(1);
  });

  it('ritmo instável: BPM aproximado com "confiança média"', () => {
    renderPanel(ready({ bpm: 82.3, bpm_status: 'medium' }));
    expect(screen.getByText('~82 BPM')).toBeInTheDocument();
    expect(screen.getByText('confiança média')).toBeInTheDocument();
    expect(screen.getByText(/O tempo oscila em alguns trechos/)).toBeInTheDocument();
  });

  it('não consegui medir: a velocidade fica em % e dá para informar o BPM', async () => {
    let body: unknown = null;
    const session = ready({ bpm: null, bpm_status: 'none' });
    server.use(
      http.put('*/api/sessions/:id/tempo', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ ...session, bpm: 87, bpm_status: 'manual' });
      }),
    );
    const client = testQueryClient();
    renderPanel(session, { client });
    expect(screen.getByText('Não consegui medir')).toBeInTheDocument();
    expect(screen.getByText('sem batidas')).toBeInTheDocument();
    expect(screen.getByText('Velocidade em % (sem BPM medido)')).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Informar BPM' }));
    const use = screen.getByRole('button', { name: 'Usar' });
    expect(use).toBeDisabled();
    await user.type(screen.getByLabelText('BPM da música'), '87');
    await user.click(use);
    await waitFor(() => {
      expect(body).toEqual({ bpm: 87 });
    });
    await waitFor(() => {
      expect(client.getQueryData(['sessions', 'detail', session.id])).toMatchObject({
        bpm: 87,
        bpm_status: 'manual',
      });
    });
  });

  it('recusa BPM fora da faixa', async () => {
    renderPanel(ready({ bpm: null, bpm_status: 'none' }));
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Informar BPM' }));
    await user.type(screen.getByLabelText('BPM da música'), '5');
    expect(screen.getByRole('button', { name: 'Usar' })).toBeDisabled();
    expect(screen.getByText('Informe um BPM entre 30 e 300.')).toBeInTheDocument();
  });

  it('a tecla 0 volta a música ao original', () => {
    const { engine } = renderPanel(ready({ bpm: 120, bpm_status: 'high' }));
    engine.setSpeed(1.2);
    const slider = screen.getByRole('slider');
    slider.focus();
    fireEvent.keyDown(slider, { key: '0', code: 'Digit0' });
    expect(engine.speed).toBe(1);
  });

  it('o slider muda a velocidade do player e o BPM acompanha', () => {
    const { engine } = renderPanel(ready({ bpm: 120, bpm_status: 'high' }));
    expect(engine.speed).toBe(1);
    fireEvent.click(screen.getByRole('button', { name: 'Aumentar 1 BPM' }));
    expect(engine.speed).toBeCloseTo(121 / 120);
    expect(screen.getByText('121')).toBeInTheDocument();
  });
});

describe('Subir aos poucos (#213)', () => {
  const song = () => ready({ bpm: 120, bpm_status: 'high' });

  it('sem trecho em loop a opção fica desabilitada, com a explicação', () => {
    renderPanel(song());
    expect(screen.getByRole('switch', { name: 'Subir aos poucos' })).toBeDisabled();
    expect(
      screen.getByText('Só com um trecho em loop. Toque num trecho em Ir para.'),
    ).toBeInTheDocument();
  });

  it('com loop, liga no padrão 100 → 135 BPM, +5 por volta, e põe a velocidade no começo', () => {
    const engine = engineFor();
    engine.setLoop(10, 20);
    renderPanel(song(), { engine });
    const user = screen.getByRole('switch', { name: 'Subir aos poucos' });
    expect(user).toBeEnabled();
    fireEvent.click(user);
    expect(engine.ramp).toEqual({ bpm: 120, start: 100, step: 5, end: 135 });
    expect(engine.speed).toBeCloseTo(100 / 120);
    expect(screen.getByText('100 → 135 BPM · +5 por volta · 7 voltas')).toBeInTheDocument();
    expect(screen.getByText('100 BPM')).toBeInTheDocument();
    expect(screen.getByText('+5 BPM')).toBeInTheDocument();
    expect(screen.getByText('135 BPM')).toBeInTheDocument();
  });

  it('os botões − e + ajustam início, passo e alvo; o início leva a velocidade junto', () => {
    const engine = engineFor();
    engine.setLoop(10, 20);
    renderPanel(song(), { engine });
    fireEvent.click(screen.getByRole('switch', { name: 'Subir aos poucos' }));
    fireEvent.click(screen.getByRole('button', { name: 'Diminuir o BPM inicial' }));
    expect(engine.ramp?.start).toBe(95);
    expect(engine.speed).toBeCloseTo(95 / 120);
    fireEvent.click(screen.getByRole('button', { name: 'Aumentar o passo em BPM' }));
    expect(engine.ramp?.step).toBe(6);
    const before = engine.speed;
    fireEvent.click(screen.getByRole('button', { name: 'Aumentar o BPM final' }));
    expect(engine.ramp?.end).toBe(140);
    expect(engine.speed).toBe(before);
  });

  it('o alvo nunca passa de 150% nem cruza o início', () => {
    const engine = engineFor();
    engine.setLoop(10, 20);
    renderPanel(song(), { engine });
    fireEvent.click(screen.getByRole('switch', { name: 'Subir aos poucos' }));
    const more = screen.getByRole('button', { name: 'Aumentar o BPM final' });
    for (let i = 0; i < 12; i += 1) fireEvent.click(more);
    expect(engine.ramp?.end).toBe(180);
    expect(more).toBeDisabled();
    const less = screen.getByRole('button', { name: 'Diminuir o BPM final' });
    for (let i = 0; i < 30; i += 1) fireEvent.click(less);
    expect(engine.ramp?.end).toBe(105);
    expect(less).toBeDisabled();
  });

  it('desligar o loop desliga a rampa e mantém a velocidade', () => {
    const engine = engineFor();
    engine.setLoop(10, 20);
    renderPanel(song(), { engine });
    fireEvent.click(screen.getByRole('switch', { name: 'Subir aos poucos' }));
    const speed = engine.speed;
    act(() => {
      engine.setLoop(null, null);
    });
    expect(screen.getByRole('switch', { name: 'Subir aos poucos' })).toBeDisabled();
    expect(screen.queryByText('Sobe a cada volta')).not.toBeInTheDocument();
    expect(engine.speed).toBe(speed);
  });

  it('desligar o interruptor para a rampa e deixa a velocidade como está', () => {
    const engine = engineFor();
    engine.setLoop(10, 20);
    renderPanel(song(), { engine });
    const toggle = screen.getByRole('switch', { name: 'Subir aos poucos' });
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    expect(engine.ramp).toBeNull();
    expect(engine.speed).toBeCloseTo(100 / 120);
  });

  it('sem BPM medido a rampa é em %', () => {
    const engine = engineFor();
    engine.setLoop(10, 20);
    renderPanel(ready({ bpm: null, bpm_status: 'none' }), { engine });
    fireEvent.click(screen.getByRole('switch', { name: 'Subir aos poucos' }));
    expect(engine.ramp).toEqual({ bpm: null, start: 70, step: 5, end: 110 });
    expect(engine.speed).toBeCloseTo(0.7);
    expect(screen.getByText('70 → 110% · +5 por volta · 8 voltas')).toBeInTheDocument();
  });
});

describe('trainingSummary', () => {
  it('subindo aos poucos mostra a velocidade de agora com a seta', () => {
    expect(trainingSummary(110, 120, true)).toBe('132 BPM ↑');
    expect(trainingSummary(100, 120, true)).toBe('120 BPM ↑');
    expect(trainingSummary(80, null, true)).toBe('80% ↑');
  });

  it('no original não há resumo; fora dele, o BPM (ou %) alvo', () => {
    expect(trainingSummary(100, 120)).toBeNull();
    expect(trainingSummary(100.2, null)).toBeNull();
    expect(trainingSummary(110, 120)).toBe('132 BPM');
    expect(trainingSummary(80, null)).toBe('80%');
  });

  it('Tempo 1: ‹ grava o ajuste na música e o cache muda na hora', async () => {
    const session = ready({ bpm: 120, bpm_status: 'high', has_beats: true, downbeat_offset: 0 });
    const bodies: unknown[] = [];
    server.use(
      http.put('*/api/sessions/:id/downbeat', async ({ request }) => {
        const body = (await request.json()) as { offset: number };
        bodies.push(body);
        return HttpResponse.json({ ...session, downbeat_offset: body.offset });
      }),
    );
    const engine = engineFor();
    engine.setClickEnabled(true);
    const { client } = renderPanel(session, { engine });
    client.setQueryData(queryKeys.session(session.id), session);
    await userEvent.click(screen.getByRole('button', { name: strings.training.click.beatOnePrev }));
    expect(client.getQueryData<Session>(queryKeys.session(session.id))?.downbeat_offset).toBe(3);
    await waitFor(() => {
      expect(bodies).toEqual([{ offset: 3 }]);
    });
  });
});
