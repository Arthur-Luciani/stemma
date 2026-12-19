/**
 * Web MIDI falso (#294): uma entrada que o teste faz "tocar" com bytes e o instante no relógio de
 * `performance.now()`, como o Chrome entrega.
 */
export class FakeMidiInput {
  onmidimessage: ((e: MIDIMessageEvent) => void) | null = null;
  constructor(
    public name = 'TD-07',
    public state: MIDIPortDeviceState = 'connected',
  ) {}
  /** Uma nota tocada: `0x99` é nota no canal 10, o da bateria. */
  hit(note: number, velocity: number, timeStamp: number, status = 0x99): void {
    this.send([status, note, velocity], timeStamp);
  }
  send(bytes: number[], timeStamp: number): void {
    this.onmidimessage?.({ data: new Uint8Array(bytes), timeStamp } as unknown as MIDIMessageEvent);
  }
}

export class FakeMidiAccess {
  onstatechange: (() => void) | null = null;
  readonly inputs: Map<string, FakeMidiInput>;
  constructor(inputs: FakeMidiInput[]) {
    this.inputs = new Map(inputs.map((input, i) => [String(i), input]));
  }
  /** Uma entrada aparecendo ou sumindo. */
  change(): void {
    this.onstatechange?.();
  }
}

/** `navigator.requestMIDIAccess` falso; devolve o acesso para o teste mexer. */
export function stubMidi(inputs: FakeMidiInput[] = [new FakeMidiInput()]): FakeMidiAccess {
  const access = new FakeMidiAccess(inputs);
  Object.defineProperty(navigator, 'requestMIDIAccess', {
    configurable: true,
    value: () => Promise.resolve(access as unknown as MIDIAccess),
  });
  return access;
}

export function unstubMidi(): void {
  Reflect.deleteProperty(navigator, 'requestMIDIAccess');
}
