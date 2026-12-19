import { cliquesDaAgenda, medirLatencia } from './calibracao';

const cliques = Array.from({ length: 12 }, (_, i) => 1000 + i * 750);

describe('calibração (#294)', () => {
  it('mede o atraso típico e quanto varia', () => {
    const atrasos = [30, 28, 34, 31, 29, 27, 33, 30, 32, 26, 35, 30];
    const batidas = cliques.map((c, i) => c + (atrasos[i] ?? 0));
    const l = medirLatencia(batidas, cliques);
    expect(l).toMatchObject({ ms: 30, batidas: 12, cliques: 12 });
    expect(l?.variacao).toBeGreaterThan(2);
    expect(l?.variacao).toBeLessThan(4);
  });

  it('batida extra e clique sem batida não estragam a medida', () => {
    const batidas = cliques
      .filter((_, i) => i !== 3)
      .map((c) => c + 40)
      .concat([(cliques[5] ?? 0) + 300]);
    expect(medirLatencia(batidas, cliques)).toMatchObject({ ms: 40, batidas: 11, variacao: 0 });
  });

  it('com poucas batidas junto com o clique não mede', () => {
    const batidas = cliques.slice(0, 5).map((c) => c + 20);
    expect(medirLatencia(batidas, cliques)).toBeNull();
    expect(medirLatencia([], cliques)).toBeNull();
  });

  it('só os cliques da agenda contam', () => {
    expect(
      cliquesDaAgenda({
        sons: [
          { t: 200, tipo: 'clique' },
          { t: 100, tipo: 'cliqueForte' },
          { t: 150, tipo: 'toque' },
        ],
      }),
    ).toEqual([100, 200]);
  });
});
