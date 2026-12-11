import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import type { Session } from '../../api/types';
import { AudioEngine } from '../../audio/AudioEngine';
import { fakeAudio } from '../../test/audio';
import { makeSession } from '../../test/fixtures';
import { testQueryClient } from '../../test/render';
import { server } from '../../test/server';
import { ToastProvider } from '../../ui/Toast';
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

describe('trainingSummary', () => {
  it('no original não há resumo; fora dele, o BPM (ou %) alvo', () => {
    expect(trainingSummary(100, 120)).toBeNull();
    expect(trainingSummary(100.2, null)).toBeNull();
    expect(trainingSummary(110, 120)).toBe('132 BPM');
    expect(trainingSummary(80, null)).toBe('80%');
  });
});
