/**
 * O mapa de notas da Roland TD-07 (padrão de fábrica, manual da TD-07): cada nota diz a peça e,
 * na caixa e nos tons, a zona (pele ou aro). Bumbo e pratos não têm zona na batida: o campo fica
 * ausente, como tudo o que a porta não mede (ADR 0039).
 */
export type Zone = 'head' | 'rim';

export interface Td07Piece {
  piece: string;
  zone?: Zone;
}

export const TD07_NOTES: Readonly<Record<number, Td07Piece>> = {
  36: { piece: 'kick' },
  38: { piece: 'snare', zone: 'head' },
  40: { piece: 'snare', zone: 'rim' },
  // Cross stick: a baqueta deitada no aro da caixa.
  37: { piece: 'snare', zone: 'rim' },
  48: { piece: 'tom1', zone: 'head' },
  50: { piece: 'tom1', zone: 'rim' },
  45: { piece: 'tom2', zone: 'head' },
  47: { piece: 'tom2', zone: 'rim' },
  43: { piece: 'tom3', zone: 'head' },
  58: { piece: 'tom3', zone: 'rim' },
  42: { piece: 'hihat' },
  22: { piece: 'hihat' },
  46: { piece: 'hihat' },
  26: { piece: 'hihat' },
  49: { piece: 'crash' },
  55: { piece: 'crash' },
  57: { piece: 'crash2' },
  52: { piece: 'crash2' },
  51: { piece: 'ride' },
  59: { piece: 'ride' },
  53: { piece: 'ride' },
};

/**
 * Notas que não são batida de baqueta: o pedal do chimbal fechando (44). Junto com a abertura do
 * pedal (CC 4), fica de fora nesta versão (ADR 0039): o pé apoiado não pode virar batida extra.
 */
export const IGNORED_NOTES: ReadonlySet<number> = new Set([44]);

/** A peça e a zona de uma nota; `null` para nota ignorada; `{}` para nota fora do mapa. */
export function pieceOfNote(note: number): Td07Piece | Record<string, never> | null {
  if (IGNORED_NOTES.has(note)) return null;
  return TD07_NOTES[note] ?? {};
}
