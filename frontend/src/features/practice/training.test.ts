import { makeHistory, makeRudiments, makeSummary } from '../../test/fixtures';
import {
  accentPct,
  byDay,
  decimalMinutes,
  stepPath,
  trainingOf,
  trendDynamicsAnswer,
  trendHandsAnswer,
  trendNotesAnswer,
  trendTempoAnswer,
} from './training';

const paradiddle = makeRudiments().find((r) => r.n === 16);
if (!paradiddle) throw new Error('paradiddle');

describe('histórico e Seu treino (#297)', () => {
  it('os degraus do BPM limpo só sobem, a partir da primeira limpa', () => {
    const chrono = [...makeHistory().items].reverse();
    const d = stepPath(
      chrono,
      (i) => i,
      (bpm) => bpm,
    );
    // 62, 64, 66, 70, 72, 74, 76, 78: oito degraus, e a linha segue até a última tentativa.
    expect(d).toBe(
      'M0.0 62.0H2.0V64.0H3.0V66.0H5.0V70.0H7.0V72.0H8.0V74.0H10.0V76.0H11.0V78.0H11.0',
    );
  });

  it('agrupa as tentativas pelo dia, a mais nova em cima', () => {
    const days = byDay(makeHistory().items);
    expect(days.map((d) => d.label)).toEqual([
      '15/12',
      '13/12',
      '09/12',
      '05/12',
      '01/12',
      '26/11',
      '22/11',
      '18/11',
      '14/11',
      '10/11',
    ]);
    expect(days[1]?.items.map((i) => i.bpm)).toEqual([76, 78]);
  });

  it('as respostas das abas vêm dos códigos do PC', () => {
    const h = makeHistory().history;
    if (!h) throw new Error('history');
    expect(trendTempoAnswer(h.trends)).toEqual({ ok: true, text: 'mais firme, 3 ms' });
    expect(trendHandsAnswer(h.trends)).toEqual({ ok: true, text: 'iguais' });
    expect(trendDynamicsAnswer(h.trends)).toEqual({ ok: true, text: 'saindo' });
    expect(trendNotesAnswer(paradiddle, h.trends)).toEqual({ ok: false, text: 'a 4ª, o R' });
    const apart = { ...h.trends, maos: { codigo: 'apart' as const, ms: 8.4 } };
    expect(trendHandsAnswer(apart)).toEqual({ ok: false, text: 'esquerda 8 ms fora' });
    const missing = { ...h.trends, dinamica: { codigo: 'missing' as const, faltou: 2, de: 3 } };
    expect(trendDynamicsAnswer(missing)).toEqual({ ok: false, text: 'faltou em 2 das últimas 3' });
  });

  it('acentos certos por tentativa e minutos com vírgula', () => {
    const it = makeHistory().items[0];
    if (!it) throw new Error('item');
    expect(accentPct(it)).toBe(100);
    expect(accentPct({ ...it, accents_strong: null })).toBeNull();
    expect(decimalMinutes(163529.6)).toBe('2,7');
  });

  it('o resumo vira os números do painel, no dia que o PC devolve', () => {
    const t = trainingOf(
      makeSummary({
        dias: [{ dia: '2026-12-16', tentativas: 3 }],
        tocado_ms_mapa: 47.4 * 60000,
        ganho: { bpm: 8, rudimentos: 1, desde: '2026-11-17' },
      }),
    );
    expect(t.today.getDate()).toBe(17);
    expect(t.perDay.get('2026-12-16')).toBe(3);
    expect(t.minutes).toBe(47);
    expect(t.gain).toEqual({ sum: 8, rudiments: 1, since: '17/11' });
  });
});
