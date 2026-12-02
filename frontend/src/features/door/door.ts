import type { CoverPanel } from '../../api/endpoints';
import type { Session } from '../../api/types';
import { player } from '../../audio/player';
import { REDUCED_MOTION_QUERY } from '../../ui/useMediaQuery';

/** Retângulo de onde a porta parte (o ícone de LED da linha), em px da janela. */
export interface DoorRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface DoorScene {
  /** Muda a cada abertura: a camada recomeça do zero mesmo para a mesma música. */
  id: number;
  session: Pick<Session, 'id' | 'title' | 'artist' | 'cover'>;
  from: DoorRect;
  /**
   * O painel grande, fixo desde o toque (ou `null`: a porta inteira usa o ícone 16×16). Não muda
   * no meio da cena: um painel largo chegando depois trocaria a forma do painel no ar.
   */
  panel: CoverPanel | null;
  /** `skip`: tocou na capa (ou Esc), vai direto para o pouso. */
  phase: 'open' | 'skip';
  /** Navega para a música (a camada chama quando o fundo já cobriu a Biblioteca). */
  go: () => void;
}

/**
 * A porta (#68, ADR 0024): abrir uma música pronta. Store fora do React, como o `player`: a
 * linha da Biblioteca chama `open` no toque e a navegação segue normal; a `DoorLayer` (na casca)
 * desenha a cena por cima, enquanto o mixer monta e carrega por baixo.
 */
class Door {
  private scene: DoorScene | null = null;
  private next = 0;
  private readonly listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly getSnapshot = (): DoorScene | null => this.scene;

  /**
   * Só a música pronta que não está no player abre pela porta. A que já toca abre com a
   * barrinha se expandindo; processando, falhou, rascunho ou sem capa em LED, direto. Com
   * "reduzir movimento", nunca. Devolve se abriu.
   */
  open(
    session: Pick<Session, 'id' | 'title' | 'artist' | 'cover' | 'state'>,
    from: Element,
    go: () => void,
    panel: CoverPanel | null = null,
  ) {
    if (!shouldOpen(session)) return false;
    const rect = from.getBoundingClientRect();
    this.next += 1;
    this.set({
      id: this.next,
      session: {
        id: session.id,
        title: session.title,
        artist: session.artist,
        cover: session.cover,
      },
      from: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
      panel,
      phase: 'open',
      go,
    });
    return true;
  }

  /** A música aberta agora pela porta (a View Transition dela não anima nada). */
  opening(sessionId: string): boolean {
    return this.scene?.session.id === sessionId;
  }

  skip() {
    if (this.scene && this.scene.phase === 'open') this.set({ ...this.scene, phase: 'skip' });
  }

  close() {
    if (this.scene) this.set(null);
  }

  private set(scene: DoorScene | null) {
    this.scene = scene;
    this.listeners.forEach((listener) => {
      listener();
    });
  }
}

export function shouldOpen(session: Pick<Session, 'id' | 'state' | 'cover'>): boolean {
  if (session.state !== 'ready') return false;
  // Sem capa em LED (música de antes da #80, sem o `covers`): não há painel para crescer.
  if (!session.cover) return false;
  if (player.getSnapshot().sessionId === session.id) return false;
  return !window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

export const door = new Door();
