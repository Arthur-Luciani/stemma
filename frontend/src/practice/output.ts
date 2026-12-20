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
 * A saída do som para o atraso de saída declarado agora (`saidaMs`, ms), sabendo o que cada saída
 * declarou na calibração (`perfis`). A escolhida (`atual`, a dos Ajustes ou a última detectada)
 * fica enquanto o número estiver perto do dela; perto do da outra, troca; com as duas calibradas e
 * longe das duas, fica a mais perto. Longe da atual e sem a outra calibrada, é a outra saída (o
 * aviso pede para calibrar). Sem calibração da atual, só troca se estiver perto da outra; sem
 * número agora, não troca.
 */
export function detectOutput(
  saidaMs: number,
  atual: AudioOutput,
  perfis: Partial<Record<AudioOutput, number>>,
): AudioOutput {
  if (!(saidaMs > 0)) return atual;
  const outra = OTHER_OUTPUT[atual];
  const pa = perfis[atual];
  const po = perfis[outra];
  const dAtual = pa === undefined ? undefined : Math.abs(saidaMs - pa);
  const dOutra = po === undefined ? undefined : Math.abs(saidaMs - po);
  if (dAtual === undefined) {
    return dOutra !== undefined && dOutra < OUTPUT_CHANGE_MS ? outra : atual;
  }
  if (dAtual < OUTPUT_CHANGE_MS) return atual;
  if (dOutra === undefined) return outra;
  return dOutra < dAtual ? outra : atual;
}
