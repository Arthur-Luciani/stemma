/** Texto colado/digitado que é um link (vai direto para o Adicionar, que escolhe o vídeo). */
export const isLink = (q: string) => /^https?:\/\//i.test(q.trim());

/** `/add` com a busca (ou o link) já preenchida. */
export const addPath = (q: string) => `/add?${new URLSearchParams({ q }).toString()}`;
