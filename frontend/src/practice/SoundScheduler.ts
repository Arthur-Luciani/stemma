import type { PracticePlan, PlannedSound } from '../api/types';
import { COUNT_IN_BEATS, positionAt, type AttemptGrid, type AttemptPosition } from './schedule';
import type { WakeTimer } from './wakeTimer';

/**
 * Toca a sequência do PC na hora, por uma saída, e diz onde ela está (#333, ADR 0040). A folha
 * acende pelo que ele diz. Não monta a grade, não corrige atraso e não ouve as batidas. Fica fora do
 * React e nunca usa `requestAnimationFrame`, que para com a tela apagada.
 */

/** Folga entre começar e o primeiro clique da contagem (ms). */
export const START_LEAD_MS = 120;
/** Intervalo máximo entre duas olhadas no relógio (ms). */
const MAX_WAIT_MS = 25;
/**
 * Mais que isto sem despertar (ms) é a página congelada, como quando a pessoa troca de app: na prova
 * #324 ela parou por 32 s, e o que estava na fila saiu todo junto. A tentativa acaba onde parou.
 */
const FROZEN_MS = 1000;

/** Um som na hora de sair. */
export interface DueSound {
  /** A posição na lista do plano: é por ela que o bruto cita o som. */
  i: number;
  /** ms, no relógio da saída. */
  at: number;
  sound: PlannedSound;
}

/** Por onde os sons saem. Cada saída tem o seu relógio. */
export interface SoundOutput {
  /** Quanto antes da hora ela recebe cada som (ms). */
  readonly lookaheadMs: number;
  /** Um som atrasado mais que isto não toca mais (ms): no lugar errado ele atrapalha. */
  readonly maxLateMs: number;
  /** Agora, no relógio em que os sons são agendados (ms). */
  now(): number;
  /** O instante, no mesmo relógio, do som que se ouve agora. */
  heard(): number;
  /** Toca os sons. Com uma promessa, não recebe outros até ela resolver (nunca rejeita). */
  play(sounds: readonly DueSound[]): Promise<void> | undefined;
  /** Tira os cliques que já recebeu e ainda não soaram. */
  cutClicks(): void;
}

export interface SoundSchedulerOptions {
  plan: PracticePlan;
  grid: AttemptGrid;
  output: SoundOutput;
  timer: WakeTimer;
  /** O relógio de `performance.now()` (ms). */
  now: () => number;
  click: boolean;
  onPosition: (position: AttemptPosition) => void;
  /** Acabou, com os ms tocados desde o primeiro tempo. `whole`: chegou ao fim do último compasso. */
  onEnd: (playedMs: number, whole: boolean) => void;
}

export class SoundScheduler {
  /** O primeiro tempo depois da contagem, no relógio da saída (ms). */
  readonly t0: number;
  private readonly options: SoundSchedulerOptions;
  private click: boolean;
  private next = 0;
  /** A saída ainda está com o que recebeu por último. */
  private busy = false;
  private stopped = false;
  /** ms desde o primeiro tempo do que se ouve: nunca volta (a leitura do relógio oscila). */
  private position = -Infinity;
  private lastTick: number;

  constructor(options: SoundSchedulerOptions) {
    this.options = options;
    this.click = options.click;
    this.t0 = options.output.now() + START_LEAD_MS + COUNT_IN_BEATS * options.grid.beatMs;
    this.lastTick = options.now();
  }

  /** ms desde o primeiro tempo, pelo que se ouve agora (negativo na contagem). */
  get elapsedMs(): number {
    this.position = Math.max(this.position, this.options.output.heard() - this.t0);
    return this.position;
  }

  start(): void {
    this.tick();
  }

  stop(): void {
    this.stopped = true;
    this.options.timer.cancel();
  }

  /** Liga e desliga o clique; o som do rudimento continua. */
  setClick(on: boolean): void {
    this.click = on;
    if (!on) this.options.output.cutClicks();
  }

  private tick = (): void => {
    if (this.stopped) return;
    const { grid, timer, now, onPosition, onEnd } = this.options;
    const since = now() - this.lastTick;
    this.lastTick += since;
    if (since > FROZEN_MS) {
      this.stop();
      onEnd(this.position, false);
      return;
    }
    this.playDue();
    const elapsed = this.elapsedMs;
    const position = positionAt(grid, elapsed);
    if (position.phase === 'end') {
      this.stop();
      onEnd(grid.durationMs, true);
      return;
    }
    onPosition(position);
    // Quem escuta pode ter parado a tentativa. O TypeScript não vê que `stopped` muda ali.
    if (this.isStopped()) return;
    timer.wake(this.waitMs(position, elapsed), this.tick);
  };

  private isStopped(): boolean {
    return this.stopped;
  }

  private playDue(): void {
    if (this.busy) return;
    const { plan, output } = this.options;
    const now = output.now();
    const due: DueSound[] = [];
    for (; this.next < plan.sounds.length; this.next++) {
      const i = this.next;
      const sound = plan.sounds[i];
      if (!sound) break;
      const at = this.t0 + sound.t_ms;
      if (at > now + output.lookaheadMs) break;
      // O plano traz os cliques sempre: com o Clique desligado, é aqui que eles são pulados.
      if (sound.kind === 'click' && !this.click) continue;
      if (at < now - output.maxLateMs) continue;
      due.push({ i, at, sound });
    }
    if (due.length === 0) return;
    const playing = output.play(due);
    if (!playing) return;
    this.busy = true;
    void playing.then(() => {
      this.busy = false;
      this.tick();
    });
  }

  /** Até o próximo som ou a próxima casa da folha, o que vier antes. */
  private waitMs(position: AttemptPosition, elapsed: number): number {
    const { plan, grid, output } = this.options;
    const nextCell =
      position.phase === 'count'
        ? (position.countBeat + 1 - COUNT_IN_BEATS) * grid.beatMs
        : (position.slot + 1) * grid.slotMs;
    let wait = nextCell - elapsed;
    const next = this.busy ? undefined : plan.sounds[this.next];
    if (next) wait = Math.min(wait, this.t0 + next.t_ms - output.lookaheadMs - output.now());
    // Para cima: os temporizadores contam em ms inteiros, e acordar antes da hora não adianta.
    return Math.min(MAX_WAIT_MS, Math.max(1, Math.ceil(wait)));
  }
}
