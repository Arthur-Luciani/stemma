/**
 * Esticador de tempo Signalsmith Stretch (MIT) em AudioWorklet/WASM (ADR 0035, #224).
 *
 * Modo "entrada ao vivo": o `<audio>` segue em streaming (sem PCM na memória, ADR 0006) tocando
 * sem preservar o tom, e o esticador devolve o tom ao original com `semitones = −12·log2(taxa)`.
 * O pacote traz o WASM embutido no JS e carrega o worklet de um Blob: não há CDN nem arquivo
 * extra, e o app segue funcionando offline.
 */

export interface StretchChange {
  active?: boolean;
  /** Deslocamento de tom (semitons). */
  semitones?: number;
  /** Instante do `AudioContext` em que a mudança vale na saída. */
  output?: number;
}

export type StretchNode = AudioNode & {
  schedule(change: StretchChange): void;
  /** Atraso fixo do esticador (s). */
  latency(): Promise<number>;
};

/** Cria um esticador estéreo; `null` quando o navegador não tem `AudioWorklet` ou ele falha. */
export type StretchFactory = (ctx: AudioContext) => Promise<StretchNode | null>;

/** O atraso que o pacote mede (120 ms), se `latency()` falhar. */
export const FALLBACK_LATENCY_S = 0.12;

/**
 * Quanto o ATAQUE de uma batida sai depois do `<audio>` (s), medido no Chromium gravando a saída:
 * clique e bateria a 65% e 135% só alinham com ≈ 0,09 s (com os 0,12 s do `latency()` o clique
 * cai ≈ 30 ms depois da bateria; o `latency()` conta o pico da energia espalhada pela janela, não
 * o início do ataque). É o atraso do clique e da contagem; o `latency()` fica para o tom.
 * Ajuste fino, de ouvido, se a bateria lenta e o clique não casarem.
 */
export const STRETCH_ONSET_DELAY_S = 0.09;

/** Semitons que desfazem o tom da taxa: tocar a `rate`× sem preservar o tom sobe `12·log2(rate)`. */
export function pitchCompensation(rate: number): number {
  return 12 * Math.log2(1 / rate);
}

export const loadStretchNode: StretchFactory = async (ctx) => {
  // Contexto inseguro (HTTP) ou navegador antigo: sem `audioWorklet`.
  if (!(ctx as Partial<AudioContext>).audioWorklet) return null;
  try {
    // Import dinâmico: o módulo (~110 kB) só é baixado ao sair de 100% pela primeira vez.
    const { default: create } = await import('signalsmith-stretch');
    return (await create(ctx, {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    })) as unknown as StretchNode;
  } catch {
    return null;
  }
};
