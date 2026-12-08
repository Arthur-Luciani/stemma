import type { Job, Session } from '../../api/types';
import { makeJob, makeSession } from '../../test/fixtures';
import { trackState, trackTexts } from './trackState';

const at = (session: Session, jobs: Job[]) => trackState(session, jobs);

describe('estado do job → estado da tela (ADR 0026)', () => {
  it('fila: posição, quando começa e quem está separando agora', () => {
    const session = makeSession({ state: 'queued' });
    const running = makeJob({ eta_s: 180 }, { title: 'Roundabout' });
    const job = makeJob({ state: 'queued', stage: null, position: 2, progress: 0 }, session);
    const state = at(session, [running, job]);
    expect(state.phase).toBe('queued');
    expect(state.position).toBe(2);
    expect(state.eta).toBe(180);
    expect(state.ahead?.id).toBe(running.id);
    const texts = trackTexts(state, 268);
    expect(texts.stage).toBe('2ª na fila');
    expect(texts.detail).toBe('Começa em ~3 min');
    expect(trackTexts({ ...state, position: 1 }, 268).detail).toBe(
      'É a próxima · começa em ~3 min',
    );
  });

  it('baixando em três momentos: conectando (0), chegando, procurando a capa (100)', () => {
    const session = makeSession({ state: 'downloading', progress: 0 });
    const phase = (progress: number) =>
      at(session, [makeJob({ stage: 'downloading', progress }, session)]).phase;
    expect(phase(0)).toBe('connecting');
    expect(phase(40)).toBe('downloading');
    expect(phase(100)).toBe('cover');
    const connecting = trackTexts(
      at(session, [makeJob({ stage: 'downloading', progress: 0 }, session)]),
      268,
    );
    expect(connecting.detail).toBe('Conectando ao YouTube…');
  });

  it('separando: a posição na música (a separação vai até 90%) e os stems gravados', () => {
    const session = makeSession({ state: 'separating', progress: 45 });
    const state = at(session, [makeJob({ progress: 45, eta_s: 120 }, session)]);
    expect(state.phase).toBe('separating');
    expect(trackTexts(state, 268)).toMatchObject({
      stage: 'Separando',
      detail: 'Falta ~2 min',
      tape: 'agora em 2:14',
    });
    const stems = (n: number) =>
      trackTexts(at(session, [makeJob({ progress: 95, stems_done: n }, session)]), 268);
    expect(stems(1)).toMatchObject({ detail: 'Voz… gravando bateria', tape: '1 de 4 stems' });
    expect(stems(3).detail).toBe('Voz, Bateria, Baixo… gravando outros');
    expect(stems(4).detail).toBe('Voz, Bateria, Baixo, Outros');
  });

  it('pronta', () => {
    const state = at(makeSession({ state: 'ready' }), []);
    expect(state.phase).toBe('ready');
    expect(trackTexts(state, 268).detail).toBe('Voz, bateria, baixo e outros separados.');
  });

  it('falhou: onde parou (failAt) vem do último job encerrado', () => {
    const session = makeSession({ state: 'failed', error_code: 'gpu_oom', progress: 41 });
    const old = makeJob(
      { state: 'failed', stage: 'downloading', progress: 10, created_at: '2026-01-01T00:00:00Z' },
      session,
    );
    const last = makeJob(
      {
        state: 'failed',
        stage: 'separating',
        progress: 41,
        stems_done: 0,
        created_at: '2026-02-01T00:00:00Z',
      },
      session,
    );
    const state = at(session, [old, last]);
    expect(state).toMatchObject({ phase: 'failed', failAt: 'separating', progress: 41 });
    expect(trackTexts(state, 268)).toMatchObject({
      stage: 'Falhou',
      detail: 'Parou em 2:02, separando.',
      tape: 'parou aqui',
      bad: true,
    });
    const download = at(session, [{ ...old, created_at: '2026-03-01T00:00:00Z', progress: 55 }]);
    expect(download.failAt).toBe('downloading');
    expect(trackTexts(download, 268).detail).toBe('O download parou em 55%.');
  });

  it('falhou sem o job encerrado (lista carregando ou card dispensado): texto neutro', () => {
    const session = makeSession({ state: 'failed', error_code: 'gpu_oom', progress: 60 });
    const state = at(session, []);
    expect(state).toMatchObject({ phase: 'failed', failAt: null });
    expect(trackTexts(state, 268)).toMatchObject({
      stage: 'Falhou',
      detail: 'Parou antes de terminar.',
      tape: '',
      bad: true,
    });
  });

  it('cancelada: é outra fase, sem vermelho', () => {
    const session = makeSession({ state: 'failed', error_code: 'cancelled', progress: 0 });
    const state = at(session, [
      makeJob({ state: 'cancelled', stage: 'separating', progress: 30 }, session),
    ]);
    expect(state).toMatchObject({ phase: 'cancelled', failAt: 'separating', progress: 30 });
    expect(trackTexts(state, 268)).toMatchObject({
      stage: 'Cancelada',
      detail: 'Se tentar de novo, começa do zero.',
      bad: false,
    });
  });
});
