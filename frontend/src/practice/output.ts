import type { AudioOutput } from './types';

/**
 * A saída do som detectada sozinha (adendo de 19/12 da ADR 0039). O Chrome do Android não diz à
 * página por onde o som sai; a única pista é o atraso de saída que o contexto declara
 * (`outputLatency`), que muda com a saída (no celular do Arthur, ~296 ms no alto-falante e ~400 ms
 * com o som pelo Bluetooth até a TD-07). A calibração guarda o número de cada saída, e a tentativa
 * fica com a saída cujo número está mais perto do de agora.
 */

/** Diferença no atraso de saída declarado (ms) que indica outra saída de som. */
export const OUTPUT_CHANGE_MS = 30;

export const OTHER_OUTPUT: Readonly<Record<AudioOutput, AudioOutput>> = {
  speaker: 'bluetooth',
  bluetooth: 'speaker',
};

/**
 * A saída do som para o atraso de saída declarado agora (`outputMs`, ms), sabendo o que cada saída
 * declarou na calibração (`profiles`). A escolhida (`current`, a dos Ajustes ou a última detectada)
 * fica enquanto o número estiver perto do dela; perto do da outra, troca; com as duas calibradas e
 * longe das duas, fica a mais perto. Longe da atual e sem a outra calibrada, é a outra saída (o
 * aviso pede para calibrar). Sem calibração da atual, só troca se estiver perto da outra; sem
 * número agora, não troca.
 */
export function detectOutput(
  outputMs: number,
  current: AudioOutput,
  profiles: Partial<Record<AudioOutput, number>>,
): AudioOutput {
  if (!(outputMs > 0)) return current;
  const other = OTHER_OUTPUT[current];
  const pCurrent = profiles[current];
  const pOther = profiles[other];
  const dCurrent = pCurrent === undefined ? undefined : Math.abs(outputMs - pCurrent);
  const dOther = pOther === undefined ? undefined : Math.abs(outputMs - pOther);
  if (dCurrent === undefined) {
    return dOther !== undefined && dOther < OUTPUT_CHANGE_MS ? other : current;
  }
  if (dCurrent < OUTPUT_CHANGE_MS) return current;
  if (dOther === undefined) return other;
  return dOther < dCurrent ? other : current;
}
