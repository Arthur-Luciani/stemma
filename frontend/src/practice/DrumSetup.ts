import { isApiError } from '../api/client';
import { advanceDrumSetup } from '../api/endpoints';
import type { DrumSetupRequest, DrumSetupStep } from '../api/types';
import { midiConnection, type MidiConnection } from './MidiConnection';
import { fromHex, isSysex, toHex } from './ports/midiBytes';

/**
 * O preparo da bateria (#332, ADR 0040): ao conectar, e ao entrar na Prática com ela conectada, o
 * PC diz o que mandar e o celular repassa, devolvendo as respostas sem entendê-las. Ao sair, manda
 * a volta que o PC já deixou pronta. Fica fora do React: a tela só escuta o estado (#334).
 */

/**
 * Entrar de novo logo depois de sair espera isto (ms) desde a volta: antes, a bateria ainda pode
 * responder com o kit da Prática, e o preparo acharia que não há o que trocar. É a pausa que deu
 * certo depois de cada troca de kit na #324.
 */
export const RESTORE_SETTLE_MS = 800;
/** O PC aceita até 64 respostas por chamada e 128 letras no nome do aparelho. */
const MAX_REPLIES = 64;
const MAX_NAME = 128;

export type DrumSetupState =
  /** Fora da Prática, ou sem bateria. */
  | { kind: 'idle' }
  | { kind: 'preparing' }
  /** Pronta. Sem perfil, o PC não conhece a bateria: a pessoa ajusta o kit na mão. */
  | { kind: 'ready'; profile: string | null }
  /** `message`: o motivo que o PC deu; ausente quando a falha foi na conexão. */
  | { kind: 'failed'; message?: string };

export interface DrumSetupOptions {
  connection?: MidiConnection;
  /** O próximo passo, pedido ao PC. */
  advance?: (body: DrumSetupRequest, signal: AbortSignal) => Promise<DrumSetupStep>;
}

export class DrumSetup {
  private readonly connection: MidiConnection;
  private readonly advance: NonNullable<DrumSetupOptions['advance']>;
  private _state: DrumSetupState = { kind: 'idle' };
  private readonly listeners = new Set<() => void>();
  /** O preparo desta conexão, em andamento ou acabado; `null` sem nenhum. */
  private run: AbortController | null = null;
  /** O que mandar para voltar ao kit de antes: sempre o do último passo recebido. */
  private restore: string[] = [];
  private restoredAt = -Infinity;
  private unlisten: (() => void) | null = null;

  constructor(options: DrumSetupOptions = {}) {
    this.connection = options.connection ?? midiConnection;
    this.advance = options.advance ?? advanceDrumSetup;
  }

  get state(): DrumSetupState {
    return this._state;
  }

  onStateChange = (cb: () => void): (() => void) => {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  };

  /** Entrou na Prática: prepara a bateria, agora ou quando ela conectar. */
  enter(): void {
    if (this.unlisten) return;
    const stopListening = this.connection.onStateChange(this.follow);
    // Fechar o app também é sair. O navegador não garante a escrita aqui, mas costuma dar tempo.
    window.addEventListener('pagehide', this.undo);
    this.unlisten = () => {
      stopListening();
      window.removeEventListener('pagehide', this.undo);
    };
    this.follow();
  }

  /** Saiu da Prática: para o preparo, se houver, e volta ao kit de antes. */
  leave(): void {
    this.unlisten?.();
    this.unlisten = null;
    this.undo();
  }

  /** Prepara de novo, depois de uma falha. */
  retry(): void {
    if (this._state.kind !== 'failed') return;
    this.run = null;
    this.follow();
  }

  /** Acompanha a conexão: cada uma pede um preparo novo. */
  private follow = (): void => {
    const connected = this.connection.state;
    if (connected.kind === 'connected') {
      if (!this.run) void this.prepare(connected.name);
      return;
    }
    // Caiu: não há a quem mandar a volta. O PC guardou o kit, e o próximo preparo o traz.
    this.restore = [];
    this.cancel();
  };

  private undo = (): void => {
    this.cancel();
    const { restore } = this;
    if (restore.length === 0) return;
    this.restore = [];
    this.restoredAt = performance.now();
    for (const m of restore) this.connection.send(fromHex(m)).catch(() => undefined);
  };

  private cancel(): void {
    this.run?.abort();
    this.run = null;
    this.setState({ kind: 'idle' });
  }

  private async prepare(deviceName: string): Promise<void> {
    const run = new AbortController();
    const { signal } = run;
    this.run = run;
    this.setState({ kind: 'preparing' });
    // As respostas desde o último passo; só SysEx, porque uma batida no meio não é resposta.
    let replies: string[] = [];
    let onReply: () => void = () => undefined;
    const stopListening = this.connection.onMessage((m) => {
      if (!isSysex(m.bytes)) return;
      replies.push(toHex(m.bytes));
      onReply();
    });
    try {
      await wait(this.restoredAt + RESTORE_SETTLE_MS - performance.now(), signal);
      let session: string | undefined;
      for (;;) {
        const received = replies.slice(-MAX_REPLIES);
        replies = [];
        const step = await this.advance(
          {
            device_name: deviceName.slice(0, MAX_NAME),
            ...(session ? { session } : {}),
            replies: received,
          },
          signal,
        );
        signal.throwIfAborted();
        this.restore = step.restore;
        // Uma resposta atrasada do passo anterior vai junto, mas não conta para este.
        const expected = replies.length + step.await_replies;
        for (const m of step.send) {
          await this.connection.send(fromHex(m));
          signal.throwIfAborted();
        }
        if (step.await_replies > 0) {
          await new Promise<void>((resolve, reject) => {
            onReply = () => {
              if (replies.length >= expected) resolve();
            };
            onReply();
            wait(step.timeout_ms, signal).then(resolve, reject);
          });
          onReply = () => undefined;
        }
        await wait(step.wait_ms, signal);
        if (step.done) {
          this.setState({ kind: 'ready', profile: step.profile ?? null });
          return;
        }
        session = step.session ?? undefined;
      }
    } catch (e) {
      if (signal.aborted) return;
      this.setState({ kind: 'failed', ...(isApiError(e) ? { message: e.message } : {}) });
    } finally {
      stopListening();
    }
  }

  private setState(state: DrumSetupState): void {
    if (state.kind === 'idle' && this._state.kind === 'idle') return;
    this._state = state;
    for (const cb of this.listeners) cb();
  }
}

/** Espera `ms`, ou rejeita assim que o preparo é cancelado. */
function wait(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const cancel = () => {
      clearTimeout(timer);
      reject(new Error('preparo cancelado'));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel);
      resolve();
    }, ms);
    signal.addEventListener('abort', cancel, { once: true });
  });
}

/** O preparo do app: um só, como a conexão. */
export const drumSetup = new DrumSetup();
