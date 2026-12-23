import { FakeAudioContext } from '../../test/audio';
import {
  sampleClock,
  MAX_OUTPUT_DELAY_S,
  pushPair,
  heardTime,
  readClock,
  MAX_PAIRS,
  toContextTime,
  type ClockPair,
} from './clock';

describe('relógio das batidas para o do áudio (#294)', () => {
  it('converte pelo par de getOutputTimestamp', () => {
    // O som do instante 2,000 s do contexto saiu no alto-falante em 10 500 ms de performance.now().
    const pairs: ClockPair[] = [{ context: 2, performance: 10_500 }];
    expect(toContextTime(10_500, pairs)).toBe(2000);
    expect(toContextTime(10_530, pairs)).toBe(2030);
    expect(toContextTime(10_480, pairs)).toBe(1980);
  });

  it('usa o par mais perto no tempo', () => {
    // Os relógios andam quase juntos: o segundo par já tem 2 ms de diferença.
    const pairs: ClockPair[] = [
      { context: 1, performance: 5_000 },
      { context: 11, performance: 15_002 },
    ];
    expect(toContextTime(5_010, pairs)).toBe(1010);
    expect(toContextTime(15_010, pairs)).toBe(11_008);
  });

  it('sem par não converte', () => {
    expect(toContextTime(1000, [])).toBeNull();
  });

  it('amostra com getOutputTimestamp e, sem ele, pela latência de saída', () => {
    const ctx = new FakeAudioContext();
    ctx.currentTime = 3;
    const withOutput = Object.assign(ctx, {
      getOutputTimestamp: () => ({ contextTime: 2.95, performanceTime: 8_000 }),
    });
    expect(sampleClock(withOutput as unknown as AudioContext, 7_990)).toEqual({
      context: 2.95,
      performance: 8_000,
    });

    const withoutOutput = new FakeAudioContext();
    withoutOutput.currentTime = 3;
    // baseLatency 10 ms: o som de agora sai daqui a 10 ms.
    expect(sampleClock(withoutOutput as unknown as AudioContext, 7_990)).toEqual({
      context: 3,
      performance: 8_000,
    });

    // Antes de o áudio sair, getOutputTimestamp devolve zeros: estima.
    const zeroed = Object.assign(new FakeAudioContext(), {
      getOutputTimestamp: () => ({ contextTime: 0, performanceTime: 0 }),
    });
    expect(sampleClock(zeroed as unknown as AudioContext, 100).performance).toBe(110);
  });

  it('guarda só os pares mais novos', () => {
    const pairs: ClockPair[] = [];
    for (let i = 0; i < MAX_PAIRS + 5; i++) pushPair(pairs, { context: i, performance: i });
    expect(pairs).toHaveLength(MAX_PAIRS);
    expect(pairs[0]?.context).toBe(5);
  });

  it('o instante ouvido agora vem do par de getOutputTimestamp', () => {
    const ctx = Object.assign(new FakeAudioContext(), {
      // O som do instante 4,8 s saiu em 9 000 ms; o contexto já entregou até 5 s.
      getOutputTimestamp: () => ({ contextTime: 4.8, performanceTime: 9_000 }),
    });
    ctx.currentTime = 5;
    expect(heardTime(ctx as unknown as AudioContext, 9_050)).toBeCloseTo(4.85);
    // Nunca depois do que o contexto já entregou.
    expect(heardTime(ctx as unknown as AudioContext, 9_500)).toBe(5);
  });

  it('sem o par, o instante ouvido desconta a latência de saída declarada, até um limite', () => {
    const ctx = Object.assign(new FakeAudioContext(), { outputLatency: 0.14 });
    ctx.currentTime = 5;
    // 140 ms de saída + 10 ms de base do contexto falso.
    expect(heardTime(ctx as unknown as AudioContext, 1_000)).toBeCloseTo(4.85);
    ctx.outputLatency = 3;
    expect(heardTime(ctx as unknown as AudioContext, 1_000)).toBeCloseTo(5 - MAX_OUTPUT_DELAY_S);
  });

  it('lê os dois relógios como estão, sem conta; sem o par, ele fica ausente', () => {
    const ctx = Object.assign(new FakeAudioContext(), {
      outputLatency: 0.14,
      getOutputTimestamp: () => ({ contextTime: 4.8, performanceTime: 9_000 }),
    });
    ctx.currentTime = 5;
    expect(readClock(ctx as unknown as AudioContext, 9_050)).toEqual({
      perf_ms: 9_050,
      ctx_s: 5,
      out_ctx_s: 4.8,
      out_perf_ms: 9_000,
      output_latency_s: 0.14,
      base_latency_s: 0.01,
    });
    ctx.getOutputTimestamp = () => ({ contextTime: 0, performanceTime: 0 });
    const early = readClock(ctx as unknown as AudioContext, 9_050);
    expect(early).not.toHaveProperty('out_ctx_s');
    expect(early).not.toHaveProperty('out_perf_ms');
  });
});
