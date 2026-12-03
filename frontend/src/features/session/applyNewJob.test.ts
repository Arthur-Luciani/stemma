import { QueryClient } from '@tanstack/react-query';

import { queryKeys } from '../../app/queryKeys';
import { makeJob, makeSession } from '../../test/fixtures';
import { applyNewJob } from './hooks';

describe('applyNewJob', () => {
  it('descarta os peaks em cache: a fita do job novo não mostra o áudio antigo', () => {
    const client = new QueryClient();
    const session = makeSession({ state: 'queued' });
    const other = makeSession({ id: 'outra' });
    const peaks = { duration_s: 60, peaks: [0.5] };
    client.setQueryData(queryKeys.peaks(session.id, 'vocals'), peaks);
    client.setQueryData(queryKeys.sourcePeaks(session.id), peaks);
    client.setQueryData(queryKeys.peaks(other.id, 'vocals'), peaks);

    applyNewJob(client, makeJob({ state: 'queued' }, session));

    expect(client.getQueryData(queryKeys.peaks(session.id, 'vocals'))).toBeUndefined();
    expect(client.getQueryData(queryKeys.sourcePeaks(session.id))).toBeUndefined();
    expect(client.getQueryData(queryKeys.peaks(other.id, 'vocals'))).toEqual(peaks);
  });
});
