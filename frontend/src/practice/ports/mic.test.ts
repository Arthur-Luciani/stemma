import { FakeMediaStream } from '../../test/mic';
import type { AgendaDeSom, Batida, SomAgendado } from '../types';
import { MEDE_MICROFONE, planoDoMicrofone, PortaMicrofone, type AmbienteMic } from './mic';
import { ErroCalibracaoMic, type PerfilMic } from './micDetector';
import { gravar } from '../../test/micSim';

const TAXA = 48000;
const ATRASO = 550;

/** Um ambiente falso: o teste entrega o áudio "gravado" em pedaços de 1024 amostras. */
function ambiente(opts: { deny?: boolean } = {}) {
  let entregar: ((frame0: number, d: Float32Array) => void) | null = null;
  const streams: FakeMediaStream[] = [];
  const amb: AmbienteMic = {
    getUserMedia: () => {
      if (opts.deny) {
        return Promise.reject(Object.assign(new Error('não'), { name: 'NotAllowedError' }));
      }
      const s = new FakeMediaStream();
      streams.push(s);
      return Promise.resolve(s as unknown as MediaStream);
    },
    gravar: (_ctx, _stream, aoReceber) => {
      entregar = aoReceber;
      return Promise.resolve(() => {
        entregar = null;
      });
    },
  };
  const tocar = (x: Float32Array) => {
    for (let i = 0; i < x.length; i += 1024) entregar?.(i, x.subarray(i, i + 1024));
  };
  return { amb, tocar, streams, ligado: () => entregar !== null };
}

const ctx = { sampleRate: TAXA } as unknown as AudioContext;

/** Os sons da calibração como a `Calibration` os agenda (relógio em ms, a partir de `t0`). */
function agendaDaCalibracao(t0: number): SomAgendado[] {
  const plano = planoDoMicrofone();
  const beat = 60000 / plano.bpm;
  return plano.passos.map((p) => ({ t: t0 + p.batida * beat, tipo: p.tipo }));
}

async function calibrada(amb: AmbienteMic, tocar: (x: Float32Array) => void) {
  const porta = new PortaMicrofone(() => amb);
  const sons = agendaDaCalibracao(600);
  const toques = sons.filter((s) => s.t >= 600 + 8 * 750).map((s) => ({ t: s.t + 5, amp: 0.3 }));
  await porta.iniciar(ctx, { sons });
  tocar(gravar({ taxa: TAXA, atraso: ATRASO, sons, batidas: toques, duracao: 14_000 }));
  const lat = await porta.calibrar({ sons });
  porta.parar();
  return { porta, lat };
}

describe('porta do microfone (#298)', () => {
  it('declara que mede o tempo e estima o acento, sem onde bateu nem mão', () => {
    expect(MEDE_MICROFONE).toEqual({
      tempo: 'medido',
      acento: 'estimado',
      ondeBateu: false,
      mao: false,
    });
  });

  it('pede o microfone sem o processamento de voz, e fechar desliga', async () => {
    const { amb, streams } = ambiente();
    const porta = new PortaMicrofone(() => amb);
    expect(porta.estado.tipo).toBe('fechado');
    await porta.abrir();
    expect(porta.estado.tipo).toBe('pronto');
    porta.fechar();
    expect(streams[0]?.tracks[0]?.stopped).toBe(true);
    expect(porta.estado.tipo).toBe('fechado');
  });

  it('microfone negado vira estado, sem gravar', async () => {
    const { amb, ligado } = ambiente({ deny: true });
    const porta = new PortaMicrofone(() => amb);
    await porta.iniciar(ctx, { sons: [] });
    expect(porta.estado.tipo).toBe('negado');
    expect(ligado()).toBe(false);
  });

  it('sem navegador com microfone, sem suporte', () => {
    const porta = new PortaMicrofone(() => ({ gravar: () => Promise.resolve(() => undefined) }));
    expect(porta.estado.tipo).toBe('sem-suporte');
  });

  it('calibra pelo próprio clique e guarda o perfil na porta', async () => {
    const { amb, tocar } = ambiente();
    const { porta, lat } = await calibrada(amb, tocar);
    expect(Math.abs(lat.ms - ATRASO)).toBeLessThanOrEqual(1);
    expect(porta.perfil?.toque).not.toBeNull();
  });

  it('a calibração sem áudio falha dizendo que não ouviu o clique', async () => {
    const { amb } = ambiente();
    const porta = new PortaMicrofone(() => amb);
    await porta.iniciar(ctx, { sons: agendaDaCalibracao(600) });
    await expect(porta.calibrar({ sons: agendaDaCalibracao(600) })).rejects.toBeInstanceOf(
      ErroCalibracaoMic,
    );
  });

  it('sem calibração não mede nada (ouviria o próprio app)', async () => {
    const { amb, tocar } = ambiente();
    const porta = new PortaMicrofone(() => amb);
    const batidas: Batida[] = [];
    porta.aoBater((b) => batidas.push(b));
    const sons: SomAgendado[] = [{ t: 1000, tipo: 'acento' }];
    await porta.iniciar(ctx, { sons });
    tocar(
      gravar({ taxa: TAXA, atraso: ATRASO, sons, batidas: [{ t: 1000, amp: 0.4 }], duracao: 3000 }),
    );
    expect(batidas).toEqual([]);
    expect(porta.latencia).toBeNull();
  });

  it('calibrada: manda as batidas sem o atraso, com a força estimada, e drena as últimas', async () => {
    const { amb, tocar } = ambiente();
    const { porta } = await calibrada(amb, tocar);
    const perfil = porta.perfil as PerfilMic;
    const t0 = 600 + 4 * 750;
    const sons: SomAgendado[] = [];
    for (let k = 0; k < 4; k++) sons.push({ t: 600 + k * 750, tipo: k ? 'clique' : 'cliqueForte' });
    const tocadas: number[] = [];
    for (let k = 0; k < 8; k++) {
      const t = t0 + k * 375;
      sons.push({ t, tipo: k % 4 === 0 ? 'acento' : 'toque' });
      tocadas.push(t + 3);
    }
    const agenda: AgendaDeSom = { sons };
    const batidas: Batida[] = [];
    const parar = porta.aoBater((b) => batidas.push(b));
    await porta.iniciar(ctx, agenda);
    const fim = t0 + 8 * 375;
    const drenada = porta.drenar(fim);
    tocar(
      gravar({
        taxa: TAXA,
        atraso: ATRASO,
        sons,
        batidas: tocadas.map((t, k) => ({ t, amp: k % 4 === 0 ? 0.7 : 0.3 })),
        duracao: fim + ATRASO + 800,
      }),
    );
    await drenada;
    parar();
    expect(batidas).toHaveLength(8);
    batidas.forEach((b, k) => {
      expect(b.origem).toBe('microfone');
      expect(Math.abs(b.t - (tocadas[k] ?? 0))).toBeLessThanOrEqual(3);
      expect(b.forca).toBeDefined();
      expect(b.peca).toBeUndefined();
      expect(b.zona).toBeUndefined();
      if (k % 4 === 0) expect(b.forca ?? 0).toBeGreaterThanOrEqual(0.66);
      else expect(b.forca ?? 1).toBeLessThan(0.66);
    });
    expect(porta.latencia?.ms).toBeCloseTo(perfil.latencia, -1);
  });

  it('drenar sem detector resolve na hora', async () => {
    const { amb } = ambiente();
    const porta = new PortaMicrofone(() => amb);
    await expect(porta.drenar(1000)).resolves.toBeUndefined();
  });
});
