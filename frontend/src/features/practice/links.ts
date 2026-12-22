/** De onde o histórico foi aberto (`location.state.from`): da tela de praticar ou do Seu treino. */
export interface HistoryState {
  from?: 'practice' | 'training';
}

/** O endereço do histórico de um rudimento (#297). */
export function historyUrl(n: number): string {
  return `/pratica/${String(n)}/historico`;
}
