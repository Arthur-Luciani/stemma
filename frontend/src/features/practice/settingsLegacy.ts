/**
 * As preferências da Prática gravadas antes da #321, com nomes em português: a entrada
 * `microfone`, as latências e o perfil do microfone. Lidas com os nomes de hoje, para ninguém
 * perder a calibração ao atualizar; a próxima gravação já sai no formato novo.
 */

const KEYS: Readonly<Record<string, string>> = {
  // `latency`, uma por entrada, e `midiOutputs`, uma por saída do som.
  microfone: 'microphone',
  variacao: 'spread',
  saidaMs: 'outputMs',
  // `mic`: o perfil do microfone.
  latencia: 'latency',
  clique: 'click',
  toque: 'tap',
  vazamento: 'leak',
  // `mic.leak`, um por som do app.
  cliqueForte: 'strongClick',
  acento: 'accent',
  enfeite: 'grace',
};

function renameKeys(value: unknown): unknown {
  if (Array.isArray(value) || typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, v]) => [
      Object.hasOwn(KEYS, key) ? KEYS[key] : key,
      renameKeys(v),
    ]),
  );
}

/** O JSON guardado com os nomes de hoje; o que já está no formato novo passa como está. */
export function fromLegacy(saved: unknown): unknown {
  const out = renameKeys(saved);
  if (typeof out !== 'object' || out === null || !('input' in out)) return out;
  return out.input === 'microfone' ? { ...out, input: 'microphone' } : out;
}
