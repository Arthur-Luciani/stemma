import { NOTAS_TD07, pecaDaNota } from './td07';

describe('mapa de notas da TD-07 (#294)', () => {
  it('caixa e tons com pele e aro', () => {
    expect(pecaDaNota(38)).toEqual({ peca: 'caixa', zona: 'pele' });
    expect(pecaDaNota(40)).toEqual({ peca: 'caixa', zona: 'aro' });
    expect(pecaDaNota(37)).toEqual({ peca: 'caixa', zona: 'aro' });
    expect(pecaDaNota(48)).toEqual({ peca: 'tom1', zona: 'pele' });
    expect(pecaDaNota(50)).toEqual({ peca: 'tom1', zona: 'aro' });
    expect(pecaDaNota(45)).toEqual({ peca: 'tom2', zona: 'pele' });
    expect(pecaDaNota(47)).toEqual({ peca: 'tom2', zona: 'aro' });
    expect(pecaDaNota(43)).toEqual({ peca: 'tom3', zona: 'pele' });
    expect(pecaDaNota(58)).toEqual({ peca: 'tom3', zona: 'aro' });
  });

  it('bumbo e pratos sem zona', () => {
    expect(pecaDaNota(36)).toEqual({ peca: 'bumbo' });
    expect(pecaDaNota(42)).toEqual({ peca: 'chimbal' });
    expect(pecaDaNota(49)).toEqual({ peca: 'ataque' });
    expect(pecaDaNota(51)).toEqual({ peca: 'conducao' });
    for (const p of Object.values(NOTAS_TD07)) {
      if (!['caixa', 'tom1', 'tom2', 'tom3'].includes(p.peca)) expect(p.zona).toBeUndefined();
    }
  });

  it('o pedal do chimbal fica de fora; nota fora do mapa vira batida sem peça', () => {
    expect(pecaDaNota(44)).toBeNull();
    expect(pecaDaNota(60)).toEqual({});
  });
});
