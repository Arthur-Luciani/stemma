import type { Export, Job, SessionList } from '../api/types';
import { makeCloudStatus, makeExport, makeJob, makeSession, sessionList } from '../test/fixtures';
import { testQueryClient } from '../test/render';
import { createLiveEventHandler } from './applyLiveEvent';
import { queryKeys } from './queryKeys';

function setup() {
  const client = testQueryClient();
  const handler = createLiveEventHandler(client, { listDebounceMs: 100 });
  return { client, handler };
}

describe('applyLiveEvent', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('session.updated atualiza o detalhe, a sessão dentro do job e invalida listas (com debounce)', () => {
    const { client, handler } = setup();
    const job = makeJob();
    client.setQueryData(queryKeys.jobs, [job]);
    const listKey = queryKeys.sessionList({ sort: 'newest' });
    client.setQueryData<SessionList>(listKey, sessionList([job.session]));

    const updated = { ...job.session, progress: 80 };
    handler.handle({ type: 'session.updated', data: { session: updated } });
    handler.handle({ type: 'session.updated', data: { session: { ...updated, progress: 81 } } });

    expect(client.getQueryData(queryKeys.session(job.session_id))).toMatchObject({ progress: 81 });
    expect(client.getQueryData<Job[]>(queryKeys.jobs)?.[0]?.session.progress).toBe(81);
    expect(client.getQueryState(listKey)?.isInvalidated).toBe(false);
    vi.advanceTimersByTime(100);
    expect(client.getQueryState(listKey)?.isInvalidated).toBe(true);
    handler.dispose();
  });

  it('job.updated insere, atualiza e tira jobs descartados/cancelados', () => {
    const { client, handler } = setup();
    client.setQueryData<Job[]>(queryKeys.jobs, []);
    const job = makeJob({ state: 'queued', position: 1 });

    handler.handle({ type: 'job.updated', data: { job } });
    expect(client.getQueryData<Job[]>(queryKeys.jobs)).toHaveLength(1);

    handler.handle({ type: 'job.updated', data: { job: { ...job, state: 'running' } } });
    expect(client.getQueryData<Job[]>(queryKeys.jobs)?.[0]?.state).toBe('running');

    handler.handle({ type: 'job.updated', data: { job: { ...job, state: 'cancelled' } } });
    expect(client.getQueryData<Job[]>(queryKeys.jobs)).toHaveLength(0);

    const done = { ...job, state: 'done' as const, dismissed_at: new Date().toISOString() };
    handler.handle({ type: 'job.updated', data: { job: done } });
    expect(client.getQueryData<Job[]>(queryKeys.jobs)).toHaveLength(0);
    handler.dispose();
  });

  it('cloud.updated troca o estado da nuvem no cache', () => {
    const { client, handler } = setup();
    const cloud = makeCloudStatus({ state: 'connected', account_email: 'a@gmail.com' });
    handler.handle({ type: 'cloud.updated', data: { cloud } });
    expect(client.getQueryData(queryKeys.cloud)).toEqual(cloud);
    handler.dispose();
  });

  it('job de export encerrado não entra no dock', () => {
    const { client, handler } = setup();
    client.setQueryData<Job[]>(queryKeys.jobs, []);
    handler.handle({
      type: 'job.updated',
      data: { job: makeJob({ kind: 'export', state: 'done' }) },
    });
    expect(client.getQueryData<Job[]>(queryKeys.jobs)).toHaveLength(0);
    handler.dispose();
  });

  it('session.deleted remove o detalhe e os jobs da sessão', () => {
    const { client, handler } = setup();
    const session = makeSession();
    const job = makeJob({ state: 'failed' }, { id: session.id });
    client.setQueryData(queryKeys.session(session.id), session);
    client.setQueryData(queryKeys.jobs, [job]);

    handler.handle({ type: 'session.deleted', data: { id: session.id } });
    expect(client.getQueryData(queryKeys.session(session.id))).toBeUndefined();
    expect(client.getQueryData<Job[]>(queryKeys.jobs)).toEqual([]);
    handler.dispose();
  });

  it('export.updated atualiza a lista de exports da sessão já carregada', () => {
    const { client, handler } = setup();
    const sessionId = makeSession().id;
    const old = makeExport({ session_id: sessionId, created_at: '2026-10-01T10:00:00Z' });
    client.setQueryData(queryKeys.exports(sessionId), [old]);

    const running = makeExport({
      session_id: sessionId,
      state: 'running',
      progress: 10,
      created_at: '2026-10-05T10:00:00Z',
    });
    handler.handle({ type: 'export.updated', data: { export: running } });
    handler.handle({
      type: 'export.updated',
      data: { export: { ...running, state: 'done', progress: 100 } },
    });

    const list = client.getQueryData<Export[]>(queryKeys.exports(sessionId));
    expect(list?.map((e) => [e.id, e.state])).toEqual([
      [running.id, 'done'],
      [old.id, 'done'],
    ]);

    // Lista não carregada: não cria cache (quem abrir faz o GET).
    const other = makeExport();
    handler.handle({ type: 'export.updated', data: { export: other } });
    expect(client.getQueryData(queryKeys.exports(other.session_id))).toBeUndefined();
  });

  it('export pronto invalida a lista (o servidor apaga os mais antigos ao pedir outro)', () => {
    const { client, handler } = setup();
    const sessionId = makeSession().id;
    const old = makeExport({ session_id: sessionId, created_at: '2026-10-01T10:00:00Z' });
    client.setQueryData(queryKeys.exports(sessionId), [old]);

    const running = makeExport({ session_id: sessionId, state: 'running', progress: 10 });
    handler.handle({ type: 'export.updated', data: { export: running } });
    expect(client.getQueryState(queryKeys.exports(sessionId))?.isInvalidated).toBe(false);

    handler.handle({ type: 'export.updated', data: { export: { ...running, state: 'done' } } });
    expect(client.getQueryState(queryKeys.exports(sessionId))?.isInvalidated).toBe(true);
  });

  it('resync invalida tudo (eventos perdidos na queda)', () => {
    const { client, handler } = setup();
    client.setQueryData(queryKeys.jobs, []);
    handler.resync();
    expect(client.getQueryState(queryKeys.jobs)?.isInvalidated).toBe(true);
  });
});
