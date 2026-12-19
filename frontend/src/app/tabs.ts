import { strings } from '../strings';

/** As três seções do app (ADR 0038). A aba ativa vem só do caminho, nunca de estado. */
export type TabId = 'musicas' | 'partituras' | 'pratica';

export interface TabDef {
  id: TabId;
  /** A raiz da seção: tocar na aba vai para cá. */
  root: string;
  label: string;
}

export const TABS: readonly TabDef[] = [
  { id: 'musicas', root: '/', label: strings.tabs.musicas },
  { id: 'partituras', root: '/partituras', label: strings.tabs.partituras },
  { id: 'pratica', root: '/pratica', label: strings.tabs.pratica },
];

function under(pathname: string, root: string): boolean {
  return pathname === root || pathname.startsWith(`${root}/`);
}

/** `/partituras…` é Partituras, `/pratica…` é Prática; todo o resto é Músicas. */
export function tabForPath(pathname: string): TabId {
  if (under(pathname, '/partituras')) return 'partituras';
  if (under(pathname, '/pratica')) return 'pratica';
  return 'musicas';
}

export type TabMove = 'push' | 'replace' | 'none';

/**
 * O que um toque na aba faz com o histórico (ADR 0038): outra aba empilha a raiz dela (o back
 * volta para onde se estava); a mesma aba, de uma subtela, volta para a raiz trocando a entrada;
 * na raiz, nada.
 */
export function tabMove(pathname: string, tab: TabDef): TabMove {
  if (tabForPath(pathname) !== tab.id) return 'push';
  return pathname === tab.root ? 'none' : 'replace';
}
