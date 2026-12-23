/** Mensagens MIDI como o PC as escreve, em hexadecimal: "99 26 69". */
export function toHex(bytes: readonly number[]): string {
  return bytes.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
}

export function fromHex(text: string): number[] {
  return text
    .split(' ')
    .filter((x) => x !== '')
    .map((x) => parseInt(x, 16));
}

/**
 * Uma nota tocada (note on com força). A força 0 é o jeito curto de soltar a nota. É o que o MIDI
 * padrão chama de batida; que peça é, e se conta, quem sabe é o perfil da bateria, no PC.
 */
export function isNoteOn(bytes: readonly number[]): boolean {
  return ((bytes[0] ?? 0) & 0xf0) === 0x90 && (bytes[2] ?? 0) > 0;
}

export function isSysex(bytes: readonly number[]): boolean {
  return bytes[0] === 0xf0;
}
