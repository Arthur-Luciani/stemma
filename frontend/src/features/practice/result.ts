import type { AttemptResult, PracticeAttempt, Rudiment } from '../../api/types';
import { strings } from '../../strings';
import { BEATS_PER_BAR, BPM_MIN, BPM_STEP, clampBpm } from './rudiment';

const t = strings.practice.result;

type Hand = 'R' | 'L';
export type ResultTab = 'timing' | 'hands' | 'dynamics' | 'notes';
export const RESULT_TABS: readonly ResultTab[] = ['timing', 'hands', 'dynamics', 'notes'];

/** O nome de cada aba na URL, em português como as rotas. */
const TAB_SLUGS: Record<ResultTab, string> = {
  timing: 'tempo',
  hands: 'maos',
  dynamics: 'dinamica',
  notes: 'notas',
};

export function tabSlug(tab: ResultTab): string {
  return TAB_SLUGS[tab];
}

/** A aba do valor da URL; sem aba (ou com uma que não existe), a primeira. */
export function tabFromSlug(slug: string | null): ResultTab {
  return RESULT_TABS.find((tab) => TAB_SLUGS[tab] === slug) ?? 'timing';
}

/** ms arredondado, com sinal de menos tipográfico: "+12", "−8", "0". */
export function signed(ms: number | null | undefined): string {
  return t.signedMs(Math.round(ms ?? 0));
}

/** ms sem sinal, arredondado. */
export function absMs(ms: number | null | undefined): number {
  return Math.abs(Math.round(ms ?? 0));
}

/** Porcentagem arredondada como no critério (meio para cima). */
export function roundPct(pct: number): number {
  return Math.floor(pct + 0.5);
}

/**
 * A ordem da nota principal `index` contando os enfeites, como no protótipo: no Flam Tap
 * (lR R rL L) a 5ª nota é o primeiro L. A análise manda a ordem da principal no ciclo; o enfeite
 * vem do dado do rudimento.
 */
export function ordinal(rudiment: Rudiment, index: number): string {
  let n = 0;
  for (const [i, note] of rudiment.notes.entries()) {
    n += note.grace?.n ?? 0;
    n += 1;
    if (i === index) break;
  }
  return t.ordinal(n);
}

export interface Verdict {
  pct: number;
  clean: boolean;
  /** Só quando parou antes do fim. */
  stoppedAt: number | null;
  newClean: boolean;
}

export function verdict(a: PracticeAttempt): Verdict {
  return {
    pct: roundPct(a.result.totals.pct_in_time),
    clean: a.clean,
    stoppedAt: a.bars_played < a.bars_requested ? a.bars_played : null,
    newClean: a.new_clean_bpm,
  };
}

export interface Criterion {
  ok: boolean;
  label: string;
  value: string;
  /** A porta não mede a força: o critério diz "não medido". */
  notMeasured?: boolean;
}

/**
 * As duas linhas de conferir embaixo do veredito: tempo (precisa 90%) e acentos (16 de 16). Quem diz
 * se os acentos passaram é o PC, com a folga da limpa (#359): 15 de 16 passa.
 */
export function criteria(r: AttemptResult): Criterion[] {
  const tt = r.totals;
  const need = tt.criterion_pct;
  const out: Criterion[] = [
    { ok: roundPct(tt.pct_in_time) >= need, label: t.critTime, value: t.critNeed(need) },
  ];
  const approx = r.measured.force === 'estimated' ? t.estimated : '';
  if (r.measured.force === null) {
    if (tt.accents > 0)
      out.push({ ok: true, label: t.critAccents, value: t.notMeasured, notMeasured: true });
    return out;
  }
  const strong = tt.accents_strong ?? 0;
  const extra = tt.strong_misplaced ?? 0;
  // As tentativas de antes da #359 não têm `force_ok`: elas pediam todos os acentos e nenhuma a mais.
  const ok = tt.force_ok ?? (strong === tt.accents && extra === 0);
  if (tt.accents > 0) {
    const value = `${approx}${t.critOf(strong, tt.accents)}${extra ? ` · ${t.critExtra(extra)}` : ''}`;
    out.push({ ok, label: t.critAccents, value });
  } else if (extra > 0) {
    out.push({ ok, label: t.critStrong, value: `${approx}${t.critExtra(extra)}` });
  }
  return out;
}

/** O motivo de não ficar limpa: o que mais pesou, numa frase só de fatos. */
export function reason(rudiment: Rudiment, r: AttemptResult): string {
  const rs = t.reason;
  const out: string[] = [];
  for (const m of r.facts.reason ?? []) {
    const and = out.length ? rs.and : '';
    if (m.code === 'time') {
      let why: string;
      const ms = absMs(m.ms);
      switch (m.cause) {
        case 'missed':
          why = rs.missed(m.count ?? 0);
          break;
        case 'rushed':
        case 'dragged':
          why = rs.drift(m.cause === 'rushed', ms);
          break;
        case 'ahead':
        case 'behind':
          why = rs.side(m.cause === 'ahead', ms);
          break;
        case 'note':
          why = rs.note(ordinal(rudiment, m.index ?? 0), m.hand ?? 'R', ms, (m.ms ?? 0) > 0);
          break;
        default:
          why = rs.spread(ms);
      }
      out.push(rs.time(m.missing_pct ?? 0, why));
    } else if (m.code === 'weak_accents') {
      out.push(and + rs.weak(m.count ?? 0, m.total ?? 0));
    } else {
      out.push(and + rs.strong(m.count ?? 0));
    }
  }
  return out.join(' ');
}

export interface Answer {
  ok: boolean;
  text: string;
  /** Sem medida: o selo vira "não medido". */
  notMeasured?: boolean;
}

export function timingAnswer(r: AttemptResult): Answer {
  const c = r.facts.timing.code;
  return { ok: c === 'on_click', text: t.timing.answer[c] };
}

export function driftAnswer(r: AttemptResult): Answer {
  const f = r.facts.timing;
  return { ok: f.ending === 'same', text: t.timing.driftAnswer(f.ending, absMs(f.drift_ms)) };
}

export function handsEscapeAnswer(rudiment: Rudiment, r: AttemptResult): Answer {
  const e = r.facts.hands.escaping;
  return e
    ? { ok: false, text: t.hands.escapes(ordinal(rudiment, e.index), e.hand) }
    : { ok: true, text: t.hands.none };
}

export function handsSideAnswer(r: AttemptResult): Answer {
  const f = r.facts.hands;
  if (!f.sides || f.sides === 'same') return { ok: true, text: t.hands.same };
  return {
    ok: false,
    text: t.hands.left(absMs(f.left_minus_right_ms), f.sides === 'left_late'),
  };
}

export function dynamicsAnswer(r: AttemptResult): Answer {
  const d = r.facts.dynamics;
  switch (d.code) {
    case 'not_measured':
      return { ok: true, text: t.notMeasured, notMeasured: true };
    case 'no_accents':
      return { ok: true, text: t.dynamics.noAccents };
    case 'all':
      return { ok: true, text: t.dynamics.all };
    case 'weak':
      return { ok: false, text: t.dynamics.weak(d.weak, d.accents) };
    default:
      return { ok: false, text: t.dynamics.extra(d.strong_misplaced) };
  }
}

export function notesAnswer(r: AttemptResult): Answer {
  const bars = r.facts.notes.bars_with_errors;
  return bars.length ? { ok: false, text: t.notes.bars(bars) } : { ok: true, text: t.notes.none };
}

/** Os trechos de compassos de cada quarto da tentativa: "c. 1", "c. 2–3". */
export function quarterLabel(bars: number, k: number): string {
  const a = Math.floor((k * bars) / 4) + 1;
  const b = Math.max(a, Math.floor(((k + 1) * bars) / 4));
  return t.timing.quarter(a, b);
}

/** Os botões do pé: tocar de novo e o próximo andamento (subir 4 se limpa, descer 4 se não). */
export function nextBpm(a: PracticeAttempt): number {
  return a.clean ? clampBpm(a.bpm + BPM_STEP) : Math.max(BPM_MIN, a.bpm - BPM_STEP);
}

/** Vindo do histórico: praticar no limpo + 4, ou no andamento da tentativa sem limpa ainda. */
export function practiceBpm(a: PracticeAttempt, cleanBpm: number | null): number {
  return cleanBpm === null ? a.bpm : clampBpm(cleanBpm + BPM_STEP);
}

// ----------------------------------------------------------------------- a folha das análises

/** Uma casa da folha: pausa ou nota, com o que a análise diz dela. */
export type SheetItem =
  | { key: number; rest: true }
  | {
      key: number;
      rest: false;
      hand: Hand;
      accent: boolean;
      grace: string;
      /** A nota da sequência (ordem da principal no ciclo). */
      index: number;
      /** Só na aba Notas: a nota tocada. */
      note?: AttemptResult['notes'][number];
    };

const MIN_CELL = 24;
const MAX_CELL = 34;
export const SHEET_BEAT_GAP = 10;
export const SHEET_CELL_GAP = 2;

/**
 * As casas da folha das análises, como a da tela de praticar: linhas com 4, 2 ou 1 tempo, a maior
 * em que a casa fica com 24 px ou mais. Uma página tem até 2 linhas (o que cabe sem rolar): numa
 * grade cheia (fusas, sextinas) a página tem 2 tempos e o compasso vira duas páginas. Numa tela
 * baixa demais, a página fica com 1 linha (`maxRows`).
 */
export function sheetLayout(
  grid: number,
  width: number,
  maxRows = 2,
): { rowBeats: number; pageBeats: number; cell: number } {
  for (const b of [4, 2, 1]) {
    const per = b * grid;
    const cell = Math.floor((width - (b - 1) * SHEET_BEAT_GAP - (per - b) * SHEET_CELL_GAP) / per);
    if (cell >= MIN_CELL || b === 1) {
      return {
        rowBeats: b,
        pageBeats: Math.min(BEATS_PER_BAR, maxRows * b),
        cell: Math.min(MAX_CELL, cell),
      };
    }
  }
  return { rowBeats: 1, pageBeats: maxRows, cell: MIN_CELL };
}

function noteItem(rudiment: Rudiment, slot: number, key: number): SheetItem {
  const cycle = rudiment.grid * rudiment.beats;
  const pos = ((slot % cycle) + cycle) % cycle;
  const index = rudiment.notes.findIndex((n) => n.pos === pos);
  const n = rudiment.notes[index];
  if (!n) return { key, rest: true };
  return {
    key,
    rest: false,
    hand: n.hand,
    accent: n.accent,
    grace: n.grace ? n.grace.hand.toLowerCase().repeat(n.grace.n) : '',
    index,
  };
}

/**
 * Mãos e Dinâmica: o rudimento repetido, uma página por vez (o protótipo mostra um compasso; num
 * ciclo mais longo que a página, os botões trocam a página). Cada casa aponta para a nota do ciclo.
 */
export function cyclePages(rudiment: Rudiment, pageBeats: number): number {
  return Math.max(1, Math.ceil(rudiment.beats / pageBeats));
}

export function cyclePage(rudiment: Rudiment, pageBeats: number, page: number): SheetItem[] {
  const per = pageBeats * rudiment.grid;
  const out: SheetItem[] = [];
  for (let q = page * per; q < (page + 1) * per; q++) out.push(noteItem(rudiment, q, q));
  return out;
}

/** Os rótulos dos botões de página: "c. 1" quando a página é um compasso, "t. 1–2" se for menos. */
export function pageLabel(pageBeats: number, page: number): string {
  if (pageBeats >= BEATS_PER_BAR) return t.pageBar(page + 1);
  const a = page * pageBeats + 1;
  return t.pageBeats(a, a + pageBeats - 1);
}

/** Quantos compassos a tentativa tem nas notas analisadas. */
export function barCount(r: AttemptResult): number {
  return r.notes.at(-1)?.bar ?? 1;
}

/**
 * Notas: as casas de um compasso (ou da página dele) com a nota tocada em cada uma. Depois da
 * última nota (parou antes), as casas somem.
 */
export function barPage(
  rudiment: Rudiment,
  r: AttemptResult,
  bar: number,
  pageBeats: number,
  page: number,
): SheetItem[] {
  const len = rudiment.notes.length;
  const cycle = rudiment.grid * rudiment.beats;
  const bySlot = new Map<number, AttemptResult['notes'][number]>();
  for (const n of r.notes) bySlot.set(Math.floor(n.k / len) * cycle + n.pos, n);
  const lastSlot = Math.max(...bySlot.keys());
  const per = pageBeats * rudiment.grid;
  const start = (bar - 1) * BEATS_PER_BAR * rudiment.grid + page * per;
  const out: SheetItem[] = [];
  for (let q = start; q < start + per && q <= lastSlot; q++) {
    const item = noteItem(rudiment, q, q);
    if (item.rest) out.push(item);
    else out.push({ ...item, note: bySlot.get(q) });
  }
  return out;
}

/** A nota tocada errou o tempo (fora dos 25 ms ou falta). */
export function lateNote(n: AttemptResult['notes'][number] | undefined): boolean {
  return n !== undefined && !n.in_time;
}

/** A força errou: acento que não saiu forte ou nota forte fora do lugar (só com força medida). */
export function wrongForce(n: AttemptResult['notes'][number] | undefined): boolean {
  return n !== undefined && n.strong !== null && n.strong !== n.accent;
}

/** Compassos com problema de força (em cima) e de tempo (embaixo), para as casas numeradas. */
export function barProblems(r: AttemptResult): { force: Set<number>; time: Set<number> } {
  const force = new Set<number>();
  const time = new Set<number>();
  for (const c of r.bars) {
    if (!c.time_ok) time.add(c.bar);
    if (c.force_ok === false) force.add(c.bar);
  }
  return { force, time };
}
