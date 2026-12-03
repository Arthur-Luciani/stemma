import { LED_COUNT } from '../../ui/ledGrid';
import { DEFAULT_PALETTE as P, FAIL_FINAL } from '../../ui/panelFrames';
import { solidCover } from '../../test/fixtures';
import { waveColumns } from '../../ui/waveGrid';
import { ENTER_MS, TrackScene, shapeFor, type SceneData } from './trackScene';

const data = (over: Partial<SceneData>): SceneData => ({
  phase: 'queued',
  progress: 0,
  failAt: 'separating',
  position: 2,
  seed: 'sessao',
  cover: solidCover(200, 60, 40),
  energy: null,
  stems: null,
  ...over,
});

let now = 0;
const scenes: TrackScene[] = [];
function scene(still = false) {
  const s = new TrackScene({ now: () => now, still });
  scenes.push(s);
  s.start();
  const pct = document.createElement('span');
  s.setPercent(pct);
  return { s, pct };
}
const advance = (ms: number) => {
  now += ms;
  vi.advanceTimersByTime(ms);
};

beforeEach(() => {
  now = 0;
  vi.useFakeTimers();
});
afterEach(() => {
  scenes.splice(0).forEach((s) => {
    s.stop();
  });
  vi.useRealTimers();
});

describe('cena do acompanhamento', () => {
  it('"reduzir movimento": nada anima (sem relógio) em nenhuma fase', () => {
    const { s } = scene(true);
    for (const phase of [
      'queued',
      'connecting',
      'cover',
      'separating',
      'failed',
      'cancelled',
    ] as const) {
      s.update(data({ phase, progress: 50 }));
      advance(1000);
      expect(s.running).toBe(false);
    }
  });

  it('a fila anima; a pronta para', () => {
    const { s } = scene();
    s.update(data({ phase: 'queued' }));
    expect(s.running).toBe(true);
    s.update(data({ phase: 'ready', progress: 100 }));
    advance(2000);
    expect(s.running).toBe(false);
  });

  it('o download não pula: 0 → 100% vira ~1,2 s, e a % segue o mostrado', () => {
    const { s, pct } = scene();
    s.update(data({ phase: 'downloading', progress: 1 }));
    s.update(data({ phase: 'downloading', progress: 100 }));
    advance(100);
    const first = parseInt(pct.textContent, 10);
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThanOrEqual(10);
    advance(500);
    expect(parseInt(pct.textContent, 10)).toBeLessThan(100);
    advance(800);
    expect(pct.textContent).toBe('100%');
  });

  it('fila → baixando: sem corte seco (o painel troca aos poucos)', () => {
    const { s } = scene();
    s.update(data({ phase: 'queued', position: 1 }));
    const before = s.panelFrame();
    s.update(data({ phase: 'connecting' }));
    const start = s.panelFrame();
    // No começo da passagem ainda é (quase) o sequenciador.
    const same = start.filter((c, i) => JSON.stringify(c) === JSON.stringify(before[i])).length;
    expect(same).toBeGreaterThan(LED_COUNT * 0.8);
    advance(ENTER_MS / 2);
    const mid = s.panelFrame();
    advance(ENTER_MS);
    const end = s.panelFrame();
    expect(mid).not.toEqual(end);
  });

  it('baixando → separando: a % da separação só anda depois da passagem', () => {
    const { s, pct } = scene();
    s.update(data({ phase: 'cover', progress: 100 }));
    s.update(data({ phase: 'separating', progress: 20 }));
    advance(800);
    expect(pct.textContent).toBe('0%');
    advance(2500);
    expect(pct.textContent).toBe('20%');
  });

  it('aberta já com falha: o estado final direto (o defeito vermelho), sem replay', () => {
    const { s } = scene();
    s.update(data({ phase: 'failed', progress: 40 }));
    expect(s.panelFrame().filter((c) => c === P.red)).toHaveLength(1);
    expect(s.percent()).toBe('40%');
  });

  it('falha ao vivo: o defeito pisca antes de assentar', () => {
    const { s } = scene();
    s.update(data({ phase: 'separating', progress: 40 }));
    s.update(data({ phase: 'failed', progress: 40 }));
    const frames = Array.from({ length: FAIL_FINAL + 2 }, () => {
      advance(100);
      return s.panelFrame();
    });
    expect(frames.some((f) => f.some((c) => c === P.dead))).toBe(true);
    expect(frames.at(-1)?.filter((c) => c === P.red)).toHaveLength(1);
  });

  it('cancelada ao vivo: a % conta até 0', () => {
    const { s, pct } = scene();
    s.update(data({ phase: 'separating', progress: 40 }));
    s.update(data({ phase: 'cancelled', progress: 40 }));
    advance(100);
    expect(parseInt(pct.textContent, 10)).toBeGreaterThan(0);
    advance(1000);
    expect(pct.textContent).toBe('0%');
    advance(2000);
    expect(s.running).toBe(false);
  });

  it('aba em segundo plano: pausa; ao voltar, o estado atual sem replay', () => {
    const { s, pct } = scene();
    s.update(data({ phase: 'downloading', progress: 1 }));
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(s.running).toBe(false);
    s.update(data({ phase: 'downloading', progress: 80 }));
    expect(s.running).toBe(false);
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(pct.textContent).toBe('80%');
    expect(s.running).toBe(true);
  });
});

describe('forma da fita na pronta (#129 PR 4)', () => {
  const energy = [0.9, 0.1, 0.9, 0.1];
  const all = {
    vocals: [0.2, 0.6, 0.3, 0.1],
    drums: [0.5, 0.5, 0.2, 0.4],
    bass: [0.3, 0.2, 0.6, 0.2],
    other: [0.1, 0.4, 0.2, 0.5],
  };

  it('com os 4 stems, é a forma da onda do visor (sem a energia de origem)', () => {
    expect(shapeFor({ phase: 'ready', energy, stems: all }, 4, 8)).toEqual(
      waveColumns({ mode: 'stack', peaks: all }, 4, 8),
    );
  });

  it('com só parte dos stems, segue a energia (a forma não pula quando o resto chega)', () => {
    const partial = { vocals: all.vocals, drums: all.drums };
    expect(shapeFor({ phase: 'ready', energy, stems: partial }, 4, 8)).toEqual(
      waveColumns({ mode: 'stack', peaks: partial, energy }, 4, 8),
    );
  });
});
