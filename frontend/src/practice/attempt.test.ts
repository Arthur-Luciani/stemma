import { describe, expect, it } from 'vitest';

import { attemptBody } from './attempt';
import type { Tentativa } from './types';

const base: Tentativa = {
  rudimento: 16,
  bpm: 84,
  entrada: 'midi',
  compassosPedidos: 4,
  compassosTocados: 4,
  tocadoMs: 11428.6,
  t0: 5234.5,
  latencia: 38,
  saida: 'speaker',
  saidaMs: 296,
  batidas: [
    { t: 5234, forca: 0.8, peca: 'caixa', zona: 'pele', origem: 'midi' },
    { t: 5410, origem: 'microfone' },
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
      hits: [{ t: 5234, forca: 0.8, peca: 'caixa', zona: 'pele' }, { t: 5410 }],
    });
  });

  it('leva a saída do som pelo Bluetooth', () => {
    expect(attemptBody({ ...base, saida: 'bluetooth' }).audio_output).toBe('bluetooth');
  });

  it('sem calibração, sem latência', () => {
    const sem: Tentativa = { ...base };
    delete sem.latencia;
    expect(attemptBody(sem)).not.toHaveProperty('latency_ms');
  });
});
