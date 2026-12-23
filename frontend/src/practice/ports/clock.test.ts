import { FakeAudioContext } from '../../test/audio';
import { heardTime, MAX_OUTPUT_DELAY_S, readClock } from './clock';

describe('o relógio do áudio (#294, #333)', () => {
  it('o instante ouvido agora vem do par de getOutputTimestamp', () => {
    const ctx = Object.assign(new FakeAudioContext(), {
      // O som do instante 4,8 s saiu em 9 000 ms; o contexto já entregou até 5 s.
      getOutputTimestamp: () => ({ contextTime: 4.8, performanceTime: 9_000 }),
    });
    ctx.currentTime = 5;
    expect(heardTime(ctx as unknown as AudioContext, 9_050)).toBeCloseTo(4.85);
    // Nunca depois do que o contexto já entregou.
    expect(heardTime(ctx as unknown as AudioContext, 9_500)).toBe(5);
    // Antes de o áudio sair, o par vem zerado: estima pela latência (10 ms de base).
    ctx.getOutputTimestamp = () => ({ contextTime: 0, performanceTime: 0 });
    expect(heardTime(ctx as unknown as AudioContext, 9_500)).toBeCloseTo(4.99);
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
