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
    expect(
      screen.getByRole('button', { name: /^100 por cento, 120 BPM, original/ }),
    ).toHaveAttribute('aria-pressed', 'true');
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

  it('a tecla 0 volta a música ao original e desliga a rampa', () => {
    const engine = engineFor();
    engine.setLoop(10, 20);
    renderPanel(ready({ bpm: 120, bpm_status: 'high' }), { engine });
    engine.setSpeed(0.8);
    engine.setRamp({ bpm: 120, start: 96, step: 5, end: 120 });
    const key = screen.getByRole('button', { name: /^80 por cento/ });
    key.focus();
    fireEvent.keyDown(key, { key: '0', code: 'Digit0' });
    expect(engine.speed).toBe(1);
    expect(engine.ramp).toBeNull();
  });

  it('as teclas de velocidade mudam o player e a ativa é a que bate com o BPM', () => {
    const { engine } = renderPanel(ready({ bpm: 120, bpm_status: 'high' }));
    const original = screen.getByRole('button', { name: /^100 por cento/ });
    expect(original).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: '70 por cento, 84 BPM' }));
    expect(engine.speed).toBeCloseTo(0.7);
    expect(screen.getByRole('button', { name: '70 por cento, 84 BPM' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(original).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('84')).toBeInTheDocument();
    expect(screen.queryByText(/% do original/)).toBeNull();
  });

  it('o − e o + andam 1 BPM, e o "% do original" aparece fora das teclas', () => {
    const { engine } = renderPanel(ready({ bpm: 120, bpm_status: 'high' }));
    fireEvent.click(screen.getByRole('button', { name: /^Aumentar 1 BPM/ }));
    expect(engine.speed).toBeCloseTo(121 / 120);
    expect(screen.getByText('121')).toBeInTheDocument();
    expect(screen.getByText('101% do original')).toBeInTheDocument();
  });

  it('sem BPM as teclas mostram só o %, e o − e o + andam 5%', () => {
    const { engine } = renderPanel(ready({ bpm: null, bpm_status: 'none' }));
    expect(screen.getByRole('button', { name: '70 por cento' })).toBeInTheDocument();
    expect(screen.queryByText(/^\d+ BPM$/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Diminuir 5 por cento/ }));
    expect(engine.speed).toBeCloseTo(0.95);
    expect(screen.getByText('%')).toBeInTheDocument();
  });

  it('acima de 130% o aviso de qualidade ocupa o lugar da dica', () => {
    const { engine } = renderPanel(ready({ bpm: 120, bpm_status: 'high' }));
    expect(screen.getByText(strings.training.holdHint)).toBeInTheDocument();
    act(() => {
      engine.setSpeed(1.4);
    });
    expect(screen.getByRole('status')).toHaveTextContent(strings.training.warnFast);
    expect(screen.queryByText(strings.training.holdHint)).toBeNull();
  });

  it('segurar o + vindo de baixo para no 100% (soltar e tocar de novo passa)', () => {
    vi.useFakeTimers();
    try {
      const { engine } = renderPanel(ready({ bpm: 120, bpm_status: 'high' }));
      act(() => {
        engine.setSpeed(116 / 120);
      });
      const more = screen.getByRole('button', { name: /^Aumentar 1 BPM/ });
      fireEvent.pointerDown(more, { button: 0 });
      act(() => {
        vi.advanceTimersByTime(3000);
      });
      expect(engine.speed).toBe(1);
      fireEvent.pointerUp(more);
      fireEvent.pointerDown(more, { button: 0 });
      expect(engine.speed).toBeCloseTo(121 / 120);
      fireEvent.pointerUp(more);
    } finally {
      vi.useRealTimers();
    }
  });

  it('o ritmo da música fica numa linha, com "Corrigir" ao lado', () => {
    renderPanel(ready({ bpm: 120, bpm_status: 'high' }));
    expect(screen.getByText('Ritmo da música')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Corrigir' })).toBeInTheDocument();
  });

  it('o PC tem a legenda dos atalhos, o 0 na tecla 100% e não tem a área reservada', () => {
    render(
      <QueryClientProvider client={testQueryClient()}>
        <ToastProvider>
          <TrainingPanel
            session={ready({ bpm: 120, bpm_status: 'high' })}
            engine={engineFor()}
            open
            desktop
          />
        </ToastProvider>
      </QueryClientProvider>,
    );
    const legend = screen.getByRole('list', { name: strings.training.legendAria });
    expect(legend).toHaveTextContent('V');
    expect(legend).toHaveTextContent('Esc');
    expect(screen.queryByText(strings.training.future)).toBeNull();
    expect(screen.getByRole('button', { name: /^100 por cento.*Atalho 0/ })).toBeInTheDocument();
  });

  it('o celular tem a área reservada às próximas funções', () => {
    renderPanel(ready({ bpm: 120, bpm_status: 'high' }));
    expect(screen.getByText(strings.training.future)).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: strings.training.legendAria })).toBeNull();
  });
});

describe('Subir aos poucos (#213, #249)', () => {
  const song = () => ready({ bpm: 120, bpm_status: 'high' });
  const step = (n: number) =>
    screen.getByRole('button', { name: new RegExp(`^Subir ${String(n)} BPM`) });

  it('sem trecho em loop as teclas ficam desligadas, com a explicação', () => {
    const { engine } = renderPanel(song());
    act(() => {
      engine.setSpeed(0.8);
    });
    expect(step(5)).toBeDisabled();
    expect(
      screen.getByText('Só com um trecho em loop. Toque num trecho em Ir para.'),
    ).toBeInTheDocument();
  });

  it('no 100% ou acima não há para onde subir: pede uma velocidade abaixo', () => {
    const engine = engineFor();
    engine.setLoop(10, 20);
    renderPanel(song(), { engine });
    expect(step(5)).toBeDisabled();
    expect(screen.getByText('Escolha antes uma velocidade abaixo de 100%.')).toBeInTheDocument();
  });

  it('com loop, +5 sobe da velocidade escolhida até o original', () => {
    const engine = engineFor();
    engine.setLoop(10, 20);
    renderPanel(song(), { engine });
    act(() => {
      engine.setSpeed(0.8);
    });
    expect(screen.getByText('Com loop, sobe de 96 até 120 BPM a cada volta.')).toBeInTheDocument();
    fireEvent.click(step(5));
    expect(engine.ramp).toEqual({ bpm: 120, start: 96, step: 5, end: 120 });
    expect(engine.speed).toBeCloseTo(0.8);
    expect(step(5)).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.getByText('De 96 até 120 BPM, +5 a cada volta do trecho (5 voltas).'),
    ).toBeInTheDocument();
    fireEvent.click(step(10));
    expect(engine.ramp?.step).toBe(10);
    fireEvent.click(screen.getByRole('button', { name: 'Não' }));
    expect(engine.ramp).toBeNull();
    expect(engine.speed).toBeCloseTo(0.8);
  });

  it('mexer na velocidade recomeça a rampa dali; chegar no 100% a desliga', () => {
    const engine = engineFor();
    engine.setLoop(10, 20);
    renderPanel(song(), { engine });
    act(() => {
      engine.setSpeed(0.8);
    });
    fireEvent.click(step(5));
    fireEvent.click(screen.getByRole('button', { name: '90 por cento, 108 BPM' }));
    expect(engine.ramp?.start).toBe(108);
    expect(engine.ramp?.step).toBe(5);
    fireEvent.click(screen.getByRole('button', { name: /^100 por cento/ }));
    expect(engine.ramp).toBeNull();
  });

  it('desligar o loop desliga a rampa e mantém a velocidade', () => {
    const engine = engineFor();
    engine.setLoop(10, 20);
    renderPanel(song(), { engine });
    act(() => {
      engine.setSpeed(0.8);
    });
    fireEvent.click(step(5));
    const speed = engine.speed;
    act(() => {
      engine.setLoop(null, null);
    });
    expect(step(5)).toBeDisabled();
    expect(engine.ramp).toBeNull();
    expect(engine.speed).toBe(speed);
  });

  it('sem BPM medido a rampa é em %, até 100%', () => {
    const engine = engineFor();
    engine.setLoop(10, 20);
    renderPanel(ready({ bpm: null, bpm_status: 'none' }), { engine });
    act(() => {
      engine.setSpeed(0.7);
    });
    expect(screen.getByText('% por volta')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Subir 10 por cento/ }));
    expect(engine.ramp).toEqual({ bpm: null, start: 70, step: 10, end: 100 });
    expect(
      screen.getByText('De 70 até 100%, +10 a cada volta do trecho (3 voltas).'),
    ).toBeInTheDocument();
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
});
