import { TD07_NOTES, pieceOfNote } from './td07';

describe('mapa de notas da TD-07 (#294)', () => {
  it('caixa e tons com pele e aro', () => {
    expect(pieceOfNote(38)).toEqual({ piece: 'snare', zone: 'head' });
    expect(pieceOfNote(40)).toEqual({ piece: 'snare', zone: 'rim' });
    expect(pieceOfNote(37)).toEqual({ piece: 'snare', zone: 'rim' });
    expect(pieceOfNote(48)).toEqual({ piece: 'tom1', zone: 'head' });
    expect(pieceOfNote(50)).toEqual({ piece: 'tom1', zone: 'rim' });
    expect(pieceOfNote(45)).toEqual({ piece: 'tom2', zone: 'head' });
    expect(pieceOfNote(47)).toEqual({ piece: 'tom2', zone: 'rim' });
    expect(pieceOfNote(43)).toEqual({ piece: 'tom3', zone: 'head' });
    expect(pieceOfNote(58)).toEqual({ piece: 'tom3', zone: 'rim' });
  });

  it('bumbo e pratos sem zona', () => {
    expect(pieceOfNote(36)).toEqual({ piece: 'kick' });
    expect(pieceOfNote(42)).toEqual({ piece: 'hihat' });
    expect(pieceOfNote(49)).toEqual({ piece: 'crash' });
    expect(pieceOfNote(51)).toEqual({ piece: 'ride' });
    for (const p of Object.values(TD07_NOTES)) {
      if (!['snare', 'tom1', 'tom2', 'tom3'].includes(p.piece)) expect(p.zone).toBeUndefined();
    }
  });

  it('o pedal do chimbal fica de fora; nota fora do mapa vira batida sem peça', () => {
    expect(pieceOfNote(44)).toBeNull();
    expect(pieceOfNote(60)).toEqual({});
  });
});
