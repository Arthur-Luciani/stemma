import { TABS, tabForPath, tabMove, type TabDef, type TabId } from './tabs';

function byId(id: TabId): TabDef {
  const tab = TABS.find((t) => t.id === id);
  if (!tab) throw new Error(id);
  return tab;
}

describe('tabForPath', () => {
  it.each([
    ['/', 'musicas'],
    ['/add', 'musicas'],
    ['/sessions/abc', 'musicas'],
    ['/nuvem/orcamento', 'musicas'],
    ['/sobre', 'musicas'],
    ['/partituras', 'partituras'],
    ['/partituras/x', 'partituras'],
    ['/pratica', 'pratica'],
    ['/pratica/paradiddle', 'pratica'],
    // Só o segmento inteiro conta.
    ['/praticas', 'musicas'],
  ])('%s → %s', (path, tab) => {
    expect(tabForPath(path)).toBe(tab);
  });
});

describe('tabMove', () => {
  it('outra aba empilha', () => {
    expect(tabMove('/add', byId('pratica'))).toBe('push');
  });
  it('a mesma aba numa subtela troca a entrada', () => {
    expect(tabMove('/sessions/abc', byId('musicas'))).toBe('replace');
    expect(tabMove('/pratica/x', byId('pratica'))).toBe('replace');
  });
  it('na raiz não faz nada', () => {
    expect(tabMove('/', byId('musicas'))).toBe('none');
    expect(tabMove('/pratica', byId('pratica'))).toBe('none');
  });
});
