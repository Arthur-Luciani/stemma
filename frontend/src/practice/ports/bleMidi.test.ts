import { readBleMidiPacket } from './bleMidi';

describe('pacote do Bluetooth MIDI (#294)', () => {
  it('lê uma nota', () => {
    // Cabeçalho 0x80 (relógio alto 0), relógio baixo 0x85 (5 ms), nota 38 com força 100.
    const m = readBleMidiPacket(new Uint8Array([0x80, 0x85, 0x99, 38, 100]), 1000);
    expect(m).toEqual([{ bytes: [0x99, 38, 100], t: 1000 }]);
  });

  it('duas notas num pacote voltam no tempo pelo relógio de cada uma (um flam)', () => {
    // A primeira em 10 ms, a segunda em 30 ms; a segunda usa o status anterior (running status).
    const d = new Uint8Array([0x80, 0x8a, 0x99, 38, 40, 0x9e, 38, 110]);
    expect(readBleMidiPacket(d, 2000)).toEqual([
      { bytes: [0x99, 38, 40], t: 1980 },
      { bytes: [0x99, 38, 110], t: 2000 },
    ]);
  });

  it('relógio que deu a volta não recua o instante', () => {
    // Primeira em 8190 ms (alto 0x3f, baixo 0x7e), segunda em 2 ms depois da volta.
    const d = new Uint8Array([0xbf, 0xfe, 0x99, 38, 90, 0x82, 0x99, 40, 90]);
    expect(readBleMidiPacket(d, 500)).toEqual([
      { bytes: [0x99, 38, 90], t: 500 - 4 },
      { bytes: [0x99, 40, 90], t: 500 },
    ]);
  });

  it('pula mensagens de tempo real e ignora pacotes curtos', () => {
    const d = new Uint8Array([0x80, 0x80, 0xf8, 0x81, 0x99, 36, 80]);
    expect(readBleMidiPacket(d, 100)).toEqual([{ bytes: [0x99, 36, 80], t: 100 }]);
    expect(readBleMidiPacket(new Uint8Array([0x80, 0x80]), 100)).toEqual([]);
  });
});
