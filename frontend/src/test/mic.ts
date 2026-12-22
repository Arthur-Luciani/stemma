/** O microfone falso para os testes da porta do microfone (#298) no jsdom. */

export class FakeTrack {
  stopped = false;
  stop(): void {
    this.stopped = true;
  }
}

export class FakeMediaStream {
  readonly tracks = [new FakeTrack()];
  getTracks(): FakeTrack[] {
    return this.tracks;
  }
}

export interface MicStub {
  getUserMedia: ReturnType<typeof vi.fn>;
  streams: FakeMediaStream[];
}

/** O navegador com microfone (e `AudioWorklet`), liberado ou negado. */
export function stubMic(opts: { deny?: boolean } = {}): MicStub {
  const streams: FakeMediaStream[] = [];
  const getUserMedia = vi.fn(() => {
    if (opts.deny)
      return Promise.reject(Object.assign(new Error('denied'), { name: 'NotAllowedError' }));
    const s = new FakeMediaStream();
    streams.push(s);
    return Promise.resolve(s as unknown as MediaStream);
  });
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia },
  });
  vi.stubGlobal('AudioWorkletNode', function AudioWorkletNode() {
    // Só a presença conta: a gravação de verdade não roda no jsdom.
  });
  return { getUserMedia, streams };
}

export function unstubMic(): void {
  Reflect.deleteProperty(navigator, 'mediaDevices');
}
