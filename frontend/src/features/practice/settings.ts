import { useSyncExternalStore } from 'react';

import type { PortId } from '../../practice/ports/measures';
import type { MicProfile } from '../../practice/ports/micDetector';
import type { SoundKind } from '../../practice/types';
import { strings } from '../../strings';
import { BEATS_PER_BAR } from './rudiment';

/**
 * Duração da tentativa (ADR 0039): em compassos ou em minutos, sempre fechando no compasso.
 * Os dois valores ficam guardados, e `mode` diz qual vale; trocar o modo não perde o outro.
 */
export interface Duration {
  mode: 'bars' | 'minutes';
  bars: number;
  minutes: number;
}

/** Padrão do épico (#288): 4 compassos. */
export const DEFAULT_DURATION: Duration = { mode: 'bars', bars: 4, minutes: 2 };

export const BARS_MAX = 400;
export const MINUTES_MIN = 0.5;
export const MINUTES_MAX = 30;

/** Em minutos, `bars = ⌈minutos × BPM ÷ 4⌉` (4/4). */
export function barsFor(d: Duration, bpm: number): number {
  if (d.mode === 'bars') return Math.max(1, d.bars);
  return Math.max(1, Math.ceil((d.minutes * bpm) / BEATS_PER_BAR));
}

/** Segundos que os compassos levam no andamento. */
export function durationSeconds(bars: number, bpm: number): number {
  return (bars * BEATS_PER_BAR * 60) / bpm;
}

/** −/+ da duração: 30 segundos ou 1 compasso. */
export function stepDuration(d: Duration, step: number): Duration {
  if (d.mode === 'bars') return { ...d, bars: Math.max(1, Math.min(BARS_MAX, d.bars + step)) };
  const minutes = Math.max(MINUTES_MIN, Math.min(MINUTES_MAX, d.minutes + step * 0.5));
  return { ...d, minutes };
}

/** Troca o modo levando o valor de agora: 4 compassos a 60 BPM viram 0:30 (arredonda a 30 s). */
export function switchMode(d: Duration, mode: Duration['mode'], bpm: number): Duration {
  if (mode === d.mode) return d;
  const bars = barsFor(d, bpm);
  if (mode === 'bars') return { ...d, mode, bars };
  const minutes = Math.max(
    MINUTES_MIN,
    Math.min(MINUTES_MAX, Math.round(durationSeconds(bars, bpm) / 30) / 2),
  );
  return { ...d, mode, minutes };
}

export function sameDuration(a: Duration, b: Duration): boolean {
  return a.mode === b.mode && (a.mode === 'bars' ? a.bars === b.bars : a.minutes === b.minutes);
}

/** "1:30". */
export function clock(seconds: number): string {
  const s = Math.round(seconds);
  return `${String(Math.floor(s / 60))}:${String(s % 60).padStart(2, '0')}`;
}

/** A duração em palavras: "4 compassos" ou "2:00 min". */
export function durationText(d: Duration): string {
  const t = strings.practice.rudiment;
  return d.mode === 'bars' ? t.barsCount(d.bars) : t.minutesValue(clock(d.minutes * 60));
}

/** Os atalhos da duração no visor: 1, 2 e 5 minutos, ou 4, 8 e 16 compassos (o padrão é 4). */
export const DURATION_PRESETS: Record<Duration['mode'], readonly number[]> = {
  minutes: [1, 2, 5],
  bars: [4, 8, 16],
};

/** Uma calibração feita neste aparelho (ADR 0040): a conta está no PC, e a tentativa cita o `id`. */
export interface SavedCalibration {
  id: string;
  /** Quanto as batidas chegam depois (ms), e quanto isso variou. */
  delay: number;
  spread: number;
  /** Quando foi medida (ISO 8601, com fuso). */
  at: string;
}

export interface SavedDrumCalibration extends SavedCalibration {
  /** O perfil com que foi feita: o PC só a aceita com ele. */
  profile: string;
  /** Feita batendo junto com o clique (#349). As de antes, batendo entre eles, não valem. */
  tapOn: 'click';
}

/** A calibração do microfone (#298, #334), com o que ele aprendeu a descartar do próprio app. */
export interface SavedMicProfile extends MicProfile {
  calibration: SavedCalibration;
}

/** Preferências da Prática neste aparelho: a entrada, o clique, a duração padrão e as calibrações. */
export interface PracticeSettings {
  input: PortId;
  click: boolean;
  duration: Duration;
  /** Uma calibração por bateria, pelo nome do aparelho. */
  drums: Readonly<Record<string, SavedDrumCalibration>>;
  mic?: SavedMicProfile;
}

export const PRACTICE_STORAGE_KEY = 'stemma.practice';

const DEFAULTS: PracticeSettings = {
  input: 'midi',
  click: true,
  duration: DEFAULT_DURATION,
  drums: {},
};

function readInput(v: unknown): PortId {
  // `microfone`: como a entrada era gravada até a v1.36.
  if (v === 'microphone' || v === 'microfone') return 'microphone';
  return DEFAULTS.input;
}

function readDuration(v: unknown): Duration {
  if (typeof v !== 'object' || v === null) return DEFAULT_DURATION;
  const o = v as Partial<Record<keyof Duration, unknown>>;
  const mode = o.mode === 'minutes' ? 'minutes' : 'bars';
  const bars =
    typeof o.bars === 'number' && Number.isInteger(o.bars) && o.bars >= 1 && o.bars <= BARS_MAX
      ? o.bars
      : DEFAULT_DURATION.bars;
  const minutes =
    typeof o.minutes === 'number' && o.minutes >= MINUTES_MIN && o.minutes <= MINUTES_MAX
      ? Math.round(o.minutes * 2) / 2
      : DEFAULT_DURATION.minutes;
  return { mode, bars, minutes };
}

const SOUND_KINDS: readonly SoundKind[] = ['click', 'strongClick', 'tap', 'accent', 'grace'];
const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function readCalibration(v: unknown): SavedCalibration | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const { id, delay, spread, at } = v as Partial<Record<keyof SavedCalibration, unknown>>;
  if (typeof id !== 'string' || typeof at !== 'string') return undefined;
  if (!isFiniteNumber(delay) || !isFiniteNumber(spread)) return undefined;
  return { id, delay, spread, at };
}

function readDrums(v: unknown): PracticeSettings['drums'] {
  if (typeof v !== 'object' || v === null) return {};
  const drums: Record<string, SavedDrumCalibration> = {};
  for (const [name, saved] of Object.entries(v)) {
    const calibration = readCalibration(saved);
    const { profile, tapOn } = (saved ?? {}) as { profile?: unknown; tapOn?: unknown };
    if (calibration && typeof profile === 'string' && tapOn === 'click')
      drums[name] = { ...calibration, profile, tapOn };
  }
  return drums;
}

function readMic(v: unknown): SavedMicProfile | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const o = v as Partial<Record<keyof SavedMicProfile, unknown>>;
  const calibration = readCalibration(o.calibration);
  const leaked = o.leak as Partial<Record<SoundKind, unknown>> | undefined;
  if (
    !calibration ||
    !isFiniteNumber(o.latency) ||
    o.latency < 0 ||
    o.latency > 2000 ||
    !isFiniteNumber(o.spread) ||
    !isFiniteNumber(o.click) ||
    !(o.tap === null || isFiniteNumber(o.tap)) ||
    typeof leaked !== 'object' ||
    !SOUND_KINDS.every((t) => {
      const p = leaked[t];
      return Array.isArray(p) && p.length > 0 && p.every(isFiniteNumber);
    })
  ) {
    return undefined;
  }
  return {
    latency: o.latency,
    spread: o.spread,
    click: o.click,
    tap: o.tap,
    leak: leaked as Record<SoundKind, number[]>,
    calibration,
  };
}

/**
 * O que está guardado neste aparelho. As calibrações de antes da #334, feitas no celular, são
 * ignoradas e somem na próxima gravação: o PC não as conhece, então cada entrada calibra de novo.
 * As da bateria de antes da #349 também: foram medidas batendo entre os cliques.
 */
export function readPracticeSettings(): PracticeSettings {
  try {
    const raw = window.localStorage.getItem(PRACTICE_STORAGE_KEY);
    if (!raw) return DEFAULTS;
    const o = JSON.parse(raw) as Partial<Record<keyof PracticeSettings, unknown>>;
    const mic = readMic(o.mic);
    return {
      input: readInput(o.input),
      click: typeof o.click === 'boolean' ? o.click : DEFAULTS.click,
      duration: readDuration(o.duration),
      drums: readDrums(o.drums),
      ...(mic ? { mic } : {}),
    };
  } catch {
    return DEFAULTS;
  }
}

const listeners = new Set<() => void>();
let current: PracticeSettings | null = null;

function snapshot(): PracticeSettings {
  current ??= readPracticeSettings();
  return current;
}

export function updatePracticeSettings(patch: Partial<PracticeSettings>): void {
  current = { ...snapshot(), ...patch };
  try {
    window.localStorage.setItem(PRACTICE_STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Sem storage (aba privada, bloqueio): vale só até recarregar.
  }
  listeners.forEach((listener) => {
    listener();
  });
}

/** Guarda a calibração de uma bateria, mantendo a das outras. */
export function saveDrumCalibration(device: string, calibration: SavedDrumCalibration): void {
  updatePracticeSettings({ drums: { ...snapshot().drums, [device]: calibration } });
}

/** O PC não aceita mais esta calibração (outro PC, banco restaurado): é preciso calibrar de novo. */
export function forgetCalibration(id: string): void {
  const { drums, mic } = snapshot();
  updatePracticeSettings({
    drums: Object.fromEntries(Object.entries(drums).filter(([, c]) => c.id !== id)),
    ...(mic?.calibration.id === id ? { mic: undefined } : {}),
  });
}

/** Para os testes: esquece o que foi lido do storage. */
export function resetPracticeSettingsCache(): void {
  current = null;
}

export function usePracticeSettings(): PracticeSettings {
  return useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => {
        listeners.delete(onChange);
      };
    },
    snapshot,
    () => DEFAULTS,
  );
}
