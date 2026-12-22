import { describe, expect, it } from 'vitest';

import { attemptBody } from './attempt';
import type { Attempt } from './types';

const base: Attempt = {
  rudiment: 16,
  bpm: 84,
  input: 'midi',
  requestedBars: 4,
  playedBars: 4,
  playedMs: 11428.6,
  t0: 5234.5,
  latency: 38,
  output: 'speaker',
  outputMs: 296,
  hits: [
    { t: 5234, force: 0.8, piece: 'snare', zone: 'head', source: 'midi' },
    { t: 5410, source: 'microphone' },
  ],
};

describe('attemptBody', () => {
  it('leva a tentativa com os nomes da API e a batida só com o que foi medido', () => {
    expect(attemptBody(base)).toEqual({
      rudiment: 16,
      bpm: 84,
      input: 'midi',
      bars_requested: 4,
      bars_played: 4,
      played_ms: 11428.6,
      t0_ms: 5234.5,
      latency_ms: 38,
      audio_output: 'speaker',
      hits: [{ t: 5234, force: 0.8, piece: 'snare', zone: 'head' }, { t: 5410 }],
    });
  });

  it('leva a saída do som pelo Bluetooth', () => {
    expect(attemptBody({ ...base, output: 'bluetooth' }).audio_output).toBe('bluetooth');
  });

  it('sem calibração, sem latência', () => {
    const noLatency: Attempt = { ...base };
    delete noLatency.latency;
    expect(attemptBody(noLatency)).not.toHaveProperty('latency_ms');
  });
});
