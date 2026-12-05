import { makeSection } from '../../test/fixtures';
import {
  draftRange,
  draftStart,
  formatSectionRange,
  formatSectionTime,
  formatSeconds,
  loopTarget,
  moveEdge,
  nextSectionIndex,
  nextSectionNumber,
  sectionAt,
  sectionsAt,
  sortSections,
  tapAction,
} from './sections';

describe('trechos: regras puras', () => {
  const tema = { start_s: 41, end_s: 130 };

  it('moveEdge leva a ponta ao cursor, arredondada a 0,1 s, em qualquer lugar', () => {
    expect(moveEdge(tema, 'a', 50.04, 221)).toEqual({
      ok: true,
      start_s: 50,
      end_s: 130,
      value: 50,
      moved: false,
    });
    expect(moveEdge(tema, 'b', 129.96, 221)).toMatchObject({ ok: true, start_s: 41, end_s: 130 });
    expect(moveEdge(tema, 'b', 200, 221)).toMatchObject({ ok: true, end_s: 200, moved: false });
    expect(moveEdge(tema, 'a', 129.5, 221)).toMatchObject({ ok: true, start_s: 129.5 });
    expect(moveEdge(tema, 'a', -3, 221)).toMatchObject({ ok: true, start_s: 0 });
  });

  it('moveEdge: o começo depois do fim (ou o fim antes do começo) leva o trecho inteiro', () => {
    expect(moveEdge(tema, 'a', 150, 221)).toEqual({
      ok: true,
      start_s: 150,
      end_s: 221,
      value: 150,
      moved: true,
    });
    expect(moveEdge(tema, 'a', 129.6, 300)).toMatchObject({ start_s: 129.6, end_s: 218.6 });
    expect(moveEdge(tema, 'b', 30, 221)).toMatchObject({ ok: true, start_s: 0, end_s: 30 });
    expect(moveEdge({ start_s: 100, end_s: 110 }, 'b', 60, 221)).toMatchObject({
      start_s: 50,
      end_s: 60,
      moved: true,
    });
  });

  it('moveEdge: 0:00–0:30 → começo em 0:15 → fim em 2:30', () => {
    const first = moveEdge({ start_s: 0, end_s: 30 }, 'a', 15, 268);
    expect(first).toMatchObject({ ok: true, start_s: 15, end_s: 30 });
    if (!first.ok) return;
    expect(moveEdge(first, 'b', 150, 268)).toMatchObject({ ok: true, start_s: 15, end_s: 150 });
  });

  it('moveEdge não passa do fim e recusa um trecho com menos de 0,5 s', () => {
    expect(moveEdge(tema, 'b', 221.2, 221)).toMatchObject({ ok: true, end_s: 221 });
    expect(moveEdge(tema, 'b', 221.06, 221.06)).toMatchObject({ ok: true, end_s: 221 });
    expect(moveEdge(tema, 'a', 220.8, 221)).toEqual({ ok: false, reason: 'short' });
  });

  it('draftStart grava o começo no cursor, se ainda couber um trecho', () => {
    expect(draftStart(30.04, 268)).toBe(30);
    expect(draftStart(-1, 268)).toBe(0);
    expect(draftStart(267.6, 268)).toBeNull();
  });

  it('draftRange: arredonda, mínimo de 0,5 s, não passa do fim, fim antes do começo', () => {
    expect(draftRange(30, 55.04, 268)).toEqual({ ok: true, start_s: 30, end_s: 55 });
    expect(draftRange(30, 30.4, 268)).toEqual({ ok: false, reason: 'short' });
    expect(draftRange(30, 30.46, 268)).toEqual({ ok: true, start_s: 30, end_s: 30.5 });
    expect(draftRange(260, 999, 268.07)).toEqual({ ok: true, start_s: 260, end_s: 268 });
    expect(draftRange(30, 12, 268)).toEqual({ ok: false, reason: 'before' });
  });

  it('o nome novo é o menor "Trecho N" livre', () => {
    const name = (n: number) => `Trecho ${String(n)}`;
    expect(nextSectionNumber(['Trecho 1', 'Trecho 3', 'Refrão'], name)).toBe(2);
    expect(nextSectionNumber([], name)).toBe(1);
  });

  it('formatSeconds: duração em segundos com vírgula', () => {
    expect(formatSeconds(27)).toBe('27 s');
    expect(formatSeconds(1.54)).toBe('1,5 s');
  });

  it('ordena pelo tempo (empate: o criado primeiro) e acha o trecho da posição', () => {
    const late = makeSection({ name: 'B', start_s: 5, created_at: '2026-11-30T12:00:02Z' });
    const early = makeSection({ name: 'A', start_s: 5, created_at: '2026-11-30T12:00:01Z' });
    const intro = makeSection({ name: 'Intro', start_s: 0, end_s: 5 });
    const sorted = sortSections([late, intro, early]);
    expect(sorted.map((s) => s.name)).toEqual(['Intro', 'A', 'B']);
    expect(sectionAt(sorted, 4.9)).toBe(0);
    expect(sectionAt(sorted, 99)).toBe(-1);
  });

  it('formata as pontas com décimos e vírgula, e o intervalo', () => {
    expect(formatSectionTime(241.2)).toBe('4:01,2');
    expect(formatSectionTime(0)).toBe('0:00,0');
    expect(formatSectionTime(59.96)).toBe('1:00,0');
    expect(formatSectionRange(tema)).toBe('0:41–2:10');
  });
});

describe('o ciclo de três toques (#160)', () => {
  const verso = makeSection({ id: 'verso', start_s: 0, end_s: 60 });
  const ponte = makeSection({ id: 'ponte', start_s: 30, end_s: 90 });
  const refrao = makeSection({ id: 'refrao', start_s: 90, end_s: 120 });
  const list = sortSections([refrao, ponte, verso]);

  it('fora: vai para o começo; dentro: liga o loop; em loop: desliga', () => {
    expect(tapAction(refrao, null, 10)).toBe('go');
    expect(tapAction(refrao, null, 90)).toBe('loop');
    expect(tapAction(refrao, 'refrao', 100)).toBe('off');
    // O B fica fora do trecho.
    expect(tapAction(refrao, null, 120)).toBe('go');
  });

  it('com loop em outro trecho: fora vai para o começo; sobreposto e dentro, leva o loop', () => {
    expect(tapAction(refrao, 'verso', 10)).toBe('go');
    expect(tapAction(ponte, 'verso', 40)).toBe('loop');
  });

  it('todos os trechos sob o cursor; o do cursor é o que começa mais tarde', () => {
    expect(sectionsAt(list, 40)).toEqual([0, 1]);
    expect(sectionsAt(list, 90)).toEqual([2]);
    expect(sectionsAt(list, 200)).toEqual([]);
    expect(sectionAt(list, 40)).toBe(1);
    expect(sectionAt(list, 10)).toBe(0);
    expect(loopTarget(list, 40, null)).toEqual({ section: ponte, seek: false });
  });
});

describe('teclas T e L do PC (#116)', () => {
  const list = sortSections([
    makeSection({ id: 'intro', start_s: 0, end_s: 41 }),
    makeSection({ id: 'tema', start_s: 41, end_s: 130 }),
    makeSection({ id: 'solo', start_s: 241, end_s: 333 }),
  ]);

  it('T: o seguinte ao ativo, voltando ao 1º; sem ativo, o 1º depois do cursor', () => {
    expect(nextSectionIndex(list, 'intro', 10)).toBe(1);
    expect(nextSectionIndex(list, 'solo', 300)).toBe(0);
    expect(nextSectionIndex(list, null, 50)).toBe(2);
    expect(nextSectionIndex(list, null, 400)).toBe(0);
    expect(nextSectionIndex([], null, 0)).toBe(-1);
  });

  it('L: o trecho sob o cursor sem pular; fora de todos, o último usado', () => {
    expect(loopTarget(list, 60, 'solo')).toEqual({ section: list[1], seek: false });
    expect(loopTarget(list, 200, 'solo')).toEqual({ section: list[2], seek: true });
    expect(loopTarget(list, 200, null)).toBeNull();
  });
});
