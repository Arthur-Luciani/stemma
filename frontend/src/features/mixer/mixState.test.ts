import { makeDefaultPresets, makeMix, makePreset } from '../../test/fixtures';
import type { MixPreset } from '../../api/types';
import {
  DEFAULT_CLICK,
  applyPreset,
  DEFAULT_STEM,
  effectiveVolume,
  formatPan,
  fromServer,
  matchPreset,
  mixerReducer,
  toMixStateIn,
  type MixerState,
} from './mixState';

const presets = makeDefaultPresets();
const byName = (name: string): MixPreset => {
  const found = presets.find((p) => p.name === name);
  if (!found) throw new Error(name);
  return found;
};
const original = (): MixerState => ({
  stems: applyPreset(byName('Original')),
  click: { ...DEFAULT_CLICK },
});
const matchName = (state: MixerState) => matchPreset(state.stems, presets)?.name ?? null;

describe('presets', () => {
  it('aplicar usa volume, pan, mute e solo do preset', () => {
    const custom = makePreset('Bateria baixa', 5, { drums: { volume: 25, pan: -0.5 } });
    const stems = applyPreset(custom);
    expect(stems.drums).toEqual({ volume: 25, pan: -0.5, mute: false, solo: false });
    expect(stems.vocals).toEqual({ volume: 100, pan: 0, mute: false, solo: false });
  });

  it('aplicar restaura o solo salvo e limpa o solo que não está no preset', () => {
    const solo = makePreset('Só o baixo', 5, { bass: { solo: true } });
    const withDrumsSolo = mixerReducer(original(), { type: 'solo', stem: 'drums' });
    const state = mixerReducer(withDrumsSolo, { type: 'preset', preset: solo });
    expect(state.stems.bass.solo).toBe(true);
    expect(state.stems.drums.solo).toBe(false);
    expect(matchPreset(state.stems, [...presets, solo])).toBe(solo);
  });

  it('"Sem X" muta só o X e "Só voz" muta os outros três', () => {
    expect(applyPreset(byName('Sem bateria')).drums.mute).toBe(true);
    expect(applyPreset(byName('Sem bateria')).bass.mute).toBe(false);
    const stems = applyPreset(byName('Só voz'));
    expect([stems.vocals.mute, stems.drums.mute, stems.bass.mute, stems.other.mute]).toEqual([
      false,
      true,
      true,
      true,
    ]);
  });

  it('cada preset se reconhece', () => {
    for (const preset of presets) expect(matchPreset(applyPreset(preset), presets)).toBe(preset);
  });

  it('o solo conta (mexer no S vira Personalizado) e o volume tem tolerância de ±1', () => {
    const base = original();
    const solo = mixerReducer(base, { type: 'solo', stem: 'drums' });
    expect(matchName(solo)).toBeNull();
    expect(matchName(mixerReducer(solo, { type: 'solo', stem: 'drums' }))).toBe('Original');
    expect(matchName(mixerReducer(base, { type: 'volume', stem: 'bass', value: 99 }))).toBe(
      'Original',
    );
    expect(matchName(mixerReducer(base, { type: 'volume', stem: 'bass', value: 98 }))).toBeNull();
  });

  it('o pan entra no match', () => {
    const stems = { ...original().stems, bass: { ...DEFAULT_STEM, pan: 0.3 } };
    expect(matchPreset(stems, presets)).toBeNull();
  });

  it('com níveis iguais vale o primeiro da ordem; sem nenhum, é null', () => {
    const copy = makePreset('Cópia', 5);
    expect(matchPreset(original().stems, [copy, ...presets])?.name).toBe('Cópia');
    expect(matchPreset(original().stems, [])).toBeNull();
  });

  it('mudar qualquer controle vira Personalizado; voltar ao valor de antes volta ao preset', () => {
    let state = mixerReducer(original(), { type: 'preset', preset: byName('Sem voz') });
    expect(matchName(state)).toBe('Sem voz');

    for (const action of [
      { type: 'volume', stem: 'bass', value: 80 },
      { type: 'pan', stem: 'other', value: -0.3 },
      { type: 'mute', stem: 'bass' },
    ] as const) {
      expect(matchName(mixerReducer(state, action))).toBeNull();
    }

    state = mixerReducer(state, { type: 'volume', stem: 'bass', value: 80 });
    state = mixerReducer(state, { type: 'volume', stem: 'bass', value: 100 });
    expect(matchName(state)).toBe('Sem voz');
    // Desmutar a voz no "Sem voz" é o Original.
    expect(matchName(mixerReducer(state, { type: 'mute', stem: 'vocals' }))).toBe('Original');
  });

  it('aplicar um preset limpa solo e pan', () => {
    let state = mixerReducer(original(), { type: 'solo', stem: 'bass' });
    state = mixerReducer(state, { type: 'pan', stem: 'bass', value: 0.5 });
    state = mixerReducer(state, { type: 'preset', preset: byName('Original') });
    expect(state.stems.bass).toEqual({ volume: 100, pan: 0, mute: false, solo: false });
  });
});

describe('mixerReducer', () => {
  it('limita volume a 0–100 inteiro e pan a −1..1 em passos de 1%', () => {
    let state = mixerReducer(original(), { type: 'volume', stem: 'vocals', value: 140 });
    expect(state.stems.vocals.volume).toBe(100);
    state = mixerReducer(state, { type: 'volume', stem: 'vocals', value: 72.6 });
    expect(state.stems.vocals.volume).toBe(73);
    state = mixerReducer(state, { type: 'pan', stem: 'vocals', value: -3 });
    expect(state.stems.vocals.pan).toBe(-1);
    state = mixerReducer(state, { type: 'pan', stem: 'vocals', value: 0.123 });
    expect(state.stems.vocals.pan).toBe(0.12);
  });

  it('mute e solo alternam, ou recebem o valor explícito', () => {
    let state = mixerReducer(original(), { type: 'mute', stem: 'drums' });
    expect(state.stems.drums.mute).toBe(true);
    state = mixerReducer(state, { type: 'mute', stem: 'drums' });
    expect(state.stems.drums.mute).toBe(false);
    state = mixerReducer(state, { type: 'solo', stem: 'drums', value: true });
    state = mixerReducer(state, { type: 'solo', stem: 'drums', value: true });
    expect(state.stems.drums.solo).toBe(true);
  });
});

describe('ida e volta com a API', () => {
  it('fromServer completa stems faltando', () => {
    const state = fromServer({
      stems: { vocals: { volume: 50, pan: 0, mute: false, solo: false } },
      updated_at: null,
    });
    expect(state.stems.vocals.volume).toBe(50);
    expect(state.stems.other).toEqual({ volume: 100, pan: 0, mute: false, solo: false });
  });

  it('toMixStateIn manda os stems e o clique: sem preset e sem loop (ADR 0022)', () => {
    const noBass = applyPreset(byName('Sem baixo'));
    const click = { volume: 55, mute: true };
    expect(toMixStateIn({ stems: noBass, click })).toEqual({ stems: noBass, click });
  });
});

describe('formatPan', () => {
  it.each([
    [0, 'C'],
    [0.004, 'C'],
    [-0.3, 'L30'],
    [0.2, 'R20'],
    [-1, 'L100'],
  ])('%s → %s', (pan, label) => {
    expect(formatPan(pan)).toBe(label);
  });
});

describe('effectiveVolume', () => {
  it('é o volume, ou 0 se mudo ou fora do solo', () => {
    let stems = applyPreset(byName('Sem bateria'));
    expect(effectiveVolume(stems, 'drums')).toBe(0);
    expect(effectiveVolume(stems, 'vocals')).toBe(100);
    stems = mixerReducer(
      { stems, click: { ...DEFAULT_CLICK } },
      { type: 'solo', stem: 'bass' },
    ).stems;
    expect(effectiveVolume(stems, 'vocals')).toBe(0);
    expect(effectiveVolume(stems, 'bass')).toBe(100);
  });
});

describe('clique (#214)', () => {
  const withClick = (volume: number, mute = false) =>
    makePreset('Com clique', 9, {}, null, { volume, mute });

  it('aplicar o preset traz o volume e o mudo do clique', () => {
    const next = mixerReducer(original(), { type: 'preset', preset: withClick(40, true) });
    expect(next.click).toEqual({ volume: 40, mute: true });
  });

  it('preset de antes do clique (sem o campo) vale o padrão', () => {
    const old = { ...byName('Original') };
    delete (old as Partial<MixPreset>).click;
    const next = mixerReducer(
      { ...original(), click: { volume: 10, mute: true } },
      { type: 'preset', preset: old },
    );
    expect(next.click).toEqual(DEFAULT_CLICK);
  });

  it('o volume do clique é arredondado e limitado; o mudo alterna sozinho', () => {
    let state = mixerReducer(original(), { type: 'click', patch: { volume: 140.4 } });
    expect(state.click.volume).toBe(100);
    state = mixerReducer(state, { type: 'click', patch: { mute: true } });
    expect(state.click).toEqual({ volume: 100, mute: true });
  });

  it('o clique só entra na comparação com o preset quando está ligado', () => {
    const state = mixerReducer(original(), { type: 'click', patch: { volume: 30 } });
    // Desligado, o volume escondido não vira "Personalizado".
    expect(matchPreset(state.stems, presets, null)?.name).toBe('Original');
    // Ligado, o volume é parte do preset: o mix deixa de bater.
    expect(matchPreset(state.stems, presets, state.click)).toBeNull();
    expect(matchPreset(state.stems, presets, DEFAULT_CLICK)?.name).toBe('Original');
  });

  it('fromServer e toMixStateIn levam o clique de ida e volta', () => {
    const mix = makeMix({ click: { volume: 25, mute: true } });
    expect(toMixStateIn(fromServer(mix)).click).toEqual({ volume: 25, mute: true });
  });

  it('o stems do editor troca o mix inteiro e, sem clique, mantém o atual', () => {
    const base = { ...original(), click: { volume: 5, mute: false } };
    expect(mixerReducer(base, { type: 'stems', stems: base.stems }).click.volume).toBe(5);
    const swapped = mixerReducer(base, {
      type: 'stems',
      stems: base.stems,
      click: { volume: 80, mute: true },
    });
    expect(swapped.click).toEqual({ volume: 80, mute: true });
  });
});
