import { FakeAudioContext } from '../../test/audio';
import { amostrarRelogio, guardarPar, PARES_MAX, paraContexto, type ParDeRelogio } from './clock';

describe('relógio das batidas para o do áudio (#294)', () => {
  it('converte pelo par de getOutputTimestamp', () => {
    // O som do instante 2,000 s do contexto saiu no alto-falante em 10 500 ms de performance.now().
    const pares: ParDeRelogio[] = [{ contexto: 2, performance: 10_500 }];
    expect(paraContexto(10_500, pares)).toBe(2000);
    expect(paraContexto(10_530, pares)).toBe(2030);
    expect(paraContexto(10_480, pares)).toBe(1980);
  });

  it('usa o par mais perto no tempo', () => {
    // Os relógios andam quase juntos: o segundo par já tem 2 ms de diferença.
    const pares: ParDeRelogio[] = [
      { contexto: 1, performance: 5_000 },
      { contexto: 11, performance: 15_002 },
    ];
    expect(paraContexto(5_010, pares)).toBe(1010);
    expect(paraContexto(15_010, pares)).toBe(11_008);
  });

  it('sem par não converte', () => {
    expect(paraContexto(1000, [])).toBeNull();
  });

  it('amostra com getOutputTimestamp e, sem ele, pela latência de saída', () => {
    const ctx = new FakeAudioContext();
    ctx.currentTime = 3;
    const comSaida = Object.assign(ctx, {
      getOutputTimestamp: () => ({ contextTime: 2.95, performanceTime: 8_000 }),
    });
    expect(amostrarRelogio(comSaida as unknown as AudioContext, 7_990)).toEqual({
      contexto: 2.95,
      performance: 8_000,
    });

    const semSaida = new FakeAudioContext();
    semSaida.currentTime = 3;
    // baseLatency 10 ms: o som de agora sai daqui a 10 ms.
    expect(amostrarRelogio(semSaida as unknown as AudioContext, 7_990)).toEqual({
      contexto: 3,
      performance: 8_000,
    });

    // Antes de o áudio sair, getOutputTimestamp devolve zeros: estima.
    const zerado = Object.assign(new FakeAudioContext(), {
      getOutputTimestamp: () => ({ contextTime: 0, performanceTime: 0 }),
    });
    expect(amostrarRelogio(zerado as unknown as AudioContext, 100).performance).toBe(110);
  });

  it('guarda só os pares mais novos', () => {
    const pares: ParDeRelogio[] = [];
    for (let i = 0; i < PARES_MAX + 5; i++) guardarPar(pares, { contexto: i, performance: i });
    expect(pares).toHaveLength(PARES_MAX);
    expect(pares[0]?.contexto).toBe(5);
  });
});
