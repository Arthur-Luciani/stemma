import type { CloudStatus } from '../../api/types';
import { strings } from '../../strings';

/** O que a tela mostra: a conta, ou "indisponível" quando falta credencial ou cofre. */
export type CloudView = 'unavailable' | CloudStatus['state'];

export function cloudView(status: CloudStatus): CloudView {
  return status.available ? status.state : 'unavailable';
}

/** Resumo de uma linha (o Sobre): o estado, ou a conta conectada. */
export function cloudSummary(status: CloudStatus): string {
  const view = cloudView(status);
  if (view === 'connected' && status.account_email) return status.account_email;
  return strings.cloud.summary[view];
}

/** `https://www.google.com/device` → `google.com/device` (o que a pessoa digita). */
export function deviceLabel(url: string): string {
  return url
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/$/, '');
}

/** Hora curta (`14:32`) do vencimento do código. */
export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}
