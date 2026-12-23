import { useSyncExternalStore } from 'react';

import type { PortId } from '../../practice/ports/measures';
import type { MicProfile } from '../../practice/ports/micDetector';
import type { SoundKind } from '../../practice/types';
import { strings } from '../../strings';
import { BEATS_PER_BAR } from './rudiment';
import { fromLegacy } from './settingsLegacy';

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

/** A latência medida na calibração (#294): a bateria e o celular são deste aparelho. */
export interface SavedLatency {
  ms: number;
  spread: number;
  /** Quando foi medida (ISO 8601, com fuso). */
  at: string;
}

/** A calibração do microfone (#298): como este celular ouve o próprio app e um toque no pad. */
export interface SavedMicProfile extends MicProfile {
  /** Quando foi medida (ISO 8601, com fuso). */
  at: string;
}

/**
 * Preferências da Prática neste aparelho: a entrada, o clique, a duração padrão, a latência
 * medida de cada entrada e a calibração do microfone.
 */
export interface PracticeSettings {
  input: PortId;
  click: boolean;
  duration: Duration;
  latency: Partial<Record<PortId, SavedLatency>>;
  mic?: SavedMicProfile;
}

export const PRACTICE_STORAGE_KEY = 'stemma.practice';

const DEFAULTS: PracticeSettings = {
  input: 'midi',
  click: true,
  duration: DEFAULT_DURATION,
  latency: {},
};

function isPortId(v: unknown): v is PortId {
  return v === 'midi' || v === 'microphone';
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

function readSaved(o: unknown): SavedLatency | undefined {
  if (typeof o !== 'object' || o === null) return undefined;
  const l = o as Partial<Record<keyof SavedLatency, unknown>>;
  if (
    typeof l.ms === 'number' &&
    Number.isFinite(l.ms) &&
    Math.abs(l.ms) <= 1000 &&
    typeof l.spread === 'number' &&
    l.spread >= 0 &&
    typeof l.at === 'string'
  ) {
    return { ms: l.ms, spread: l.spread, at: l.at };
  }
  return undefined;
}

function readLatency(v: unknown): PracticeSettings['latency'] {
  if (typeof v !== 'object' || v === null) return {};
  const out: PracticeSettings['latency'] = {};
  for (const port of ['midi', 'microphone'] as const) {
    const l = readSaved((v as Record<string, unknown>)[port]);
    if (l) out[port] = l;
  }
  return out;
}

const SOUND_KINDS: readonly SoundKind[] = ['click', 'strongClick', 'tap', 'accent', 'grace'];
const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function readMic(v: unknown): SavedMicProfile | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const o = v as Partial<Record<keyof SavedMicProfile, unknown>>;
  const leaked = o.leak as Partial<Record<SoundKind, unknown>> | undefined;
  if (
    !isFiniteNumber(o.latency) ||
    o.latency < 0 ||
    o.latency > 2000 ||
    !isFiniteNumber(o.spread) ||
    !isFiniteNumber(o.click) ||
    !(o.tap === null || isFiniteNumber(o.tap)) ||
    typeof o.at !== 'string' ||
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
    at: o.at,
  };
}

/**
 * O que está guardado neste aparelho. A saída do som e as calibrações por saída, de antes da #333,
 * são ignoradas, e somem na próxima gravação.
 */
export function readPracticeSettings(): PracticeSettings {
  try {
    const raw = window.localStorage.getItem(PRACTICE_STORAGE_KEY);
    if (!raw) return DEFAULTS;
    const o = fromLegacy(JSON.parse(raw)) as Partial<Record<keyof PracticeSettings, unknown>>;
    return {
      input: isPortId(o.input) ? o.input : DEFAULTS.input,
      click: typeof o.click === 'boolean' ? o.click : DEFAULTS.click,
      duration: readDuration(o.duration),
      latency: readLatency(o.latency),
      ...(readMic(o.mic) ? { mic: readMic(o.mic) } : {}),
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

/** Guarda a latência medida de uma entrada, mantendo a das outras. */
export function savePracticeLatency(port: PortId, latency: SavedLatency): void {
  updatePracticeSettings({ latency: { ...snapshot().latency, [port]: latency } });
}

/** Guarda a calibração do microfone e o atraso dele, como o de cada entrada. */
export function savePracticeMic(profile: MicProfile, at: string): void {
  updatePracticeSettings({
    mic: { ...profile, at },
    latency: {
      ...snapshot().latency,
      microphone: { ms: profile.latency, spread: profile.spread, at },
    },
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
