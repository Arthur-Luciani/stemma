/**
 * O que a lista mostra do treino de cada rudimento e do painel Seu treino (ADR 0039). Os números
 * chegam com as tentativas (#295) e o histórico (#297); até lá, nenhum rudimento foi tocado e as
 * telas mostram só o que já existe.
 */
export interface RudimentProgress {
  attempts: number;
  cleanBpm: number | null;
  /** A primeira tentativa limpa: é dela que a evolução conta. */
  firstClean: { bpm: number; at: string } | null;
  /** Instante (ISO, com timezone) da última tentativa. */
  lastAttemptAt: string | null;
}

export type Evolution =
  | { kind: 'never' }
  | { kind: 'noClean'; attempts: number }
  | { kind: 'up'; gain: number; since: string }
  | { kind: 'clean'; since: string };

/** A evolução em texto embaixo do nome: "+16 BPM desde 10/11", sem ícone que mude. */
export function evolution(p: RudimentProgress | undefined): Evolution {
  if (!p || p.attempts === 0) return { kind: 'never' };
  if (p.cleanBpm === null || !p.firstClean) return { kind: 'noClean', attempts: p.attempts };
  const since = shortDate(p.firstClean.at);
  const gain = p.cleanBpm - p.firstClean.bpm;
  return gain > 0 ? { kind: 'up', gain, since } : { kind: 'clean', since };
}

/** "10/11", no fuso do aparelho. */
export function shortDate(when: string | Date): string {
  const d = typeof when === 'string' ? new Date(when) : when;
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
}

/** "19:40", no fuso do aparelho. */
export function shortTime(iso: string): string {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** Chave do dia no fuso do aparelho: "2026-12-18". */
export function dayKey(d: Date): string {
  return `${String(d.getFullYear())}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const CALENDAR_WEEKS = 7;

export interface CalendarDay {
  key: string;
  /** Tentativas no dia. */
  count: number;
  today: boolean;
  future: boolean;
}

/**
 * O mapa do Seu treino: 7 semanas (colunas, de segunda a domingo) terminando na semana de hoje.
 * Devolve as colunas, cada uma com os 7 dias.
 */
export function calendarWeeks(today: Date, perDay: ReadonlyMap<string, number>): CalendarDay[][] {
  const dow = (today.getDay() + 6) % 7;
  const start = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate() - dow - 7 * (CALENDAR_WEEKS - 1),
  );
  const todayKey = dayKey(today);
  const weeks: CalendarDay[][] = [];
  for (let w = 0; w < CALENDAR_WEEKS; w++) {
    const days: CalendarDay[] = [];
    for (let d = 0; d < 7; d++) {
      const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + d);
      const key = dayKey(date);
      days.push({
        key,
        count: perDay.get(key) ?? 0,
        today: key === todayKey,
        future: w === CALENDAR_WEEKS - 1 && d > dow,
      });
    }
    weeks.push(days);
  }
  return weeks;
}
