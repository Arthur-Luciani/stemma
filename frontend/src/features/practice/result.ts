import type { AttemptResult, PracticeAttempt, Rudiment } from '../../api/types';
import { strings } from '../../strings';
import { BEATS_PER_BAR, BPM_MIN, BPM_STEP, clampBpm } from './rudiment';

const t = strings.practice.result;

type Hand = 'R' | 'L';
export type ResultTab = 'tempo' | 'maos' | 'dinamica' | 'notas';
export const RESULT_TABS: readonly ResultTab[] = ['tempo', 'maos', 'dinamica', 'notas'];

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
 * A ordem da nota principal `indice` contando os enfeites, como no protótipo: no Flam Tap
 * (lR R rL L) a 5ª nota é o primeiro L. A análise manda a ordem da principal no ciclo; o enfeite
 * vem do dado do rudimento.
 */
export function ordinal(rudiment: Rudiment, indice: number): string {
  let n = 0;
  for (const [i, nota] of rudiment.notas.entries()) {
    n += nota.enfeite?.n ?? 0;
    n += 1;
    if (i === indice) break;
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
    pct: roundPct(a.result.tentativa.pct_no_tempo),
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

/** As duas linhas de conferir embaixo do veredito: tempo (precisa 90%) e acentos (16 de 16). */
export function criteria(r: AttemptResult): Criterion[] {
  const tt = r.tentativa;
  const need = tt.criterio_pct;
  const out: Criterion[] = [
    { ok: roundPct(tt.pct_no_tempo) >= need, label: t.critTime, value: t.critNeed(need) },
  ];
  const approx = r.medido.forca === 'estimado' ? t.estimated : '';
  if (r.medido.forca === null) {
    if (tt.acentos > 0)
      out.push({ ok: true, label: t.critAccents, value: t.notMeasured, notMeasured: true });
    return out;
  }
  const strong = tt.acentos_fortes ?? 0;
  const extra = tt.fortes_fora ?? 0;
  if (tt.acentos > 0) {
    const value = `${approx}${t.critOf(strong, tt.acentos)}${extra ? ` · ${t.critExtra(extra)}` : ''}`;
    out.push({ ok: strong === tt.acentos && extra === 0, label: t.critAccents, value });
  } else if (extra > 0) {
    out.push({ ok: false, label: t.critStrong, value: `${approx}${t.critExtra(extra)}` });
  }
  return out;
}

/** O motivo de não ficar limpa: o que mais pesou, numa frase só de fatos. */
export function reason(rudiment: Rudiment, r: AttemptResult): string {
  const rs = t.reason;
  const out: string[] = [];
  for (const m of r.fatos.motivo ?? []) {
    const and = out.length ? rs.and : '';
    if (m.codigo === 'time') {
      let why: string;
      const ms = absMs(m.ms);
      switch (m.porque) {
        case 'missed':
          why = rs.missed(m.quantos ?? 0);
          break;
        case 'rushed':
        case 'dragged':
          why = rs.drift(m.porque === 'rushed', ms);
          break;
        case 'ahead':
        case 'behind':
          why = rs.side(m.porque === 'ahead', ms);
          break;
        case 'note':
          why = rs.note(ordinal(rudiment, m.indice ?? 0), m.mao ?? 'R', ms, (m.ms ?? 0) > 0);
          break;
        default:
          why = rs.spread(ms);
      }
      out.push(rs.time(m.faltou_pct ?? 0, why));
    } else if (m.codigo === 'weak_accents') {
      out.push(and + rs.weak(m.quantos ?? 0, m.de ?? 0));
    } else {
      out.push(and + rs.strong(m.quantos ?? 0));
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

export function tempoAnswer(r: AttemptResult): Answer {
  const c = r.fatos.tempo.codigo;
  // Com o som pelo Bluetooth, o lado não é medido: "no clique" vira "regular".
  const text =
    c === 'on_click' && r.som?.saida === 'bluetooth' ? t.tempo.bluetoothAnswer : t.tempo.answer[c];
  return { ok: c === 'on_click', text };
}

export function driftAnswer(r: AttemptResult): Answer {
  const f = r.fatos.tempo;
  return { ok: f.fim === 'same', text: t.tempo.driftAnswer(f.fim, absMs(f.aceleracao_ms)) };
}

export function handsEscapeAnswer(rudiment: Rudiment, r: AttemptResult): Answer {
  const e = r.fatos.maos.escapa;
  return e
    ? { ok: false, text: t.maos.escapes(ordinal(rudiment, e.indice), e.mao) }
    : { ok: true, text: t.maos.none };
}

export function handsSideAnswer(r: AttemptResult): Answer {
  const f = r.fatos.maos;
  if (!f.lados || f.lados === 'same') return { ok: true, text: t.maos.same };
  return {
    ok: false,
    text: t.maos.left(absMs(f.esquerda_menos_direita_ms), f.lados === 'left_late'),
  };
}

export function dynamicsAnswer(r: AttemptResult): Answer {
  const d = r.fatos.dinamica;
  switch (d.codigo) {
    case 'not_measured':
      return { ok: true, text: t.notMeasured, notMeasured: true };
    case 'no_accents':
      return { ok: true, text: t.dinamica.noAccents };
    case 'all':
      return { ok: true, text: t.dinamica.all };
    case 'weak':
      return { ok: false, text: t.dinamica.weak(d.fracos, d.acentos) };
    default:
      return { ok: false, text: t.dinamica.extra(d.fortes_fora) };
  }
}

export function notesAnswer(r: AttemptResult): Answer {
  const bars = r.fatos.notas.compassos_com_erro;
  return bars.length ? { ok: false, text: t.notas.bars(bars) } : { ok: true, text: t.notas.none };
}

/** Os trechos de compassos de cada quarto da tentativa: "c. 1", "c. 2–3". */
export function quarterLabel(bars: number, k: number): string {
  const a = Math.floor((k * bars) / 4) + 1;
  const b = Math.max(a, Math.floor(((k + 1) * bars) / 4));
  return t.tempo.quarter(a, b);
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
      indice: number;
      /** Só na aba Notas: a nota tocada. */
      nota?: AttemptResult['notas'][number];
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
  grade: number,
  width: number,
  maxRows = 2,
): { rowBeats: number; pageBeats: number; cell: number } {
  for (const b of [4, 2, 1]) {
    const per = b * grade;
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
  const cycle = rudiment.grade * rudiment.tempos;
  const pos = ((slot % cycle) + cycle) % cycle;
  const indice = rudiment.notas.findIndex((n) => n.pos === pos);
  const n = rudiment.notas[indice];
  if (!n) return { key, rest: true };
  return {
    key,
    rest: false,
    hand: n.mao,
    accent: n.acento,
    grace: n.enfeite ? n.enfeite.mao.toLowerCase().repeat(n.enfeite.n) : '',
    indice,
  };
}

/**
 * Mãos e Dinâmica: o rudimento repetido, uma página por vez (o protótipo mostra um compasso; num
 * ciclo mais longo que a página, os botões trocam a página). Cada casa aponta para a nota do ciclo.
 */
export function cyclePages(rudiment: Rudiment, pageBeats: number): number {
  return Math.max(1, Math.ceil(rudiment.tempos / pageBeats));
}

export function cyclePage(rudiment: Rudiment, pageBeats: number, page: number): SheetItem[] {
  const per = pageBeats * rudiment.grade;
  const out: SheetItem[] = [];
  for (let q = page * per; q < (page + 1) * per; q++) out.push(noteItem(rudiment, q, q));
  return out;
}

/** Os rótulos dos botões de página: "c. 1" quando a página é um compasso, "t. 1–2" se for menos. */
export function pageLabel(pageBeats: number, page: number): string {
  if (pageBeats >= BEATS_PER_BAR) return t.pageCompasso(page + 1);
  const a = page * pageBeats + 1;
  return t.pageBeats(a, a + pageBeats - 1);
}

/** Quantos compassos a tentativa tem nas notas analisadas. */
export function barCount(r: AttemptResult): number {
  return r.notas.at(-1)?.compasso ?? 1;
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
  const len = rudiment.notas.length;
  const cycle = rudiment.grade * rudiment.tempos;
  const bySlot = new Map<number, AttemptResult['notas'][number]>();
  for (const n of r.notas) bySlot.set(Math.floor(n.k / len) * cycle + n.pos, n);
  const lastSlot = Math.max(...bySlot.keys());
  const per = pageBeats * rudiment.grade;
  const start = (bar - 1) * BEATS_PER_BAR * rudiment.grade + page * per;
  const out: SheetItem[] = [];
  for (let q = start; q < start + per && q <= lastSlot; q++) {
    const item = noteItem(rudiment, q, q);
    if (item.rest) out.push(item);
    else out.push({ ...item, nota: bySlot.get(q) });
  }
  return out;
}

/** A nota tocada errou o tempo (fora dos 25 ms ou falta). */
export function lateNote(n: AttemptResult['notas'][number] | undefined): boolean {
  return n !== undefined && !n.no_tempo;
}

/** A força errou: acento que não saiu forte ou nota forte fora do lugar (só com força medida). */
export function wrongForce(n: AttemptResult['notas'][number] | undefined): boolean {
  return n !== undefined && n.forte !== null && n.forte !== n.acento;
}

/** Compassos com problema de força (em cima) e de tempo (embaixo), para as casas numeradas. */
export function barProblems(r: AttemptResult): { force: Set<number>; time: Set<number> } {
  const force = new Set<number>();
  const time = new Set<number>();
  for (const c of r.compassos) {
    if (!c.tempo_ok) time.add(c.compasso);
    if (c.forca_ok === false) force.add(c.compasso);
  }
  return { force, time };
}
