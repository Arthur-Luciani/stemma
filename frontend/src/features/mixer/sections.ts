import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { listSections } from '../../api/endpoints';
import type { Section } from '../../api/types';
import { queryKeys } from '../../app/queryKeys';
import type { AudioEngine } from '../../audio/AudioEngine';
import { formatShortClock } from './views';

/**
 * Trechos da música (ADR 0022): nome, A e B, guardados no servidor. O loop não é salvo: é o
 * trecho ativo do editor da tela da música (ADR 0027).
 */

/** Trecho mais curto que isso (s) não vale (igual ao backend). */
export const MIN_SECTION_S = 0.5;
/** Passo do −0,1 / +0,1. */
export const NUDGE_S = 0.1;
export const MAX_SECTION_NAME = 40;

export type Edge = 'a' | 'b';

export const roundTenth = (seconds: number): number => Math.round(seconds * 10) / 10;

/** Pela ordem do tempo (empate: o criado primeiro). É a numeração do "Ir para". */
export function sortSections(sections: readonly Section[]): Section[] {
  return [...sections].sort(
    (x, y) => x.start_s - y.start_s || x.created_at.localeCompare(y.created_at),
  );
}

const contains = (section: Section, position: number): boolean =>
  position >= section.start_s && position < section.end_s;

/** Índices de todos os trechos em que `position` está (podem se sobrepor), em ordem. */
export function sectionsAt(sections: readonly Section[], position: number): number[] {
  const found: number[] = [];
  sections.forEach((s, i) => {
    if (contains(s, position)) found.push(i);
  });
  return found;
}

/**
 * O trecho do cursor, ou -1. Com trechos sobrepostos, o que começa mais tarde (o mais interno,
 * o que acabou de receber o pulo). A lista vem ordenada (`sortSections`).
 */
export function sectionAt(sections: readonly Section[], position: number): number {
  for (let i = sections.length - 1; i >= 0; i -= 1) {
    const section = sections[i];
    if (section && contains(section, position)) return i;
  }
  return -1;
}

/** O que o toque num trecho faz (#160): o mesmo ciclo em todas as telas. */
export type TapAction = 'off' | 'loop' | 'go';

/**
 * O ciclo de três toques (#160, ADR 0028), pelo estado de agora: no trecho em loop, desliga; com
 * o cursor dentro dele, liga o loop (sem pular); senão, vai para o começo (e o loop de outro
 * trecho desliga).
 */
export function tapAction(
  section: Pick<Section, 'id' | 'start_s' | 'end_s'>,
  activeId: string | null,
  position: number,
): TapAction {
  if (section.id === activeId) return 'off';
  if (position >= section.start_s && position < section.end_s) return 'loop';
  return 'go';
}

/**
 * Tecla T do PC (#116, #160): o trecho seguinte ao ativo; sem ativo, o 1º que começa depois do
 * cursor. No fim, volta ao 1º. `-1` sem trechos. A lista vem ordenada (`sortSections`).
 */
export function nextSectionIndex(
  sections: readonly Section[],
  activeId: string | null,
  position: number,
): number {
  if (sections.length === 0) return -1;
  const current = activeId === null ? -1 : sections.findIndex((s) => s.id === activeId);
  if (current >= 0) return (current + 1) % sections.length;
  const after = sections.findIndex((s) => s.start_s > position);
  return after >= 0 ? after : 0;
}

/**
 * Tecla L do PC sem loop (#116, #160): o trecho sob o cursor (o mais interno, sem pular) ou, fora
 * de todos, o último que tocou em loop. `null` quando não há o que ligar.
 */
export function loopTarget(
  sections: readonly Section[],
  position: number,
  lastId: string | null,
): { section: Section; seek: boolean } | null {
  const here = sections[sectionAt(sections, position)];
  if (here) return { section: here, seek: false };
  const last = sections.find((s) => s.id === lastId);
  return last ? { section: last, seek: true } : null;
}

export type EdgeResult =
  | { ok: true; start_s: number; end_s: number; value: number; moved: boolean }
  | { ok: false; reason: 'short' };

/** O fim da música em décimos (sem passar dela); sem duração, sem limite. */
const songEnd = (duration: number): number =>
  duration > 0 ? Math.floor(duration * 10 + 1e-6) / 10 : Infinity;

/** O cursor arredondado a 0,1 s, dentro da música. */
const atCursor = (seconds: number, duration: number): number =>
  Math.min(roundTenth(Math.max(seconds, 0)), songEnd(duration));

/**
 * Começo aqui / Fim aqui de um trecho que já existe (ADR 0027): a ponta vai para o cursor
 * (arredondado a 0,1 s), em qualquer lugar da música. Se o começo passar do fim (ou o fim ficar
 * antes do começo), o trecho inteiro vai junto, com a mesma duração (`moved`); depois grava-se a
 * outra ponta. Recusa só um trecho com menos de `MIN_SECTION_S` (no fim ou no começo da música).
 */
export function moveEdge(
  section: Pick<Section, 'start_s' | 'end_s'>,
  edge: Edge,
  seconds: number,
  duration: number,
): EdgeResult {
  const end = songEnd(duration);
  const value = atCursor(seconds, duration);
  const length = roundTenth(section.end_s - section.start_s);
  let start = section.start_s;
  let stop = section.end_s;
  let moved = false;
  if (edge === 'a') {
    start = value;
    if (value > section.end_s - MIN_SECTION_S + 1e-6) {
      stop = roundTenth(Math.min(end, value + length));
      moved = true;
    }
  } else {
    stop = value;
    if (value < section.start_s + MIN_SECTION_S - 1e-6) {
      start = roundTenth(Math.max(0, value - length));
      moved = true;
    }
  }
  if (stop - start < MIN_SECTION_S - 1e-6) return { ok: false, reason: 'short' };
  return { ok: true, start_s: start, end_s: stop, value, moved };
}

/** O começo do rascunho no cursor; `null` perto demais do fim para caber um trecho. */
export function draftStart(position: number, duration: number): number | null {
  const start = atCursor(position, duration);
  return start > songEnd(duration) - MIN_SECTION_S + 1e-6 ? null : start;
}

export type DraftResult =
  { ok: true; start_s: number; end_s: number } | { ok: false; reason: 'before' | 'short' };

/**
 * Fim aqui de um trecho novo (ADR 0027): o fim é o cursor arredondado a 0,1 s, sem passar do fim
 * da música. Fim antes do começo ou a menos de `MIN_SECTION_S` só avisa: nada muda sozinho.
 */
export function draftRange(start: number, cursor: number, duration: number): DraftResult {
  const end = atCursor(cursor, duration);
  if (end < start) return { ok: false, reason: 'before' };
  if (end - start < MIN_SECTION_S - 1e-6) return { ok: false, reason: 'short' };
  return { ok: true, start_s: start, end_s: end };
}

/** O menor N sem um "Trecho N" na lista (excluir o 1 não repete o 2). */
export function nextSectionNumber(names: readonly string[], format: (n: number) => string): number {
  const taken = new Set(names);
  let n = 1;
  while (taken.has(format(n))) n += 1;
  return n;
}

/** Duração com décimos e vírgula: `27.04` → `27 s`, `1.5` → `1,5 s`. */
export const formatSeconds = (seconds: number): string =>
  `${String(roundTenth(Math.max(0, seconds))).replace('.', ',')} s`;

/** Tempo das pontas, com décimos e vírgula: `241.2` → `4:01,2`. */
export function formatSectionTime(seconds: number): string {
  const tenths = Math.max(0, Math.round((Number.isFinite(seconds) ? seconds : 0) * 10));
  const m = Math.floor(tenths / 600);
  const s = Math.floor((tenths % 600) / 10);
  return `${String(m)}:${String(s).padStart(2, '0')},${String(tenths % 10)}`;
}

/** `0:41–2:10`. */
export const formatSectionRange = (section: Pick<Section, 'start_s' | 'end_s'>): string =>
  `${formatShortClock(section.start_s)}–${formatShortClock(section.end_s)}`;

export function useSectionsQuery(
  sessionId: string,
  { refetchOnMount = true }: { refetchOnMount?: boolean | 'always' } = {},
) {
  return useQuery({
    queryKey: queryKeys.sections(sessionId),
    queryFn: async ({ signal }) => sortSections(await listSections(sessionId, signal)),
    refetchOnMount,
  });
}

const NONE: readonly number[] = [];

/**
 * Os trechos sob o cursor (índices; vários quando se sobrepõem), a partir do engine, por rAF fora
 * do React: o estado só muda quando o conjunto muda, então não re-renderiza a 60 fps.
 */
export function useSectionsHere(
  engine: AudioEngine | null,
  sections: readonly Section[],
): readonly number[] {
  const [here, setHere] = useState<readonly number[]>(NONE);
  const active = engine !== null && sections.length > 0;
  useEffect(() => {
    if (!engine || sections.length === 0) return;
    let frame = 0;
    let last: string | null = null;
    const tick = () => {
      const found = sectionsAt(sections, engine.getPosition());
      const key = found.join(',');
      if (key !== last) {
        last = key;
        setHere(found.length > 0 ? found : NONE);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [engine, sections]);
  return active ? here : NONE;
}
