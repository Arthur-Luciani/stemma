import type { SessionListParams, Stem } from '../api/types';

/** Chaves do TanStack Query. Tudo de sessão começa com `['sessions']`. */
export const queryKeys = {
  sessions: ['sessions'] as const,
  sessionLists: ['sessions', 'list'] as const,
  sessionList: (params: SessionListParams) => ['sessions', 'list', params] as const,
  /** Biblioteca do celular: rolagem infinita. */
  sessionLibrary: (params: Omit<SessionListParams, 'offset' | 'limit'>) =>
    ['sessions', 'list', 'library', params] as const,
  /** Biblioteca do PC: uma página numerada (#114). */
  sessionLibraryPage: (
    params: Omit<SessionListParams, 'offset' | 'limit'>,
    page: number,
    pageSize: number,
  ) => ['sessions', 'list', 'library-page', params, page, pageSize] as const,
  session: (id: string) => ['sessions', 'detail', id] as const,
  peaks: (id: string, stem: Stem) => ['sessions', 'peaks', id, stem] as const,
  /** Peaks do áudio baixado (ADR 0026): só durante o processamento. */
  sourcePeaks: (id: string) => ['sessions', 'peaks', id, 'source'] as const,
  /** Todos os peaks da sessão (stems e origem), para descartar quando o áudio muda. */
  sessionPeaks: (id: string) => ['sessions', 'peaks', id] as const,
  // O ícone entra na chave: outra capa ("Escolher outro vídeo", reprocessar) busca o painel novo.
  coverPanel: (id: string, cover: string | null) =>
    ['sessions', 'cover-panel', id, cover ?? ''] as const,
  coverOptions: (id: string, refresh = false) =>
    ['sessions', 'cover-options', id, refresh] as const,
  generatedCover: (id: string, seed: number) => ['sessions', 'cover-generated', id, seed] as const,
  mix: (id: string) => ['sessions', 'mix', id] as const,
  beats: (id: string) => ['sessions', 'beats', id] as const,
  sections: (id: string) => ['sessions', 'sections', id] as const,
  exports: (id: string) => ['sessions', 'exports', id] as const,
  presets: ['presets'] as const,
  jobs: ['jobs'] as const,
  systemUpdate: ['system', 'update'] as const,
  ytdlp: ['system', 'ytdlp'] as const,
  diskUsage: ['system', 'disk'] as const,
  health: ['system', 'health'] as const,
  /** Armazenamento na nuvem (ADR 0030); ao vivo pelo `cloud.updated`. */
  cloud: ['system', 'cloud'] as const,
  /** Restaurar a biblioteca da nuvem num PC novo (#176). */
  cloudRestore: ['system', 'cloud', 'restore'] as const,
  search: (q: string) => ['search', q] as const,
  artists: (q: string) => ['artists', q] as const,
  /** Artista ▾ da Biblioteca (#78): mais opções que o autocomplete do Adicionar. */
  artistOptions: (q: string) => ['artists', 'options', q] as const,
  /** Repertórios (#77): a lista (com busca e com `contains` de uma música) e o detalhe. */
  setlists: ['setlists'] as const,
  setlistList: (q: string, sessionId?: string) => ['setlists', 'list', q, sessionId] as const,
  setlist: (id: string) => ['setlists', 'detail', id] as const,
  /** Prática (ADR 0039): os 40 rudimentos, que não mudam com o uso. */
  rudiments: ['practice', 'rudiments'] as const,
  /** Uma tentativa guardada com o resultado (#296). */
  practiceAttempt: (id: string) => ['practice', 'attempts', id] as const,
  /** O que muda a cada tentativa guardada: as listas de tentativas e o Seu treino (#297). */
  practiceProgress: ['practice', 'progress'] as const,
  /** As tentativas de um rudimento, com o histórico dele, ou de todos (`null`). */
  practiceAttempts: (rudiment: number | null) =>
    ['practice', 'progress', 'attempts', rudiment] as const,
  practiceSummary: (tzOffset: number) => ['practice', 'progress', 'summary', tzOffset] as const,
};
