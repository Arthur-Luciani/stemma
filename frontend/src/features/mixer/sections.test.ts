import { makeSection } from '../../test/fixtures';
import {
  formatSectionRange,
  formatSectionTime,
  loopTarget,
  moveEdge,
  nextSectionIndex,
  newSectionRange,
  sectionAt,
  sortSections,
} from './sections';

describe('trechos: regras puras', () => {
  const tema = { start_s: 41, end_s: 130 };

  it('moveEdge arredonda a 0,1 s e mantém A antes do B (mínimo de 0,5 s)', () => {
    expect(moveEdge(tema, 'a', 50.04, 221)).toEqual({
      ok: true,
      start_s: 50,
      end_s: 130,
      value: 50,
    });
    expect(moveEdge(tema, 'b', 129.96, 221)).toEqual({
      ok: true,
      start_s: 41,
      end_s: 130,
      value: 130,
    });
    expect(moveEdge(tema, 'a', 129.5, 221)).toMatchObject({ ok: true, start_s: 129.5 });
    expect(moveEdge(tema, 'a', 129.6, 221)).toEqual({ ok: false, reason: 'aBeforeB' });
    expect(moveEdge(tema, 'b', 41.4, 221)).toEqual({ ok: false, reason: 'bAfterA' });
    expect(moveEdge(tema, 'a', -3, 221)).toMatchObject({ ok: true, start_s: 0 });
  });

  it('moveEdge não deixa o B passar do fim (nem arredondando)', () => {
    expect(moveEdge(tema, 'b', 221.2, 221)).toEqual({ ok: false, reason: 'end' });
    expect(moveEdge(tema, 'b', 221.06, 221.06)).toMatchObject({ ok: true, end_s: 221 });
  });

  it('newSectionRange: 10 s a partir do cursor, sem passar do fim', () => {
    expect(newSectionRange(200.04, 221)).toEqual({ start_s: 200, end_s: 210 });
    expect(newSectionRange(218, 221)).toEqual({ start_s: 211, end_s: 221 });
    expect(newSectionRange(3, 6)).toEqual({ start_s: 0, end_s: 6 });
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
