import { createPreview, deletePreview, previewAudioUrl } from '../api/endpoints';
import { player } from './player';

export type PreviewStatus = 'idle' | 'loading' | 'playing';

export interface PreviewSnapshot {
  /** O `source_url` do resultado em prévia (ou baixando); `null` sem prévia. */
  url: string | null;
  status: PreviewStatus;
  /** Segundos tocados (anda com o `timeupdate`, umas 4 vezes por segundo). */
  position: number;
}

const IDLE: PreviewSnapshot = { url: null, status: 'idle', position: 0 };
export const PREVIEW_SECONDS = 30;

export interface PreviewDeps {
  create: (sourceUrl: string, signal: AbortSignal) => Promise<{ id: string }>;
  audioUrl: (id: string) => string;
  remove: (id: string) => Promise<void>;
  makeAudio: () => HTMLAudioElement;
  /** Pausa o player do app (a música do mixer) quando a prévia começa. */
  pauseApp: () => void;
}

const defaultDeps: PreviewDeps = {
  create: createPreview,
  audioUrl: previewAudioUrl,
  remove: deletePreview,
  makeAudio: () => new Audio(),
  pauseApp: () => {
    const engine = player.getSnapshot().engine;
    if (engine && (engine.state === 'playing' || engine.state === 'buffering')) engine.pause();
  },
};

/**
 * Prévia de 30 s do Adicionar (#79): o começo do áudio baixado pelo yt-dlp no PC, tocado num
 * `<audio>` próprio. Não passa pelo `AudioEngine` do mixer (que é do player do app, ADR 0017).
 *
 * Uma prévia por vez: tocar outro resultado troca; tocar o mesmo de novo para (ou cancela o
 * download). Ao sair do Adicionar, `dispose` para e apaga do PC as prévias que este Adicionar
 * baixou (o servidor também apaga sozinho pelo prazo e pelo limite de tamanho).
 */
export class PreviewPlayer {
  private snapshot: PreviewSnapshot = IDLE;
  private readonly listeners = new Set<() => void>();
  private readonly created = new Set<string>();
  private audio: HTMLAudioElement | null = null;
  private abort: AbortController | null = null;
  private onError: ((error: unknown) => void) | null = null;

  constructor(private readonly deps: PreviewDeps = defaultDeps) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly getSnapshot = (): PreviewSnapshot => this.snapshot;

  /** Falhas (download ou `play()`) vão para quem mostra o toast. */
  setErrorHandler(handler: ((error: unknown) => void) | null): void {
    this.onError = handler;
  }

  /** ▶ de um resultado: começa, ou para se ele já está baixando ou tocando. */
  toggle(sourceUrl: string): void {
    if (this.snapshot.url === sourceUrl && this.snapshot.status !== 'idle') {
      this.stop();
      return;
    }
    this.start(sourceUrl);
  }

  stop(): void {
    this.abort?.abort();
    this.abort = null;
    if (this.audio) {
      this.audio.pause();
      this.audio.removeAttribute('src');
      // Solta o arquivo (e a conexão): no Windows, um arquivo aberto não sai do disco.
      this.audio.load();
    }
    this.set(IDLE);
  }

  /** Saiu do Adicionar (ou escolheu o vídeo): para e apaga as prévias baixadas. */
  dispose(): void {
    this.stop();
    for (const id of this.created) {
      this.deps.remove(id).catch(() => undefined);
    }
    this.created.clear();
  }

  private start(sourceUrl: string): void {
    this.stop();
    const abort = new AbortController();
    this.abort = abort;
    this.set({ url: sourceUrl, status: 'loading', position: 0 });
    this.deps.create(sourceUrl, abort.signal).then(
      ({ id }) => {
        this.created.add(id);
        if (this.abort !== abort) return;
        this.abort = null;
        this.play(sourceUrl, id);
      },
      (error: unknown) => {
        if (this.abort !== abort) return;
        this.abort = null;
        this.set(IDLE);
        this.onError?.(error);
      },
    );
  }

  private play(sourceUrl: string, id: string): void {
    const audio = this.element();
    audio.src = this.deps.audioUrl(id);
    audio.currentTime = 0;
    this.deps.pauseApp();
    this.set({ url: sourceUrl, status: 'playing', position: 0 });
    audio.play().catch((error: unknown) => {
      if (this.snapshot.url !== sourceUrl) return;
      this.stop();
      this.onError?.(error);
    });
  }

  private element(): HTMLAudioElement {
    if (this.audio) return this.audio;
    const audio = this.deps.makeAudio();
    audio.preload = 'auto';
    audio.addEventListener('timeupdate', () => {
      if (this.snapshot.status === 'playing') {
        this.set({ ...this.snapshot, position: audio.currentTime });
      }
    });
    audio.addEventListener('ended', () => {
      if (this.snapshot.status === 'playing') this.stop();
    });
    this.audio = audio;
    return audio;
  }

  private set(next: PreviewSnapshot): void {
    this.snapshot = next;
    for (const listener of [...this.listeners]) listener();
  }
}
