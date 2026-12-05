import { matchesSearch, moveItem, totalDuration } from './reorder';

describe('repertório: ordem e busca', () => {
  it('move para cima, para baixo e prende nas pontas', () => {
    expect(moveItem(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
    expect(moveItem(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c']);
    expect(moveItem(['a', 'b', 'c'], 0, 9)).toEqual(['b', 'c', 'a']);
    expect(moveItem(['a', 'b', 'c'], 1, -3)).toEqual(['b', 'a', 'c']);
    expect(moveItem(['a', 'b'], 5, 0)).toEqual(['a', 'b']);
  });

  it('não muda a lista recebida', () => {
    const items = ['a', 'b'];
    moveItem(items, 0, 1);
    expect(items).toEqual(['a', 'b']);
  });

  it('soma a duração ignorando quem não tem', () => {
    expect(totalDuration([{ duration_s: 60 }, { duration_s: null }, { duration_s: 30.5 }])).toBe(
      90.5,
    );
  });

  it('busca sem acento, sem caixa e por palavras', () => {
    expect(matchesSearch('Show de sábado', 'SABADO show')).toBe(true);
    expect(matchesSearch('Show de sábado', 'domingo')).toBe(false);
    expect(matchesSearch('Ensaio', '')).toBe(true);
  });
});
