import { QueryObserver } from '@tanstack/react-query';

import type { Session } from '../api/types';
import { makeSession } from '../test/fixtures';
import { testQueryClient } from '../test/render';
import { createLiveEventHandler } from './applyLiveEvent';
import { queryKeys } from './queryKeys';
import { deleteSessionKey, deletedHere, dropDeletedSession } from './sessionCache';

/** A tela da música aberta: um observador do detalhe, que só pede de novo se não tiver dado. */
function openScreen(client: ReturnType<typeof testQueryClient>, session: Session) {
  client.setQueryData(queryKeys.session(session.id), session);
  const observer = new QueryObserver(client, {
    queryKey: queryKeys.session(session.id),
    queryFn: () => session,
    staleTime: Infinity,
  });
  return observer.subscribe(() => undefined);
}

/** Um `DELETE` deste aparelho ainda sem resposta. */
function deleteHere(client: ReturnType<typeof testQueryClient>, session: Session) {
  const mutation = client.getMutationCache().build(client, {
    mutationKey: deleteSessionKey,
    mutationFn: () => new Promise<void>(() => undefined),
  });
  void mutation.execute(session);
}

describe('sessionCache', () => {
  it('sem a tela aberta, tira o detalhe já', () => {
    const client = testQueryClient();
    const session = makeSession();
    client.setQueryData(queryKeys.session(session.id), session);

    dropDeletedSession(client, session.id);
    expect(client.getQueryData(queryKeys.session(session.id))).toBeUndefined();
  });

  it('com a tela aberta, espera a tela sair para tirar o detalhe', () => {
    const client = testQueryClient();
    const session = makeSession();
    const leave = openScreen(client, session);

    dropDeletedSession(client, session.id);
    expect(client.getQueryData(queryKeys.session(session.id))).toEqual(session);
    leave();
    expect(client.getQueryData(queryKeys.session(session.id))).toBeUndefined();
  });

  it('session.deleted da música excluída aqui mantém a tela até ela sair', () => {
    const client = testQueryClient();
    const handler = createLiveEventHandler(client);
    const session = makeSession();
    const leave = openScreen(client, session);
    deleteHere(client, session);
    expect(deletedHere(client, session.id)).toBe(true);

    handler.handle({ type: 'session.deleted', data: { id: session.id } });
    expect(client.getQueryData(queryKeys.session(session.id))).toEqual(session);
    leave();
    expect(client.getQueryData(queryKeys.session(session.id))).toBeUndefined();
    handler.dispose();
  });

  it('session.deleted de outro aparelho tira o detalhe mesmo com a tela aberta', () => {
    const client = testQueryClient();
    const handler = createLiveEventHandler(client);
    const session = makeSession();
    const leave = openScreen(client, session);
    expect(deletedHere(client, session.id)).toBe(false);

    handler.handle({ type: 'session.deleted', data: { id: session.id } });
    expect(client.getQueryCache().find({ queryKey: queryKeys.session(session.id) })).toBe(
      undefined,
    );
    leave();
    handler.dispose();
  });
});
