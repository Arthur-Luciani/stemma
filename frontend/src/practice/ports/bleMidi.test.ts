import { BleMidiReader, MAX_PACKET, writeBleMidiPackets } from './bleMidi';
import { fromHex, isNoteOn, toHex } from './midiBytes';

const read = (bytes: number[], arrival: number, reader = new BleMidiReader()) =>
  reader.read(new Uint8Array(bytes), arrival);

/** A resposta da TD-07 com o kit em uso (#324): 15 bytes. */
const REPLY = fromHex('F0 41 10 00 00 00 75 12 00 00 00 00 0B 75 F7');

describe('ler o pacote do Bluetooth MIDI (#294, #332)', () => {
  it('lê uma nota, com o carimbo do pacote', () => {
    // Cabeçalho 0x81 (relógio alto 1), relógio baixo 0x85 (5 ms), nota 38 com força 100.
    expect(read([0x81, 0x85, 0x99, 38, 100], 1000)).toEqual([
      { bytes: [0x99, 38, 100], t: 1000, packetMs: 133 },
    ]);
  });

  it('duas notas num pacote voltam no tempo pelo relógio de cada uma (um flam)', () => {
    // A primeira em 10 ms, a segunda em 30 ms; a segunda usa o status anterior (running status).
    expect(read([0x80, 0x8a, 0x99, 38, 40, 0x9e, 38, 110], 2000)).toEqual([
      { bytes: [0x99, 38, 40], t: 1980, packetMs: 10 },
      { bytes: [0x99, 38, 110], t: 2000, packetMs: 30 },
    ]);
  });

  it('relógio que deu a volta não recua o instante', () => {
    // Primeira em 8190 ms (alto 0x3f, baixo 0x7e), segunda em 2 ms depois da volta.
    expect(read([0xbf, 0xfe, 0x99, 38, 90, 0x82, 0x99, 40, 90], 500)).toEqual([
      { bytes: [0x99, 38, 90], t: 500 - 4, packetMs: 8190 },
      { bytes: [0x99, 40, 90], t: 500, packetMs: 2 },
    ]);
  });

  it('pula mensagens de tempo real e ignora pacotes curtos ou estragados', () => {
    expect(read([0x80, 0x80, 0xf8, 0x81, 0x99, 36, 80], 100)).toMatchObject([
      { bytes: [0x99, 36, 80], t: 100 },
    ]);
    expect(read([0x80, 0x80], 100)).toEqual([]);
    expect(read([], 100)).toEqual([]);
    expect(read([0x10, 0x80, 0x99, 38, 90], 100)).toEqual([]);
    // Nota cortada: a seguinte se salva.
    expect(read([0x80, 0x80, 0x99, 38, 0x81, 0x99, 40, 90], 100)).toMatchObject([
      { bytes: [0x99, 40, 90] },
    ]);
  });

  it('a troca de kit no módulo (Program Change) tem um byte de dado só', () => {
    expect(read([0x80, 0x80, 0xc9, 49, 0x81, 0x99, 38, 90], 100).map((m) => m.bytes)).toEqual([
      [0xc9, 49],
      [0x99, 38, 90],
    ]);
  });

  describe('SysEx', () => {
    it('num pacote só, com uma nota depois', () => {
      const d = [0x80, 0x80, ...REPLY.slice(0, -1), 0x80, 0xf7, 0x81, 0x99, 38, 90];
      expect(read(d, 100).map((m) => m.bytes)).toEqual([REPLY, [0x99, 38, 90]]);
    });

    it('dividido em qualquer ponto, junta os dois pacotes', () => {
      // Tudo menos o cabeçalho: carimbo, dados, carimbo e F7.
      const body = [0x80, ...REPLY.slice(0, -1), 0x81, 0xf7];
      for (let cut = 2; cut <= body.length - 2; cut++) {
        const reader = new BleMidiReader();
        expect(read([0x80, ...body.slice(0, cut)], 100, reader)).toEqual([]);
        expect(read([0x80, ...body.slice(cut)], 130, reader)).toEqual([
          { bytes: REPLY, t: 130, packetMs: 1 },
        ]);
      }
    });

    it('com tempo real no meio, ou o fim sem carimbo', () => {
      const reader = new BleMidiReader();
      read([0x80, 0x80, ...REPLY.slice(0, 6), 0x81, 0xf8], 100, reader);
      expect(read([0x80, ...REPLY.slice(6)], 100, reader).map((m) => m.bytes)).toEqual([REPLY]);
    });

    it('interrompido por outra mensagem, some sem estragar as seguintes', () => {
      const reader = new BleMidiReader();
      read([0x80, 0x80, ...REPLY.slice(0, 6)], 100, reader);
      expect(read([0x80, 0x81, 0x99, 38, 90], 100, reader).map((m) => m.bytes)).toEqual([
        [0x99, 38, 90],
      ]);
      expect(read([0x80, 0x82, 0xf7], 100, reader)).toEqual([]);
    });

    it('sem fim, não cresce para sempre', () => {
      const reader = new BleMidiReader();
      read([0x80, 0x80, 0xf0], 100, reader);
      for (let i = 0; i < 30; i++) read([0x80, ...Array<number>(19).fill(1)], 100, reader);
      expect(read([0x80, 0x80, 0xf7], 100, reader)).toEqual([]);
    });
  });
});

describe('montar o pacote que sai (#332)', () => {
  it('uma nota, com o relógio de 13 bits', () => {
    // 8192 + 300,7 ms: alto 2, baixo 44.
    expect(writeBleMidiPackets([[0x99, 57, 127]], 8492.7)).toEqual([
      new Uint8Array([0x82, 0x80 | 44, 0x99, 57, 127]),
    ]);
  });

  it('as notas do mesmo instante vão no mesmo pacote, até ele encher', () => {
    const note = [0x99, 52, 82];
    const [packet, ...rest] = writeBleMidiPackets([note, [0x99, 57, 90]], 0);
    expect(rest).toEqual([]);
    expect([...(packet ?? [])]).toEqual([0x80, 0x80, ...note, 0x80, 0x99, 57, 90]);
    expect(writeBleMidiPackets(Array<number[]>(7).fill(note), 0)).toHaveLength(2);
  });

  it('os SysEx do preparo cabem num pacote, como na prova', () => {
    const readTimbre = fromHex('F0 41 10 00 00 00 75 11 03 62 4A 00 00 00 00 04 4D F7');
    const packets = writeBleMidiPackets([readTimbre], 0);
    expect(packets).toHaveLength(1);
    expect(packets[0]).toHaveLength(MAX_PACKET);
  });

  it('um SysEx maior se divide, e quem lê recebe o mesmo', () => {
    for (let size = 0; size < 70; size++) {
      const sysex = [0xf0, ...Array.from({ length: size }, (_, i) => i), 0xf7];
      const note = [0x99, 38, 90];
      const packets = writeBleMidiPackets([note, sysex, note], 5000);
      expect(packets.every((p) => p.length <= MAX_PACKET)).toBe(true);
      const reader = new BleMidiReader();
      expect(packets.flatMap((p) => reader.read(p, 0)).map((m) => m.bytes)).toEqual([
        note,
        sysex,
        note,
      ]);
    }
  });
});

describe('os bytes como o PC os escreve', () => {
  it('ida e volta em hexadecimal', () => {
    expect(toHex([0x99, 0x26, 5])).toBe('99 26 05');
    expect(fromHex('C9 31')).toEqual([0xc9, 0x31]);
    expect(fromHex('')).toEqual([]);
  });

  it('batida é a nota com força, em qualquer canal', () => {
    expect(isNoteOn([0x99, 38, 1])).toBe(true);
    expect(isNoteOn([0x90, 38, 1])).toBe(true);
    expect(isNoteOn([0x99, 38, 0])).toBe(false);
    expect(isNoteOn([0x89, 38, 64])).toBe(false);
    expect(isNoteOn([0xb9, 4, 64])).toBe(false);
    expect(isNoteOn([0xc9, 49])).toBe(false);
  });
});
