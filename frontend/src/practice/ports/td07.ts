/**
 * O mapa de notas da Roland TD-07 (padrão de fábrica, manual da TD-07): cada nota diz a peça e,
 * na caixa e nos tons, a zona (pele ou aro). Bumbo e pratos não têm zona na batida: o campo fica
 * ausente, como tudo o que a porta não mede (ADR 0039).
 */
export type Zona = 'pele' | 'aro';

export interface PecaTd07 {
  peca: string;
  zona?: Zona;
}

export const NOTAS_TD07: Readonly<Record<number, PecaTd07>> = {
  36: { peca: 'bumbo' },
  38: { peca: 'caixa', zona: 'pele' },
  40: { peca: 'caixa', zona: 'aro' },
  // Cross stick: a baqueta deitada no aro da caixa.
  37: { peca: 'caixa', zona: 'aro' },
  48: { peca: 'tom1', zona: 'pele' },
  50: { peca: 'tom1', zona: 'aro' },
  45: { peca: 'tom2', zona: 'pele' },
  47: { peca: 'tom2', zona: 'aro' },
  43: { peca: 'tom3', zona: 'pele' },
  58: { peca: 'tom3', zona: 'aro' },
  42: { peca: 'chimbal' },
  22: { peca: 'chimbal' },
  46: { peca: 'chimbal' },
  26: { peca: 'chimbal' },
  49: { peca: 'ataque' },
  55: { peca: 'ataque' },
  57: { peca: 'ataque2' },
  52: { peca: 'ataque2' },
  51: { peca: 'conducao' },
  59: { peca: 'conducao' },
  53: { peca: 'conducao' },
};

/**
 * Notas que não são batida de baqueta: o pedal do chimbal fechando (44). Junto com a abertura do
 * pedal (CC 4), fica de fora nesta versão (ADR 0039): o pé apoiado não pode virar batida extra.
 */
export const NOTAS_IGNORADAS: ReadonlySet<number> = new Set([44]);

/** A peça e a zona de uma nota; `null` para nota ignorada; `{}` para nota fora do mapa. */
export function pecaDaNota(nota: number): PecaTd07 | Record<string, never> | null {
  if (NOTAS_IGNORADAS.has(nota)) return null;
  return NOTAS_TD07[nota] ?? {};
}
