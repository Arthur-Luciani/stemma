import type { Rudiment, RudimentFamily } from '../../api/types';
import { BEATS_PER_BAR } from '../../practice/schedule';
import { strings } from '../../strings';

export { BEATS_PER_BAR };

/** A ordem da folha da PAS e dos grupos da lista. */
export const FAMILIES: readonly RudimentFamily[] = ['Rulos', 'Diddles', 'Flams', 'Drags'];

/** Uma casa da grade: nota (com mão, acento, enfeite, rufo) ou pausa. */
export type Slot =
  | { k: number; beat: number; rest: true }
  | {
      k: number;
      beat: number;
      rest: false;
      hand: 'R' | 'L';
      accent: boolean;
      /** Letras do enfeite em minúscula, como no caderno ("l" no flam, "ll" no drag); "" sem enfeite. */
      grace: string;
      buzz: boolean;
    };

/** As casas de um ciclo do rudimento, com as pausas (a posição da grade sem nota). */
export function cycleSlots(r: Rudiment): Slot[] {
  const byPos = new Map(r.notas.map((n) => [n.pos, n]));
  const slots: Slot[] = [];
  for (let k = 0; k < r.grade * r.tempos; k++) {
    const beat = Math.floor(k / r.grade);
    const n = byPos.get(k);
    if (!n) {
      slots.push({ k, beat, rest: true });
      continue;
    }
    const grace = n.enfeite ? n.enfeite.mao.toLowerCase().repeat(n.enfeite.n) : '';
    slots.push({
      k,
      beat,
      rest: false,
      hand: n.mao,
      accent: n.acento,
      grace,
      buzz: n.rufo,
    });
  }
  return slots;
}

/**
 * A esteira da tela de praticar: o ciclo se repete até o fim do último compasso e é cortado ali,
 * sem voltar ao começo (ADR 0039: "o ciclo se repete até o fim do último compasso, mesmo que não
 * feche junto com ele").
 */
export function buildTrack(r: Rudiment, bars: number): Slot[] {
  const cycle = cycleSlots(r);
  const total = Math.max(1, bars) * BEATS_PER_BAR * r.grade;
  const track: Slot[] = [];
  for (let k = 0; k < total; k++) {
    const s = cycle[k % cycle.length];
    if (!s) continue;
    track.push({ ...s, k, beat: Math.floor(k / r.grade) });
  }
  return track;
}

/** Largura da folha da sequência no celular de 390 px (sem a borda e o respiro dela). */
export const SHEET_WIDTH = 294;
const MIN_CELL = 30;
const MAX_CELL = 48;
const BEAT_GAP = 10;
const CELL_GAP = 2;

/**
 * Quantos tempos cabem numa linha: 4, 2 ou 1 (sempre fecha o compasso), o maior em que a nota
 * ainda fica com 30 px ou mais. A nota cresce até 48 px para a linha encher a folha, então
 * colcheia, tercina, semicolcheia e fusa ocupam a tela do mesmo jeito.
 */
export function rowLayout(grade: number, width = SHEET_WIDTH): { beats: number; cell: number } {
  for (const beats of [4, 2, 1]) {
    const per = beats * grade;
    const cell = Math.floor((width - (beats - 1) * BEAT_GAP - (per - beats) * CELL_GAP) / per);
    if (cell >= MIN_CELL || beats === 1) return { beats, cell: Math.min(MAX_CELL, cell) };
  }
  return { beats: 1, cell: MIN_CELL };
}

/** As mãos em texto, para leitor de tela: "R L R R L R L L", enfeite em minúscula antes da nota. */
export function stickingText(r: Rudiment): string {
  return cycleSlots(r)
    .flatMap((s) => (s.rest ? [] : [`${s.grace}${s.hand}`]))
    .join(' ');
}

/** Com que mão o rudimento começa, para a contagem: "Começa com a direita, acentuada". */
export function startText(r: Rudiment): string {
  const first = [...r.notas].sort((a, b) => a.pos - b.pos)[0];
  if (!first) return '';
  const p = strings.practice.playing;
  const hand = p.hand(first.mao);
  return first.enfeite
    ? p.startsWithGrace(p.hand(first.enfeite.mao), hand, first.acento)
    : p.startsWith(hand, first.acento);
}

export type ListFilter = 'Todos' | 'Já toquei' | RudimentFamily;

export const LIST_FILTERS: readonly ListFilter[] = ['Todos', 'Já toquei', ...FAMILIES];

/** Tira os acentos para a busca: "paradidle" acha o "Paradiddle", "flam" acha os flams. */
function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}

/** Busca pelo nome ou pelo número da PAS ("16" acha o Single Paradiddle). */
export function matchesQuery(r: Rudiment, query: string): boolean {
  const q = fold(query);
  if (!q) return true;
  if (/^\d+$/.test(q)) return String(r.n) === q;
  return fold(r.nome).includes(q);
}

/** A lista agrupada por família, com a busca e o filtro aplicados; família sem nenhum some. */
export function groupRudiments(
  rudiments: readonly Rudiment[],
  { query, filter, played }: { query: string; filter: ListFilter; played: (n: number) => boolean },
): { family: RudimentFamily; items: Rudiment[] }[] {
  return FAMILIES.filter((f) => filter === 'Todos' || filter === 'Já toquei' || filter === f)
    .map((family) => ({
      family,
      items: rudiments.filter(
        (r) =>
          r.familia === family && matchesQuery(r, query) && (filter !== 'Já toquei' || played(r.n)),
      ),
    }))
    .filter((g) => g.items.length > 0);
}

export const BPM_MIN = 40;
export const BPM_MAX = 160;
/** O degrau do andamento (ADR 0039): "Subir 4", e no resultado subir ou descer 4. */
export const BPM_STEP = 4;

export function clampBpm(bpm: number): number {
  return Math.max(BPM_MIN, Math.min(BPM_MAX, Math.round(bpm)));
}

/**
 * As três teclas do andamento (ADR 0039): Devagar a 85% do BPM limpo, No limpo, Subir 4. Sem
 * tentativa limpa ainda, um começo devagar (56, 60, 66).
 */
export function tempoKeys(
  cleanBpm: number | null,
): { bpm: number; label: 'slow' | 'clean' | 'up' | 'start' }[] {
  if (cleanBpm === null) {
    return [
      { bpm: 56, label: 'slow' },
      { bpm: 60, label: 'start' },
      { bpm: 66, label: 'up' },
    ];
  }
  return [
    { bpm: clampBpm(Math.round((cleanBpm * 0.85) / 2) * 2), label: 'slow' },
    { bpm: clampBpm(cleanBpm), label: 'clean' },
    { bpm: clampBpm(cleanBpm + BPM_STEP), label: 'up' },
  ];
}
