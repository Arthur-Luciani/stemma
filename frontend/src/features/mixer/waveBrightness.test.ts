import { makeDefaultPresets } from '../../test/fixtures';
import {
  cellColor,
  normalizeGains,
  readPalette,
  waveColumns,
  type LedPalette,
} from '../../ui/waveGrid';
import { applyPreset, mixerReducer, type MixerState } from './mixState';
import { stemPeaksMap, waveBrightness } from './waveBrightness';

const presets = makeDefaultPresets();
const preset = (name: string): MixerState => {
  const found = presets.find((p) => p.name === name);
  if (!found) throw new Error(name);
  return { stems: applyPreset(found), click: { volume: 70, mute: false } };
};

describe('brilho da onda = o que se ouve (ADR 0026)', () => {
  it('Original acende tudo; "Sem bateria" apaga a camada laranja; "Só voz" deixa só a voz', () => {
    expect(waveBrightness(preset('Original').stems)).toEqual({
      vocals: 1,
      drums: 1,
      bass: 1,
      other: 1,
    });
    expect(waveBrightness(preset('Sem bateria').stems)).toEqual({
      vocals: 1,
      drums: 0,
      bass: 1,
      other: 1,
    });
    expect(waveBrightness(preset('Só voz').stems)).toEqual({
      vocals: 1,
      drums: 0,
      bass: 0,
      other: 0,
    });
  });

  it('volume vira brilho; mudo é fantasma', () => {
    let state = preset('Original');
    state = mixerReducer(state, { type: 'volume', stem: 'bass', value: 50 });
    state = mixerReducer(state, { type: 'mute', stem: 'other' });
    expect(waveBrightness(state.stems)).toEqual({ vocals: 1, drums: 1, bass: 0.5, other: 0 });
  });

  it('solo deixa só ele aceso (no volume dele); solo de um mudo não cala os outros', () => {
    let state = mixerReducer(preset('Original'), { type: 'volume', stem: 'drums', value: 80 });
    state = mixerReducer(state, { type: 'solo', stem: 'drums' });
    expect(waveBrightness(state.stems)).toEqual({ vocals: 0, drums: 0.8, bass: 0, other: 0 });
    state = mixerReducer(state, { type: 'mute', stem: 'drums' });
    expect(waveBrightness(state.stems)).toEqual({ vocals: 1, drums: 0, bass: 1, other: 1 });
  });

  it('a mixagem muda só a cor: a forma da onda é a mesma em qualquer preset', () => {
    const peaks = stemPeaksMap({
      vocals: { duration_s: 4, peaks: [0.2, 0.9, 0.4, 0.1] },
      drums: { duration_s: 4, peaks: [0.8, 0.3, 0.5, 0.6] },
      bass: { duration_s: 4, peaks: [0.1, 0.5, 0.5, 0.2] },
      other: { duration_s: 4, peaks: [0.4, 0.2, 0.7, 0.3] },
    });
    // A forma não recebe o brilho: é a mesma chamada para todo preset.
    const shape = waveColumns({ mode: 'stack', peaks }, 4, 8);
    const palette: LedPalette = readPalette({
      getPropertyValue: (token: string) =>
        ({
          '--led-back': '#0d0c0a',
          '--led-off': '#22201b',
          '--led-lit': '#ece2cc',
          '--led-white': '#fffaee',
          '--led-vocals': '#6cb8f0',
          '--led-drums': '#e07a4f',
          '--led-bass': '#3fb896',
          '--led-other': '#c98bd0',
        })[token] ?? '',
    });
    const colors = (name: string) => {
      const gains = normalizeGains(waveBrightness(preset(name).stems));
      return shape.map((column) => column.map((cell) => cellColor(cell, 1, gains, palette)));
    };
    const original = colors('Original');
    const noDrums = colors('Sem bateria');
    shape.forEach((column, c) => {
      column.forEach((cell, k) => {
        // Só os LEDs da bateria mudam (vão ao fantasma); os apagados e os outros stems, não.
        if (cell === 'drums') expect(noDrums[c]?.[k]).not.toEqual(original[c]?.[k]);
        else expect(noDrums[c]?.[k]).toEqual(original[c]?.[k]);
      });
    });
    expect(shape.flat().some((cell) => cell === 'drums')).toBe(true);
  });

  it('fora do loop, cada stem apaga até o fantasma, como um stem mudo (ADR 0027)', () => {
    const palette = readPalette({ getPropertyValue: () => '#808080' });
    const gains = normalizeGains({});
    const muted = normalizeGains({ bass: 0 });
    expect(cellColor('bass', 0, gains, palette)).toEqual(cellColor('bass', 1, muted, palette));
    expect(cellColor(null, 0, gains, palette)).toEqual(cellColor(null, 1, gains, palette));
  });
});
