import { makeRudiments } from '../../test/fixtures';
import {
  buildTrack,
  cycleSlots,
  groupRudiments,
  matchesQuery,
  rowLayout,
  stickingText,
  tempoKeys,
} from './rudiment';

const rud = (nome: string) => {
  const r = makeRudiments().find((x) => x.nome === nome);
  if (!r) throw new Error(nome);
  return r;
};

describe('cycleSlots', () => {
  it('a pausa é a casa da grade sem nota (Five Stroke Roll: o acento e três casas de espera)', () => {
    const slots = cycleSlots(rud('Five Stroke Roll'));
    expect(slots).toHaveLength(16);
    expect(
      slots.slice(0, 8).map((s) => (s.rest ? '-' : `${s.hand}${s.accent ? '>' : ''}`)),
    ).toEqual(['R', 'R', 'L', 'L', 'R>', '-', '-', '-']);
    expect(slots[8]?.beat).toBe(1);
  });

  it('o enfeite vem em minúscula, como no caderno (flam "l", drag "rr")', () => {
    expect(stickingText(rud('Flam'))).toBe('lR rL');
    expect(stickingText(rud('Single Drag Tap'))).toBe('llR L rrL R');
    const buzz = cycleSlots(rud('Multiple Bounce Roll'))[0];
    expect(buzz && !buzz.rest && buzz.buzz).toBe(true);
  });
});

describe('buildTrack', () => {
  it('repete o ciclo até o fim dos compassos e corta ali, sem voltar ao começo', () => {
    const r = rud('Single Paradiddle');
    const track = buildTrack(r, 4);
    expect(track).toHaveLength(4 * 4 * 4);
    expect(track.at(-1)?.beat).toBe(15);
    // Seventeen Stroke Roll: 6 tempos por ciclo; em 1 compasso (4 tempos) o ciclo é cortado.
    const long = buildTrack(rud('Seventeen Stroke Roll'), 1);
    expect(long).toHaveLength(32);
  });
});

describe('rowLayout', () => {
  it('4, 2 ou 1 tempo por linha, com a nota entre 30 e 48 px', () => {
    expect(rowLayout(4)).toEqual({ beats: 2, cell: 34 });
    expect(rowLayout(1)).toEqual({ beats: 4, cell: 48 });
    expect(rowLayout(8)).toEqual({ beats: 1, cell: 35 });
    expect(rowLayout(9)).toEqual({ beats: 1, cell: 30 });
    expect(rowLayout(6, 270).beats).toBe(1);
  });
});

describe('busca e filtros', () => {
  const all = makeRudiments();
  const none = () => false;

  it('busca pelo nome sem acento e sem caixa, ou pelo número da PAS', () => {
    expect(matchesQuery(rud('Single Paradiddle'), 'PARADIDDLE')).toBe(true);
    expect(matchesQuery(rud('Single Paradiddle'), '16')).toBe(true);
    expect(matchesQuery(rud('Single Paradiddle'), '1')).toBe(false);
    expect(matchesQuery(rud('Flam Tap'), '  flãm ')).toBe(true);
  });

  it('agrupa por família, na ordem da folha, e some com a família vazia', () => {
    const groups = groupRudiments(all, { query: '', filter: 'Todos', played: none });
    expect(groups.map((g) => [g.family, g.items.length])).toEqual([
      ['Rulos', 15],
      ['Diddles', 4],
      ['Flams', 11],
      ['Drags', 10],
    ]);
    expect(
      groupRudiments(all, { query: 'paradiddle', filter: 'Todos', played: none }).map(
        (g) => g.family,
      ),
    ).toEqual(['Diddles', 'Flams', 'Drags']);
    expect(groupRudiments(all, { query: '', filter: 'Flams', played: none })).toHaveLength(1);
    expect(groupRudiments(all, { query: '', filter: 'Já toquei', played: none })).toEqual([]);
    expect(
      groupRudiments(all, { query: '', filter: 'Já toquei', played: (n) => n === 20 }),
    ).toEqual([{ family: 'Flams', items: [rud('Flam')] }]);
  });
});

describe('tempoKeys', () => {
  it('Devagar a 85% do limpo, No limpo e Subir 4; sem limpa, um começo devagar', () => {
    expect(tempoKeys(80).map((k) => [k.label, k.bpm])).toEqual([
      ['slow', 68],
      ['clean', 80],
      ['up', 84],
    ]);
    expect(tempoKeys(null).map((k) => k.bpm)).toEqual([56, 60, 66]);
  });
});
