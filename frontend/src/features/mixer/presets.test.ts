import { makeDefaultPresets } from '../../test/fixtures';
import { nextPinnedPreset } from './presets';

describe('tecla P do PC (#116)', () => {
  const presets = makeDefaultPresets();
  const named = (name: string) => presets.find((p) => p.name === name) ?? null;

  it('cicla as 3 teclas: Original → 1 → 2 → Original', () => {
    expect(nextPinnedPreset(presets, named('Original'))?.name).toBe('Sem voz');
    expect(nextPinnedPreset(presets, named('Sem voz'))?.name).toBe('Sem bateria');
    expect(nextPinnedPreset(presets, named('Sem bateria'))?.name).toBe('Original');
  });

  it('do Personalizado ou de um dos Outros, vai para a 1ª', () => {
    expect(nextPinnedPreset(presets, null)?.name).toBe('Original');
    expect(nextPinnedPreset(presets, named('Sem baixo'))?.name).toBe('Original');
    expect(nextPinnedPreset([], null)).toBeNull();
  });
});
