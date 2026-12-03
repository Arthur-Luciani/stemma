import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { listSections } from '../../api/endpoints';
import type { Section } from '../../api/types';
import { queryKeys } from '../../app/queryKeys';
import type { AudioEngine } from '../../audio/AudioEngine';
import { formatShortClock } from './views';

/**
 * Trechos da música (ADR 0022): nome, A e B, guardados no servidor. O loop não é salvo: é o
 * trecho ativo na tela de Trechos (no PC, na coluna Trechos do mixer).
 */

/** Trecho mais curto que isso (s) não vale (igual ao backend). */
export const MIN_SECTION_S = 0.5;
/** Tamanho do trecho novo, a partir do cursor. */
export const NEW_SECTION_S = 10;
/** Passo do −0,1 / +0,1. */
export const NUDGE_S = 0.1;
export const MAX_SECTION_NAME = 40;

export type Edge = 'a' | 'b';

export const EDGE_LABEL: Record<Edge, string> = { a: 'A', b: 'B' };

const NONE: Section[] = [];

export const roundTenth = (seconds: number): number => Math.round(seconds * 10) / 10;

/** Pela ordem do tempo (empate: o criado primeiro). É a numeração do "Ir para". */
export function sortSections(sections: readonly Section[]): Section[] {
  return [...sections].sort(
    (x, y) => x.start_s - y.start_s || x.created_at.localeCompare(y.created_at),
  );
}

/** Índice do trecho em que `position` está, ou -1. */
export function sectionAt(sections: readonly Section[], position: number): number {
  return sections.findIndex((s) => position >= s.start_s && position < s.end_s);
}

/**
 * Tecla T do PC (#116): o trecho seguinte ao ativo; sem ativo, o 1º que começa depois do cursor.
 * No fim, volta ao 1º. `-1` sem trechos. A lista vem ordenada (`sortSections`).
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
 * Tecla L do PC sem loop (#116): o trecho sob o cursor (sem pular) ou, fora de todos, o último
 * que tocou em loop. `null` quando não há o que ligar.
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
  | { ok: true; start_s: number; end_s: number; value: number }
  | { ok: false; reason: 'aBeforeB' | 'bAfterA' | 'end' };

/**
 * Leva a ponta `edge` para `seconds` (arredondado a 0,1 s, dentro da música). Recusa A depois
 * do B (ou B antes do A) com menos de `MIN_SECTION_S` entre eles.
 */
export function moveEdge(
  section: Pick<Section, 'start_s' | 'end_s'>,
  edge: Edge,
  seconds: number,
  duration: number,
): EdgeResult {
  const end = duration > 0 ? duration : Infinity;
  if (edge === 'b' && seconds > end + 1e-6) return { ok: false, reason: 'end' };
  let value = roundTenth(Math.min(Math.max(seconds, 0), end));
  // Arredondar para cima não pode passar do fim.
  if (value > end) value = Math.floor(end * 10) / 10;
  if (edge === 'a') {
    if (value > section.end_s - MIN_SECTION_S + 1e-6) return { ok: false, reason: 'aBeforeB' };
    return { ok: true, start_s: value, end_s: section.end_s, value };
  }
  if (value < section.start_s + MIN_SECTION_S - 1e-6) return { ok: false, reason: 'bAfterA' };
  return { ok: true, start_s: section.start_s, end_s: value, value };
}

/** A e B do trecho novo: `NEW_SECTION_S` a partir do cursor, sem passar do fim. */
export function newSectionRange(position: number, duration: number) {
  const end = duration > 0 ? Math.floor(duration * 10) / 10 : Infinity;
  const start = roundTenth(Math.min(Math.max(position, 0), Math.max(0, end - NEW_SECTION_S)));
  return { start_s: start, end_s: roundTenth(Math.min(start + NEW_SECTION_S, end)) };
}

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

/** Trechos da música pela ordem do tempo. Vazio até chegarem. */
export function useSections(sessionId: string): Section[] {
  return useSectionsQuery(sessionId).data ?? NONE;
}

/**
 * Trecho atual a partir do engine, por rAF fora do React: o estado só muda quando o índice
 * muda, então não re-renderiza a 60 fps.
 */
export function useCurrentSection(
  engine: AudioEngine | null,
  sections: readonly Section[],
): number {
  const [current, setCurrent] = useState(-1);
  const active = engine !== null && sections.length > 0;
  useEffect(() => {
    if (!engine || sections.length === 0) return;
    let frame = 0;
    let last: number | null = null;
    const tick = () => {
      const index = sectionAt(sections, engine.getPosition());
      if (index !== last) {
        last = index;
        setCurrent(index);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [engine, sections]);
  return active ? current : -1;
}
