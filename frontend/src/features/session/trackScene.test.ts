import { PANEL_COUNT, PANEL_LED, ledColor, ledGray } from '../../ui/ledGrid';
import { AREA, DEFAULT_PALETTE as P, FAIL_FINAL, blockOf } from '../../ui/panelFrames';
import { panelOf, solidCover, solidPanel } from '../../test/fixtures';
import { waveColumns } from '../../ui/waveGrid';
import {
  ENTER_MS,
  REPAIR_MS,
  RESOLVE_MS,
  SWAP_MS,
  TrackScene,
  shapeFor,
  type SceneData,
} from './trackScene';

const COVER_A = solidCover(200, 60, 40);
const PANEL_A = solidPanel(200, 60, 40);
const COVER_B = solidCover(20, 60, 200);
const PANEL_B = solidPanel(20, 60, 200);

const data = (over: Partial<SceneData>): SceneData => ({
  phase: 'queued',
  progress: 0,
  failAt: 'separating',
  position: 2,
  seed: 'sessao',
  cover: COVER_A,
  panel: PANEL_A,
  panelFailed: false,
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
    expect(same).toBeGreaterThan(PANEL_COUNT * 0.8);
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
    // O defeito da falha é um bloco de 3×3 LEDs, não um LED só.
    expect(s.panelFrame().filter((c) => c === P.red)).toHaveLength(AREA);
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
    expect(frames.at(-1)?.filter((c) => c === P.red)).toHaveLength(AREA);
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

const PHASES = [
  'queued',
  'connecting',
  'downloading',
  'cover',
  'separating',
  'ready',
  'failed',
  'cancelled',
] as const;

describe('capa grande em 48×48 (#146)', () => {
  it('toda fase desenha os 2304 LEDs (ao vivo e aberta direto), com e sem capa', () => {
    for (const still of [false, true])
      for (const phase of PHASES)
        for (const cover of [{}, { cover: null, panel: null }]) {
          const { s } = scene(still);
          s.update(data({ phase, progress: 50, ...cover }));
          advance(3000);
          expect(s.panelFrame(), `${phase} ${String(still)}`).toHaveLength(PANEL_COUNT);
        }
  });

  it('as passagens (entrada, resolve, conserto e fade) misturam quadros da mesma grade', () => {
    const lengths = (still: boolean, steps: readonly [Partial<SceneData>, Partial<SceneData>]) => {
      const { s } = scene(still);
      s.update(data(steps[0]));
      s.update(data(steps[1]));
      const out: number[] = [];
      for (let i = 0; i < 20; i++) {
        advance(100);
        out.push(s.panelFrame().length);
      }
      return out;
    };
    const queued = { phase: 'queued' } as const;
    const connecting = { phase: 'connecting' } as const;
    const cover = { phase: 'cover', progress: 100 } as const;
    const separating = { phase: 'separating', progress: 30 } as const;
    const failed = { phase: 'failed', progress: 30 } as const;
    for (const still of [false, true])
      for (const pair of [
        [queued, connecting],
        [cover, separating],
        [failed, separating],
        [failed, queued],
      ] as const)
        expect(new Set(lengths(still, pair))).toEqual(new Set([PANEL_COUNT]));
    // A duração das passagens é a do painel Impresso.
    expect([ENTER_MS, RESOLVE_MS, REPAIR_MS]).toEqual([1500, 1600, 600]);
  });

  it('a ordem do acender é estável: a mesma capa acende os mesmos LEDs, em qualquer cena', () => {
    const lit = (cover: string, panel = PANEL_A) => {
      const { s } = scene(true);
      s.update(data({ phase: 'separating', progress: 40, cover, panel }));
      const frame = s.panelFrame();
      const gray = ledGray(200, 60, 40);
      return frame.flatMap((c, i) => (c[0] === gray[0] ? [] : [i]));
    };
    const a = lit(COVER_A);
    expect(a).toHaveLength(Math.round(PANEL_COUNT * 0.4));
    expect(lit(COVER_A)).toEqual(a);
    // Outra capa (outra semente), outra ordem.
    expect(lit(solidCover(201, 60, 40), solidPanel(200, 60, 40))).not.toEqual(a);
  });

  it('mais progresso só acende mais LEDs (os que acenderam continuam acesos)', () => {
    const { s } = scene(true);
    s.update(data({ phase: 'separating', progress: 20 }));
    const color = ledColor(200, 60, 40, PANEL_LED);
    const on = () => s.panelFrame().flatMap((c, i) => (c[0] === color[0] ? [i] : []));
    const early = on();
    s.update(data({ phase: 'separating', progress: 70 }));
    const later = on();
    expect(later.length).toBeGreaterThan(early.length);
    expect(early.every((led) => later.includes(led))).toBe(true);
  });

  it('troca de capa no meio do job: segura a atual até a nova chegar e troca sem piscar', () => {
    const { s } = scene();
    s.update(data({ phase: 'separating', progress: 60 }));
    advance(3000);
    const before = s.panelFrame();
    // A capa nova foi escolhida, mas o painel dela ainda está a caminho: nada muda na tela.
    s.update(data({ phase: 'separating', progress: 60, cover: COVER_B, panel: null }));
    expect(s.panelFrame()).toEqual(before);
    advance(500);
    expect(s.panelFrame()).toEqual(before);
    // O painel novo chega: o primeiro quadro ainda é o de antes, e o fim é o da capa nova.
    s.update(data({ phase: 'separating', progress: 60, cover: COVER_B, panel: PANEL_B }));
    expect(s.panelFrame()).toEqual(before);
    const target = Array.from({ length: SWAP_MS / 30 + 2 }, () => {
      advance(30);
      return s.panelFrame();
    });
    const end = target.at(-1) ?? [];
    expect(end).not.toEqual(before);
    // Sem piscar: nenhum LED sai do intervalo entre a cor de antes e a de depois, em canal nenhum.
    for (const frame of target)
      frame.forEach((c, i) => {
        for (let k = 0; k < 3; k++) {
          const lo = Math.min(before[i]?.[k] ?? 0, end[i]?.[k] ?? 0);
          const hi = Math.max(before[i]?.[k] ?? 0, end[i]?.[k] ?? 0);
          expect(c[k]).toBeGreaterThanOrEqual(lo - 1e-6);
          expect(c[k]).toBeLessThanOrEqual(hi + 1e-6);
        }
      });
    // E ele assenta: o relógio da troca para.
    advance(1000);
    expect(s.running).toBe(true);
    expect(end.some((c) => c[2] > c[0])).toBe(true);
  });

  it('o painel que chega depois do começo da separação entra num fade, sem corte seco', () => {
    const { s } = scene();
    s.update(data({ phase: 'separating', progress: 50, cover: COVER_A, panel: null }));
    advance(3000);
    // Sem painel nem capa antiga para segurar, o ícone em blocos faz o papel dele (não o sinal).
    const signal = s.panelFrame();
    const icon = ledColor(200, 60, 40, PANEL_LED);
    expect(signal.some((c) => c[0] === icon[0] && c[1] === icon[1] && c[2] === icon[2])).toBe(true);
    s.update(data({ phase: 'separating', progress: 50, cover: COVER_A, panel: PANEL_A }));
    expect(s.panelFrame()).toEqual(signal);
    advance(SWAP_MS + 60);
    const lit = ledColor(200, 60, 40, PANEL_LED);
    expect(s.panelFrame().filter((c) => c[0] === lit[0]).length).toBe(PANEL_COUNT / 2);
  });

  it('"reduzir movimento": a capa trocada entra direto e a cena fica parada', () => {
    const { s } = scene(true);
    s.update(data({ phase: 'ready', progress: 100 }));
    s.update(data({ phase: 'ready', progress: 100, cover: COVER_B, panel: PANEL_B }));
    const color = ledColor(20, 60, 200, PANEL_LED);
    expect(s.panelFrame().every((c) => c[2] === color[2])).toBe(true);
    expect(s.running).toBe(false);
  });

  it('a pronta ao vivo termina parada; a capa trocada depois dela também assenta', () => {
    const { s } = scene();
    s.update(data({ phase: 'ready', progress: 100 }));
    s.update(data({ phase: 'ready', progress: 100, cover: COVER_B, panel: PANEL_B }));
    expect(s.running).toBe(true);
    advance(SWAP_MS + 200);
    expect(s.running).toBe(false);
  });

  it('capa sai (reprocessada sem capa): o painel volta ao sinal, sem ficar com a antiga', () => {
    const { s } = scene(true);
    s.update(data({ phase: 'separating', progress: 50 }));
    s.update(data({ phase: 'separating', progress: 50, cover: null, panel: null }));
    const color = ledColor(200, 60, 40, PANEL_LED);
    expect(s.panelFrame().some((c) => c[0] === color[0])).toBe(false);
  });

  it('a capa larga (60×34) vira o quadrado do meio em 48×48, sem as sobras dos lados', () => {
    const wide = panelOf((x) => (x < 13 || x > 46 ? [255, 0, 0] : [0, 160, 0]), 60, 34);
    const { s } = scene(true);
    s.update(data({ phase: 'ready', progress: 100, panel: wide }));
    const frame = s.panelFrame();
    expect(frame).toHaveLength(PANEL_COUNT);
    expect(frame.some((c) => c[0] > c[1])).toBe(false);
    expect(frame.every((c) => c[1] > 0)).toBe(true);
  });

  it('sem o painel (falhou ao carregar), cai no ícone 16×16 em blocos de 3×3', () => {
    const { s } = scene(true);
    s.update(data({ phase: 'ready', progress: 100, panel: null, panelFailed: true }));
    const frame = s.panelFrame();
    const color = ledColor(200, 60, 40, PANEL_LED);
    expect(frame.every((c) => c[0] === color[0])).toBe(true);
    expect(frame).toHaveLength(PANEL_COUNT);
  });

  it('o vermelho da falha fica no bloco do último LED aceso (ou da linha de cima, no download)', () => {
    const red = (failAt: SceneData['failAt'], progress: number) => {
      const { s } = scene(true);
      s.update(data({ phase: 'failed', failAt, progress }));
      return s.panelFrame().flatMap((c, i) => (c === P.red ? [i] : []));
    };
    const separating = red('separating', 40);
    expect(separating).toHaveLength(AREA);
    expect(new Set(separating.map(blockOf)).size).toBe(1);
    const downloading = red('downloading', 50);
    expect(downloading).toHaveLength(AREA);
    const row16 = Math.floor((downloading[0] ?? 0) / 48 / 3);
    // 50% do download = 8 linhas de blocos acesas: o defeito está na de cima delas.
    expect(row16).toBe(8);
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
