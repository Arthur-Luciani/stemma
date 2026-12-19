import { detectOutput } from './output';

describe('saída do som detectada pelo atraso declarado (adendo de 19/12)', () => {
  const ambas = { speaker: 296, bluetooth: 400 };

  it('com as duas calibradas, fica a mais perto', () => {
    expect(detectOutput(398, 'speaker', ambas)).toBe('bluetooth');
    expect(detectOutput(301, 'bluetooth', ambas)).toBe('speaker');
    expect(detectOutput(360, 'speaker', ambas)).toBe('bluetooth');
  });

  it('perto da escolhida, não troca (a escolha manual vale no empate)', () => {
    expect(detectOutput(320, 'speaker', ambas)).toBe('speaker');
    expect(detectOutput(348, 'bluetooth', { speaker: 330, bluetooth: 360 })).toBe('bluetooth');
  });

  it('longe da escolhida e sem a outra calibrada, é a outra', () => {
    expect(detectOutput(400, 'speaker', { speaker: 296 })).toBe('bluetooth');
  });

  it('sem calibração da escolhida, só troca perto da outra; sem número, não troca', () => {
    expect(detectOutput(400, 'speaker', { bluetooth: 400 })).toBe('bluetooth');
    expect(detectOutput(296, 'speaker', { bluetooth: 400 })).toBe('speaker');
    expect(detectOutput(296, 'speaker', {})).toBe('speaker');
    expect(detectOutput(0, 'speaker', ambas)).toBe('speaker');
  });
});
