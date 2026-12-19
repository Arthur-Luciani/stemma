import { useSyncExternalStore } from 'react';

import type { PortaId } from '../../practice/ports/mede';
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

/** Em minutos, `compassos = ⌈minutos × BPM ÷ 4⌉` (4/4). */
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

/** Preferências da Prática neste aparelho: a entrada, o clique e a duração padrão. */
export interface PracticeSettings {
  input: PortaId;
  click: boolean;
  duration: Duration;
}

export const PRACTICE_STORAGE_KEY = 'stemma.practice';

const DEFAULTS: PracticeSettings = { input: 'midi', click: true, duration: DEFAULT_DURATION };

function isPorta(v: unknown): v is PortaId {
  return v === 'midi' || v === 'microfone';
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

export function readPracticeSettings(): PracticeSettings {
  try {
    const raw = window.localStorage.getItem(PRACTICE_STORAGE_KEY);
    if (!raw) return DEFAULTS;
    const o = JSON.parse(raw) as Partial<Record<keyof PracticeSettings, unknown>>;
    return {
      input: isPorta(o.input) ? o.input : DEFAULTS.input,
      click: typeof o.click === 'boolean' ? o.click : DEFAULTS.click,
      duration: readDuration(o.duration),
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
