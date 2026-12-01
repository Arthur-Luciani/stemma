import { makeSystemUpdate, makeUpdateRun } from '../../test/fixtures';
import { failureText, RECENT_MS, updateView } from './status';

describe('updateView', () => {
  it('sucesso antigo vira "está na mais recente"', () => {
    const finished = new Date(Date.now() - RECENT_MS - 1000).toISOString();
    const data = makeSystemUpdate({
      current_version: '1.5.1',
      last_run: makeUpdateRun({ state: 'succeeded', finished_at: finished }),
    });
    expect(updateView(data).kind).toBe('upToDate');
  });

  it('versão mais nova logo depois de atualizar continua aparecendo', () => {
    const data = makeSystemUpdate({
      current_version: '1.5.1',
      latest_version: '1.5.2',
      available: true,
      last_run: makeUpdateRun({ state: 'succeeded', finished_at: new Date().toISOString() }),
    });
    expect(updateView(data)).toEqual({ kind: 'available', target: '1.5.2', lastFailure: null });
  });

  it('sem conseguir consultar o GitHub', () => {
    const data = makeSystemUpdate({ check: 'unavailable', latest_version: null });
    expect(updateView(data).kind).toBe('unknown');
  });

  it('o motivo da falha não repete o "continua no ar"', () => {
    expect(failureText('A v1.5.1 falhou. A v1.5.0 continua no ar.', '1.5.0')).toBe(
      'A v1.5.1 falhou. A v1.5.0 continua no ar.',
    );
    expect(failureText(null, '1.5.0')).toBe('A v1.5.0 continua no ar.');
  });
});
