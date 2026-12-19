import type {
  HistoryTrends,
  PracticeAttemptItem,
  PracticeSummary,
  Rudiment,
} from '../../api/types';
import { strings } from '../../strings';
import { dayKey, shortDate } from './progress';
import { ordinal, type Answer } from './result';

const h = strings.practice.history;

/** "2026-12-17" (um dia, sem hora) como data local. */
export function localDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}

/** Minutos inteiros de uma duração em ms. */
export function minutes(ms: number): number {
  return Math.round(ms / 60000);
}

/** Os números do Seu treino como a tela usa (a API calcula tudo, nos dias do aparelho). */
export interface TrainingSummary {
  today: Date;
  /** Tentativas por dia (chave `dayKey`). */
  perDay: ReadonlyMap<string, number>;
  daysThisWeek: number;
  /** Soma dos ganhos de BPM limpo no mês, quantos rudimentos subiram e desde quando ("17/11"). */
  gain: { sum: number; rudiments: number; since: string };
  /** Minutos tocando nas 7 semanas e nesta semana. */
  minutes: number;
  minutesWeek: number;
  monthClean: number;
  monthAttempts: number;
  played: number;
  /** Os rudimentos tocados, do último ao primeiro. */
  recent: readonly number[];
}

export function trainingOf(s: PracticeSummary): TrainingSummary {
  return {
    today: localDate(s.hoje),
    perDay: new Map(s.dias.map((d) => [d.dia, d.tentativas])),
    daysThisWeek: s.dias_nesta_semana,
    gain: {
      sum: s.ganho.bpm,
      rudiments: s.ganho.rudimentos,
      since: shortDate(localDate(s.ganho.desde)),
    },
    minutes: minutes(s.tocado_ms_mapa),
    minutesWeek: minutes(s.tocado_ms_semana),
    monthClean: s.limpas_no_mes,
    monthAttempts: s.tentativas_no_mes,
    played: s.rudimentos_tocados,
    recent: s.rudimentos_recentes ?? [],
  };
}

/** Sem resumo ainda (carregando, sem PC): o painel zerado, com hoje do aparelho. */
export function emptyTraining(today = new Date()): TrainingSummary {
  const since = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 30);
  return {
    today,
    perDay: new Map(),
    daysThisWeek: 0,
    gain: { sum: 0, rudiments: 0, since: shortDate(since) },
    minutes: 0,
    minutesWeek: 0,
    monthClean: 0,
    monthAttempts: 0,
    played: 0,
    recent: [],
  };
}

/** As tentativas agrupadas pelo dia do aparelho, na ordem em que vieram (a mais nova em cima). */
export function byDay(
  items: readonly PracticeAttemptItem[],
): { key: string; label: string; items: PracticeAttemptItem[] }[] {
  const out: { key: string; label: string; items: PracticeAttemptItem[] }[] = [];
  for (const it of items) {
    const d = new Date(it.created_at);
    const key = dayKey(d);
    const last = out.at(-1);
    if (last?.key === key) last.items.push(it);
    else out.push({ key, label: shortDate(d), items: [it] });
  }
  return out;
}

/** "3,4 min", como no protótipo (uma casa decimal, vírgula). */
export function decimalMinutes(ms: number): string {
  return (Math.round(ms / 6000) / 10).toFixed(1).replace('.', ',');
}

// ---------------------------------------------------------------------------- tendências

/** Tempo, "Está ficando no clique?". */
export function trendTempoAnswer(tr: HistoryTrends): Answer | null {
  const t = tr.tempo;
  if (!t) return null;
  const ms = Math.round(t.ms ?? 0);
  switch (t.codigo) {
    case 'firm':
      return { ok: true, text: h.tempo.firm };
    case 'loose':
      return { ok: false, text: h.tempo.loose };
    case 'firmer':
      return { ok: true, text: h.tempo.firmer(ms) };
    case 'looser':
      return { ok: false, text: h.tempo.looser(ms) };
    case 'same':
      return { ok: true, text: h.tempo.same };
  }
}

/** Mãos, "As mãos estão se igualando?". */
export function trendHandsAnswer(tr: HistoryTrends): Answer | null {
  const m = tr.maos;
  if (!m) return null;
  switch (m.codigo) {
    case 'same':
      return { ok: true, text: h.maos.same };
    case 'converging':
      return { ok: true, text: h.maos.converging };
    case 'apart':
      return { ok: false, text: h.maos.apart(Math.round(m.ms)) };
  }
}

/** Dinâmica, "Os acentos estão saindo?". */
export function trendDynamicsAnswer(tr: HistoryTrends): Answer {
  const d = tr.dinamica;
  switch (d.codigo) {
    case 'no_accents':
      return { ok: true, text: h.dinamica.noAccents };
    case 'not_measured':
      return { ok: true, text: strings.practice.result.notMeasured, notMeasured: true };
    case 'ok':
      return { ok: true, text: h.dinamica.ok };
    case 'missing':
      return { ok: false, text: h.dinamica.missing(d.faltou, d.de) };
  }
}

/** Notas, "Qual nota escapa sempre?". */
export function trendNotesAnswer(rudiment: Rudiment, tr: HistoryTrends): Answer {
  const n = tr.notas;
  const i = n?.escapa;
  if (!n || i == null) return { ok: true, text: h.notas.none };
  const pos = n.posicoes[i];
  return { ok: false, text: h.notas.escapes(ordinal(rudiment, i), pos?.mao ?? 'R') };
}

/** A frase embaixo da folha: "A 4ª nota, o R, saiu fora em 4 das últimas 5 tentativas." */
export function trendNotesText(rudiment: Rudiment, tr: HistoryTrends): string {
  const n = tr.notas;
  const i = n?.escapa;
  if (!n || i == null) return h.notas.noneText;
  const pos = n.posicoes[i];
  return h.notas.escapesText(ordinal(rudiment, i), pos?.mao ?? 'R', pos?.fora ?? 0, n.tentativas);
}

// ---------------------------------------------------------------------------- gráficos

/** A % de acentos certos de uma tentativa; `null` sem acento ou sem força medida. */
export function accentPct(it: PracticeAttemptItem): number | null {
  if (!it.accents || it.accents_strong == null) return null;
  return Math.round((it.accents_strong / it.accents) * 100);
}

/**
 * O caminho em degraus do BPM limpo (protótipo): começa na primeira limpa e só sobe, numa reta
 * horizontal até cada limpa mais rápida, e segue até a última tentativa.
 */
export function stepPath(
  items: readonly PracticeAttemptItem[],
  x: (i: number) => number,
  y: (bpm: number) => number,
): string {
  let best: number | null = null;
  let d = '';
  for (const [i, it] of items.entries()) {
    if (!it.clean || (best !== null && it.bpm <= best)) continue;
    d +=
      best === null
        ? `M${x(i).toFixed(1)} ${y(it.bpm).toFixed(1)}`
        : `H${x(i).toFixed(1)}V${y(it.bpm).toFixed(1)}`;
    best = it.bpm;
  }
  if (best !== null) d += `H${x(items.length - 1).toFixed(1)}`;
  return d;
}
