import type { Rudiment } from '../../api/types';
import { makeAttempt, makeRudiments } from '../../test/fixtures';
import {
  barPage,
  criteria,
  cyclePage,
  cyclePages,
  driftAnswer,
  dynamicsAnswer,
  handsEscapeAnswer,
  handsSideAnswer,
  nextBpm,
  notesAnswer,
  ordinal,
  pageLabel,
  practiceBpm,
  quarterLabel,
  reason,
  sheetLayout,
  signed,
  timingAnswer,
  verdict,
} from './result';

const rudiments = makeRudiments();
const rud = (n: number): Rudiment => {
  const r = rudiments.find((x) => x.n === n);
  if (!r) throw new Error(`sem o rudimento ${String(n)}`);
  return r;
};
const PARADIDDLE = rud(16);

describe('frases do resultado a partir dos fatos (#296)', () => {
  it('limpa: veredito, BPM limpo novo, critério cumprido e nenhum motivo', () => {
    const a = makeAttempt('clean');
    expect(verdict(a)).toEqual({ pct: 100, clean: true, stoppedAt: null, newClean: true });
    expect(criteria(a.result)).toEqual([
      { ok: true, label: 'tempo', value: 'precisa 90%' },
      { ok: true, label: 'acentos', value: '16 de 16' },
    ]);
    expect(reason(PARADIDDLE, a.result)).toBe('');
    expect(timingAnswer(a.result)).toEqual({ ok: true, text: 'sim' });
    expect(handsEscapeAnswer(PARADIDDLE, a.result)).toEqual({ ok: true, text: 'nenhuma' });
    expect(dynamicsAnswer(a.result)).toEqual({ ok: true, text: 'todos' });
    expect(notesAnswer(a.result)).toEqual({ ok: true, text: 'em nenhum' });
    expect(nextBpm(a)).toBe(86);
  });

  it('nota que escapa e acentos fracos: o motivo diz a nota pelo ordinal e os acentos', () => {
    const a = makeAttempt('escapes');
    expect(a.clean).toBe(false);
    expect(reason(PARADIDDLE, a.result)).toBe(
      'Faltou 4% no tempo, porque a 4ª nota, o R, chega 33 ms atrasada. E 4 de 16 acentos saíram fracos.',
    );
    expect(handsEscapeAnswer(PARADIDDLE, a.result)).toEqual({ ok: false, text: 'a 4ª, o R' });
    expect(dynamicsAnswer(a.result)).toEqual({ ok: false, text: '4 de 16 fracos' });
    expect(criteria(a.result)[1]).toEqual({
      ok: false,
      label: 'acentos',
      value: '12 de 16 · 1 a mais',
    });
    expect(notesAnswer(a.result)).toEqual({ ok: false, text: '4 compassos' });
    // Não limpa: o próximo andamento desce 4.
    expect(nextBpm(a)).toBe(82);
  });

  it('acelerou e parou: o motivo, o fim contra o começo e onde parou', () => {
    const a = makeAttempt('rushed');
    expect(verdict(a).stoppedAt).toBe(3);
    expect(reason(PARADIDDLE, a.result)).toBe(
      'Faltou 14% no tempo, porque você acelerou 48 ms do começo ao fim.',
    );
    expect(timingAnswer(a.result)).toEqual({ ok: false, text: 'acelerou no fim' });
    expect(driftAnswer(a.result)).toEqual({ ok: false, text: 'acelerou 48 ms' });
    expect(notesAnswer(a.result)).toEqual({ ok: false, text: 'compassos 3 e 4' });
    expect([0, 1, 2, 3].map((k) => quarterLabel(a.bars_played, k))).toEqual([
      'c. 1',
      'c. 1',
      'c. 2',
      'c. 3',
    ]);
  });

  it('microfone: o acento é estimado (≈)', () => {
    const a = makeAttempt('microphone');
    expect(criteria(a.result)[1]?.value).toBe('≈ 16 de 16');
  });

  it('sem força medida: acentos e dinâmica ficam "não medido"', () => {
    const a = makeAttempt('noForce');
    expect(criteria(a.result)[1]).toEqual({
      ok: true,
      label: 'acentos',
      value: 'não medido',
      notMeasured: true,
    });
    expect(dynamicsAnswer(a.result)).toEqual({ ok: true, text: 'não medido', notMeasured: true });
  });

  it('dentro da folga da limpa (#359): 15 de 16 passa, e a Dinâmica continua dizendo o fraco', () => {
    const a = makeAttempt('clean');
    const r = {
      ...a.result,
      totals: { ...a.result.totals, accents_strong: 15, strong_misplaced: 4, force_ok: true },
      facts: {
        ...a.result.facts,
        dynamics: { ...a.result.facts.dynamics, code: 'weak' as const, weak: 1 },
      },
    };
    expect(criteria(r)[1]).toEqual({ ok: true, label: 'acentos', value: '15 de 16 · 4 a mais' });
    expect(dynamicsAnswer(r)).toEqual({ ok: false, text: '1 de 16 fraco' });

    const failed = { ...r, totals: { ...r.totals, accents_strong: 14, force_ok: false } };
    expect(criteria(failed)[1]?.ok).toBe(false);
  });

  it('rudimento sem acento com uma forte dentro da folga: "fortes 1 a mais", ok', () => {
    const a = makeAttempt('flam');
    const totals = { ...a.result.totals, strong_misplaced: 1, force_ok: true };
    expect(criteria({ ...a.result, totals })[1]).toEqual({
      ok: true,
      label: 'fortes',
      value: '1 a mais',
    });
  });

  it('rudimento sem acento tocado forte: "fortes 2 a mais"', () => {
    const a = makeAttempt('flam');
    expect(criteria(a.result)[1]).toEqual({ ok: false, label: 'fortes', value: '2 a mais' });
    expect(reason(rud(20), a.result)).toBe('2 notas fortes fora do lugar.');
    expect(dynamicsAnswer(a.result)).toEqual({ ok: false, text: '2 fortes a mais' });
  });

  it('o ordinal conta os enfeites, como no protótipo', () => {
    expect(ordinal(PARADIDDLE, 3)).toBe('4ª');
    // Flam Tap: lR R rL L, o primeiro L é a 5ª.
    expect(ordinal(rud(22), 2)).toBe('5ª');
    // Drag: llR rrL, a principal da esquerda é a 6ª.
    expect(ordinal(rud(31), 1)).toBe('6ª');
  });

  it('direita e esquerda e o sinal dos ms', () => {
    const r = makeAttempt('clean').result;
    expect(handsSideAnswer(r)).toEqual({ ok: true, text: 'iguais' });
    expect(
      handsSideAnswer({
        ...r,
        facts: {
          ...r.facts,
          hands: { ...r.facts.hands, sides: 'left_early', left_minus_right_ms: -7.4 },
        },
      }),
    ).toEqual({ ok: false, text: 'esquerda 7 ms antes' });
    expect([signed(12.4), signed(-8.6), signed(0)]).toEqual(['+12', '−9', '0']);
  });

  it('vindo do histórico: praticar no limpo + 4, ou no andamento da tentativa', () => {
    const a = makeAttempt('escapes');
    expect(practiceBpm(a, 82)).toBe(86);
    expect(practiceBpm(a, null)).toBe(86);
  });
});

describe('a folha das análises (#296)', () => {
  it('cabe em 2 linhas: semicolcheia um compasso por página, fusa dois tempos', () => {
    expect(sheetLayout(4, 330)).toEqual({ rowBeats: 2, pageBeats: 4, cell: 34 });
    expect(sheetLayout(1, 330)).toMatchObject({ rowBeats: 4, pageBeats: 4 });
    expect(sheetLayout(8, 330)).toMatchObject({ rowBeats: 1, pageBeats: 2 });
    expect(sheetLayout(9, 300).cell).toBeGreaterThanOrEqual(24);
  });

  it('Mãos e Dinâmica: o ciclo repetido, com página quando é maior que ela', () => {
    expect(cyclePages(PARADIDDLE, 4)).toBe(1);
    const page = cyclePage(PARADIDDLE, 4, 0);
    expect(page).toHaveLength(16);
    expect(page.map((it) => (it.rest ? '-' : it.hand)).join('')).toBe('RLRRLRLLRLRRLRLL');
    const seventeen = rud(15);
    expect(cyclePages(seventeen, 2)).toBe(3);
    expect(pageLabel(2, 1)).toBe('t. 3–4');
    expect(pageLabel(4, 1)).toBe('c. 2');
  });

  it('Notas: as casas de um compasso com a nota tocada, e nada depois de parar', () => {
    const a = makeAttempt('rushed');
    const bar3 = barPage(PARADIDDLE, a.result, 3, 4, 0);
    expect(bar3).toHaveLength(16);
    expect(bar3.every((it) => !it.rest && it.note?.bar === 3)).toBe(true);
    // Parou no fim do compasso 3: do 4º só a nota que caiu no instante em que parou.
    expect(barPage(PARADIDDLE, a.result, 4, 4, 0)).toHaveLength(1);
  });
});
