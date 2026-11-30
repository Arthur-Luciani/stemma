import { useEffect, useState } from 'react';

import type { AudioEngine } from '../../audio/AudioEngine';

/** Um trecho com nome (A e B em segundos). Os dados chegam com a #73. */
export interface JumpSection {
  id: string;
  name: string;
  a: number;
  b: number;
}

/** Índice do trecho em que `position` está, ou -1. */
export function sectionAt(sections: readonly JumpSection[], position: number): number {
  return sections.findIndex((s) => position >= s.a && position < s.b);
}

/**
 * Trecho atual a partir do engine, por rAF fora do React: o estado só muda quando o índice
 * muda (o React descarta o mesmo valor), então não re-renderiza a 60 fps.
 */
export function useCurrentSection(
  engine: AudioEngine | null,
  sections: readonly JumpSection[],
): number {
  const [current, setCurrent] = useState(-1);
  const active = engine !== null && sections.length > 0;
  useEffect(() => {
    if (!engine || sections.length === 0) return;
    let frame = 0;
    const tick = () => {
      setCurrent(sectionAt(sections, engine.getPosition()));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [engine, sections]);
  return active ? current : -1;
}
