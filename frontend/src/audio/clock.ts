/**
 * Relógio mestre do AudioEngine: posição (s) ancorada num relógio monotônico (o
 * `AudioContext.currentTime`). Play, pausa e seek reancoram; ler a posição não custa nada,
 * por isso o playhead (rAF) lê daqui e não dos `<audio>`.
 *
 * `rate` é a velocidade de treino (#212): a posição da música anda `rate` segundos por segundo
 * de relógio. Mudar a taxa reancora na hora, para a posição não dar salto.
 */
export class MasterClock {
  private anchorTime = 0;
  private anchorPosition = 0;
  private _running = false;
  private _rate = 1;

  constructor(private readonly now: () => number) {}

  get running(): boolean {
    return this._running;
  }

  get rate(): number {
    return this._rate;
  }

  get position(): number {
    if (!this._running) return this.anchorPosition;
    return this.anchorPosition + (this.now() - this.anchorTime) * this._rate;
  }

  start(position = this.position): void {
    this.anchor(position);
    this._running = true;
  }

  stop(): void {
    this.anchor(this.position);
    this._running = false;
  }

  /** Move a posição sem mudar se está rodando. */
  seek(position: number): void {
    this.anchor(position);
  }

  /** Muda a velocidade sem mexer na posição atual. */
  setRate(rate: number): void {
    this.anchor(this.position);
    this._rate = rate;
  }

  private anchor(position: number): void {
    this.anchorPosition = position;
    this.anchorTime = this.now();
  }
}
