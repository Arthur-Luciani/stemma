import { makeRudiments } from '../../test/fixtures';
import { planAttempt } from '../schedule';
import type { SomAgendado, TipoDeSom } from '../types';
import {
  analisarCalibracao,
  DetectorMic,
  ErroCalibracaoMic,
  forcaEstimada,
  type BatidaMic,
  type PerfilMic,
} from './micDetector';
import { gravar, type Cena } from '../../test/micSim';

const TAXA = 48000;
const ATRASO = 550;

const rud = (n: number) => {
  const r = makeRudiments().find((x) => x.n === n);
  if (!r) throw new Error(`rudimento ${String(n)}`);
  return r;
};

/** A calibração: 8 tempos em silêncio (clique e os sons do rudimento) e 8 cliques para bater junto. */
function sonsDaCalibracao(t0: number, beat = 750): SomAgendado[] {
  const sons: SomAgendado[] = [];
  const meio: TipoDeSom[] = [
    'acento',
    'toque',
    'enfeite',
    'acento',
    'toque',
    'enfeite',
    'acento',
    'toque',
  ];
  for (let b = 0; b < 16; b++) {
    sons.push({ t: t0 + b * beat, tipo: b % 4 === 0 ? 'cliqueForte' : 'clique' });
    if (b < 8) sons.push({ t: t0 + (b + 0.5) * beat, tipo: meio[b] ?? 'toque' });
  }
  return sons;
}

/** A agenda de uma tentativa, em ms, com o primeiro tempo em `t0` ms. */
function sonsDaTentativa(n: number, bpm: number, bars: number, t0: number, clique = true) {
  const plan = planAttempt(rud(n), bpm, bars);
  const sons: SomAgendado[] = [];
  if (clique)
    for (const s of [...plan.countIn, ...plan.clicks])
      sons.push({ t: t0 + s.t * 1000, tipo: s.tipo });
  // O som do rudimento no compasso da contagem (preparo), como o motor toca.
  for (const s of plan.countInNotes)
    sons.push({ t: t0 + s.t * 1000, tipo: s.tipo, preparo: true as const });
  for (const s of plan.notes) sons.push({ t: t0 + s.t * 1000, tipo: s.tipo });
  return { plan, sons };
}

function detectar(
  x: Float32Array,
  sons: readonly SomAgendado[],
  perfil: PerfilMic,
  atrasoFixo = false,
) {
  const d = new DetectorMic({ taxa: TAXA, sons: () => sons, perfil, atrasoFixo });
  const out: BatidaMic[] = [];
  for (let i = 0; i < x.length; i += 1024) {
    out.push(...d.alimentar(i, x.subarray(i, Math.min(x.length, i + 1024))));
  }
  return { batidas: out, detector: d };
}

/** Calibra numa cena com as mesmas condições da tentativa. */
function calibrar(base: Partial<Cena> = {}): PerfilMic {
  const sons = sonsDaCalibracao(300);
  const toques = sons
    .filter((s, i) => i >= 0 && s.t >= 300 + 8 * 750)
    .map((s) => ({ t: s.t + 8, amp: 0.3 }));
  const x = gravar({ taxa: TAXA, atraso: ATRASO, sons, batidas: toques, duracao: 13_500, ...base });
  return analisarCalibracao(x, 0, TAXA, sons).perfil;
}

/** As batidas casadas com os instantes tocados (a até 10 ms), as que sobraram e os erros. */
function casar(batidas: readonly BatidaMic[], tocadas: readonly number[]) {
  const livres = new Set(batidas);
  const erros: number[] = [];
  for (const t of tocadas) {
    let melhor: BatidaMic | null = null;
    for (const b of livres)
      if (Math.abs(b.t - t) <= 10 && (!melhor || Math.abs(b.t - t) < Math.abs(melhor.t - t)))
        melhor = b;
    if (melhor) {
      livres.delete(melhor);
      erros.push(melhor.t - t);
    }
  }
  return { achadas: erros.length, extras: [...livres], erros };
}

describe('calibração do microfone (#298)', () => {
  it('mede o atraso pelo próprio clique, quanto cada som vaza e o volume de um toque', () => {
    const sons = sonsDaCalibracao(300);
    const toques = sons.filter((s) => s.t >= 300 + 8 * 750).map((s) => ({ t: s.t + 8, amp: 0.3 }));
    const x = gravar({ taxa: TAXA, atraso: ATRASO, sons, batidas: toques, duracao: 13_500 });
    const r = analisarCalibracao(x, 0, TAXA, sons);
    expect(Math.abs(r.perfil.latencia - ATRASO)).toBeLessThanOrEqual(1);
    expect(r.latencia.batidas).toBe(8);
    expect(r.toques).toBe(8);
    expect(r.perfil.toque).not.toBeNull();
    // O acento vaza mais que o toque e o enfeite, que é o mais fraco.
    expect(Math.max(...r.perfil.vazamento.acento)).toBeGreaterThan(
      Math.max(...r.perfil.vazamento.enfeite),
    );
  });

  it('com o relógio da gravação começando depois do zero', () => {
    const sons = sonsDaCalibracao(300).map((s) => ({ ...s, t: s.t + 10_000 }));
    const toques = sons.filter((s) => s.t >= 10_300 + 8 * 750).map((s) => ({ t: s.t, amp: 0.3 }));
    const cena = gravar({
      taxa: TAXA,
      atraso: ATRASO,
      sons: sons.map((s) => ({ ...s, t: s.t - 10_000 })),
      batidas: toques.map((b) => ({ ...b, t: b.t - 10_000 })),
      duracao: 13_500,
    });
    const r = analisarCalibracao(cena, 10 * TAXA, TAXA, sons);
    expect(Math.abs(r.perfil.latencia - ATRASO)).toBeLessThanOrEqual(1);
  });

  it('falha quando não ouve o clique', () => {
    const sons = sonsDaCalibracao(300);
    const x = gravar({
      taxa: TAXA,
      atraso: ATRASO,
      sons,
      batidas: [],
      ganhoApp: 0,
      duracao: 13_500,
    });
    expect(() => analisarCalibracao(x, 0, TAXA, sons)).toThrow(ErroCalibracaoMic);
  });

  it('falha quando a pessoa não bate junto', () => {
    const sons = sonsDaCalibracao(300);
    const x = gravar({ taxa: TAXA, atraso: ATRASO, sons, batidas: [], duracao: 13_500 });
    try {
      analisarCalibracao(x, 0, TAXA, sons);
      throw new Error('devia falhar');
    } catch (e) {
      expect(e).toBeInstanceOf(ErroCalibracaoMic);
      expect((e as ErroCalibracaoMic).motivo).toBe('batidas');
      expect((e as ErroCalibracaoMic).encontradas).toBe(0);
    }
  });
});

describe('detecção das batidas no pad (#298)', () => {
  const PARADIDDLE = 16;

  it.each([
    ['alto-falante de celular', true],
    ['alto-falante que reproduz tudo', false],
  ])('não conta o clique nem o som do rudimento como batida (%s)', (_, pequeno) => {
    const perfil = calibrar({ altoFalantePequeno: pequeno });
    const t0 = 300 + 4 * 750;
    const { sons } = sonsDaTentativa(PARADIDDLE, 80, 4, t0);
    const x = gravar({
      taxa: TAXA,
      atraso: ATRASO,
      sons,
      batidas: [],
      altoFalantePequeno: pequeno,
      duracao: t0 + 4 * 3000 + 1500,
    });
    const { batidas, detector } = detectar(x, sons, perfil);
    expect(batidas).toEqual([]);
    // O atraso foi medido de novo na contagem.
    expect(Math.abs((detector.latencia?.ms ?? 0) - ATRASO)).toBeLessThanOrEqual(1);
    expect(detector.latencia?.batidas).toBe(4);
  });

  it('com o volume de mídia mais alto que na calibração, ainda não ouve o próprio app', () => {
    const perfil = calibrar({ ganhoApp: 0.4 });
    const t0 = 300 + 4 * 750;
    const { sons } = sonsDaTentativa(PARADIDDLE, 80, 4, t0);
    const x = gravar({
      taxa: TAXA,
      atraso: ATRASO,
      sons,
      batidas: [],
      ganhoApp: 1.2,
      duracao: t0 + 12_000 + 1500,
    });
    const { batidas, detector } = detectar(x, sons, perfil);
    expect(detector.nivelClique ?? 0).toBeGreaterThan(perfil.clique + 8);
    expect(batidas).toEqual([]);
  });

  it.each([
    [60, 16],
    [100, 16],
    [140, 1], // Single Stroke Roll em semicolcheias a 140
  ])('acha cada batida tocada junto com o clique e o som do rudimento (%i BPM)', (bpm, n) => {
    const perfil = calibrar();
    const t0 = 300 + 4 * (60000 / bpm);
    const { plan, sons } = sonsDaTentativa(n, bpm, 4, t0);
    // A pessoa toca cada nota principal com um desvio de até ±12 ms.
    const tocadas = plan.mainTimes.map((s, i) => t0 + s * 1000 + ((i * 7) % 25) - 12);
    const acentos = new Set(
      plan.notes.filter((s) => s.tipo === 'acento').map((s) => Math.round(s.t * 1000)),
    );
    const batidas = plan.mainTimes.map((s, i) => ({
      t: tocadas[i] ?? 0,
      amp: acentos.has(Math.round(s * 1000)) ? 0.6 : 0.3,
    }));
    const x = gravar({
      taxa: TAXA,
      atraso: ATRASO,
      sons,
      batidas,
      duracao: t0 + plan.durationS * 1000 + 1500,
    });
    const r = casar(detectar(x, sons, perfil).batidas, tocadas);
    expect(r.achadas).toBe(tocadas.length);
    expect(r.extras).toEqual([]);
    for (const e of r.erros) expect(Math.abs(e)).toBeLessThanOrEqual(3);
  });

  it('mede o atraso mesmo com a contagem mais rápida que ele (200 BPM)', () => {
    const perfil = { ...calibrar(), latencia: 300 };
    const t0 = 300 + 4 * 300;
    const { sons } = sonsDaTentativa(PARADIDDLE, 200, 2, t0);
    const x = gravar({
      taxa: TAXA,
      atraso: ATRASO,
      sons,
      batidas: [],
      duracao: t0 + 2 * 1200 + 1500,
    });
    const { detector } = detectar(x, sons, perfil);
    expect(Math.abs((detector.latencia?.ms ?? 0) - ATRASO)).toBeLessThanOrEqual(1);
  });

  it.each([
    ['celular', ATRASO],
    ['computador', 60],
  ])('toca junto já no preparo e ainda mede o atraso na contagem (%s)', (_, atraso) => {
    const perfil = calibrar({ atraso });
    const bpm = 80;
    const t0 = 400 + 4 * (60000 / bpm);
    const { plan, sons } = sonsDaTentativa(20, bpm, 2, t0); // Flam: o enfeite antes do clique
    const notas = [...plan.countInNotes, ...plan.notes].filter((s) => s.tipo !== 'enfeite');
    const tocadas = notas.map((s, i) => t0 + s.t * 1000 + ((i * 5) % 13) - 6);
    const x = gravar({
      taxa: TAXA,
      atraso,
      sons,
      batidas: tocadas.map((t) => ({ t, amp: 0.35 })),
      duracao: t0 + plan.durationS * 1000 + 1500,
    });
    const { batidas, detector } = detectar(x, sons, perfil);
    expect(Math.abs((detector.latencia?.ms ?? 0) - atraso)).toBeLessThanOrEqual(1);
    expect(detector.latencia?.batidas).toBe(4);
    // As batidas da tentativa saem todas (as do preparo a análise descarta).
    const daTentativa = tocadas.filter((t) => t >= t0 - 50);
    const r = casar(
      batidas.filter((b) => b.t >= t0 - 50),
      daTentativa,
    );
    expect(r.achadas).toBe(daTentativa.length);
    expect(r.extras).toEqual([]);
  });

  it('com o Clique desligado usa o atraso da calibração', () => {
    const perfil = calibrar();
    const t0 = 300 + 4 * 750;
    const { plan, sons } = sonsDaTentativa(PARADIDDLE, 80, 2, t0, false);
    const tocadas = plan.mainTimes.map((s) => t0 + s * 1000);
    const x = gravar({
      taxa: TAXA,
      atraso: ATRASO,
      sons,
      batidas: tocadas.map((t) => ({ t, amp: 0.3 })),
      duracao: t0 + 6000 + 1500,
    });
    const { batidas, detector } = detectar(x, sons, perfil);
    expect(detector.latencia?.ms).toBe(perfil.latencia);
    const r = casar(batidas, tocadas);
    expect(r.achadas).toBe(tocadas.length);
    expect(r.extras).toEqual([]);
  });

  it.each([15, 20, 30])('separa o enfeite a %i ms da principal', (dist) => {
    const perfil = calibrar();
    const t0 = 300 + 4 * 750;
    const { plan, sons } = sonsDaTentativa(20, 60, 2, t0); // Flam
    const principais = plan.mainTimes.map((s) => t0 + s * 1000);
    const batidas = principais.flatMap((t) => [
      { t: t - dist, amp: 0.12 },
      { t, amp: 0.4 },
    ]);
    const x = gravar({ taxa: TAXA, atraso: ATRASO, sons, batidas, duracao: t0 + 8000 + 1500 });
    const r = casar(
      detectar(x, sons, perfil).batidas,
      batidas.map((b) => b.t),
    );
    expect(r.achadas).toBe(batidas.length);
    expect(r.extras).toEqual([]);
  });

  it('separa os dois enfeites do drag', () => {
    const perfil = calibrar();
    const t0 = 300 + 4 * 750;
    const { plan, sons } = sonsDaTentativa(31, 60, 2, t0); // Drag
    const principais = plan.mainTimes.map((s) => t0 + s * 1000);
    const batidas = principais.flatMap((t, i) =>
      i % 2 === 0
        ? [
            { t: t - 30, amp: 0.12 },
            { t: t - 15, amp: 0.12 },
            { t, amp: 0.4 },
          ]
        : [{ t, amp: 0.3 }],
    );
    const x = gravar({ taxa: TAXA, atraso: ATRASO, sons, batidas, duracao: t0 + 8000 + 1500 });
    const r = casar(
      detectar(x, sons, perfil).batidas,
      batidas.map((b) => b.t),
    );
    expect(r.achadas).toBe(batidas.length);
    expect(r.extras).toEqual([]);
  });

  it('a força estimada separa o acento do toque', () => {
    const perfil = calibrar();
    expect(perfil.toque).not.toBeNull();
    const toque = perfil.toque ?? 0;
    const t0 = 300 + 4 * 750;
    const { plan, sons } = sonsDaTentativa(PARADIDDLE, 80, 2, t0);
    const acentos = new Set(
      plan.notes.filter((s) => s.tipo === 'acento').map((s) => Math.round(s.t * 1000)),
    );
    const batidas = plan.mainTimes.map((s) => ({
      t: t0 + s * 1000,
      amp: acentos.has(Math.round(s * 1000)) ? 0.75 : 0.3,
    }));
    const x = gravar({ taxa: TAXA, atraso: ATRASO, sons, batidas, duracao: t0 + 6000 + 1500 });
    const achadas = detectar(x, sons, perfil).batidas;
    expect(achadas).toHaveLength(batidas.length);
    achadas.forEach((b, i) => {
      const f = forcaEstimada(b.db, toque);
      if ((batidas[i]?.amp ?? 0) > 0.5) expect(f).toBeGreaterThanOrEqual(0.66);
      else expect(f).toBeLessThan(0.66);
    });
  });
});
