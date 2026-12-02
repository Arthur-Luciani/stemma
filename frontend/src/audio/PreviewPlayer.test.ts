import { FakeMedia } from '../test/audio';
import { PreviewPlayer, type PreviewDeps } from './PreviewPlayer';

function setup() {
  const pending: {
    url: string;
    signal: AbortSignal;
    resolve: (id: string) => void;
    reject: (error: unknown) => void;
  }[] = [];
  const media: FakeMedia[] = [];
  const removed: string[] = [];
  const pauseApp = vi.fn();
  const deps: PreviewDeps = {
    create: (url, signal) =>
      new Promise((resolve, reject) => {
        pending.push({
          url,
          signal,
          resolve: (id) => {
            resolve({ id });
          },
          reject,
        });
      }),
    audioUrl: (id) => `/api/previews/${id}/audio`,
    remove: (id) => {
      removed.push(id);
      return Promise.resolve();
    },
    makeAudio: () => {
      const el = new FakeMedia();
      media.push(el);
      return el as unknown as HTMLAudioElement;
    },
    pauseApp,
  };
  const preview = new PreviewPlayer(deps);
  const errors: unknown[] = [];
  preview.setErrorHandler((error) => errors.push(error));
  return { preview, pending, media, removed, pauseApp, errors };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const A = 'https://youtu.be/a';
const B = 'https://youtu.be/b';

describe('PreviewPlayer', () => {
  it('baixa, toca do começo e pausa a música do app', async () => {
    const { preview, pending, media, pauseApp } = setup();

    preview.toggle(A);
    expect(preview.getSnapshot()).toEqual({ url: A, status: 'loading', position: 0 });
    pending[0]?.resolve('abc');
    await flush();

    expect(preview.getSnapshot().status).toBe('playing');
    expect(media[0]?.src).toBe('/api/previews/abc/audio');
    expect(media[0]?.playCalls).toBe(1);
    expect(pauseApp).toHaveBeenCalledOnce();

    const el = media[0];
    if (!el) throw new Error('sem <audio>');
    el.currentTime = 12.4;
    el.fire('timeupdate');
    expect(preview.getSnapshot().position).toBe(12.4);
    el.fire('ended');
    expect(preview.getSnapshot()).toEqual({ url: null, status: 'idle', position: 0 });
  });

  it('tocar de novo enquanto baixa cancela o download', async () => {
    const { preview, pending, media } = setup();

    preview.toggle(A);
    preview.toggle(A);

    expect(pending[0]?.signal.aborted).toBe(true);
    expect(preview.getSnapshot().status).toBe('idle');
    // Se a resposta chegar mesmo assim, não toca.
    pending[0]?.resolve('abc');
    await flush();
    expect(preview.getSnapshot().status).toBe('idle');
    expect(media).toHaveLength(0);
  });

  it('tocar outro resultado troca a prévia; tocar o mesmo para', async () => {
    const { preview, pending, media } = setup();
    preview.toggle(A);
    pending[0]?.resolve('a');
    await flush();

    preview.toggle(B);
    expect(preview.getSnapshot()).toMatchObject({ url: B, status: 'loading' });
    expect(media[0]?.paused).toBe(true);
    pending[1]?.resolve('b');
    await flush();
    expect(preview.getSnapshot()).toMatchObject({ url: B, status: 'playing' });

    preview.toggle(B);
    expect(preview.getSnapshot().status).toBe('idle');
    expect(media[0]?.paused).toBe(true);
  });

  it('falha no download avisa e volta ao ▶', async () => {
    const { preview, pending, errors } = setup();

    preview.toggle(A);
    pending[0]?.reject(new Error('YouTube indisponível'));
    await flush();

    expect(preview.getSnapshot().status).toBe('idle');
    expect(errors).toHaveLength(1);
  });

  it('sair do Adicionar para e apaga as prévias baixadas', async () => {
    const { preview, pending, media, removed } = setup();
    preview.toggle(A);
    pending[0]?.resolve('a');
    await flush();
    preview.toggle(B);
    pending[1]?.resolve('b');
    await flush();

    preview.dispose();

    expect(preview.getSnapshot().status).toBe('idle');
    expect(media[0]?.paused).toBe(true);
    expect(removed).toEqual(['a', 'b']);
  });
});
