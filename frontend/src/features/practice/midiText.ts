import type { DrumSetupState } from '../../practice/DrumSetup';
import type { MidiState } from '../../practice/MidiConnection';
import { strings } from '../../strings';
import type { PracticeSettings, SavedDrumCalibration } from './settings';

const m = strings.practice.midi;

export type DrumStatus =
  | { kind: 'ready'; profile: string; calibration: SavedDrumCalibration }
  | {
      /**
       * O que falta: conectar, o preparo acabar ou ter dado certo, o PC conhecer a bateria, calibrar.
       */
      kind: 'disconnected' | 'connecting' | 'preparing' | 'failed' | 'unknown' | 'uncalibrated';
      calibration?: undefined;
      /** A linha curta da entrada, na tela de praticar. */
      short: string;
      /** Por que o Tocar não começa: com a bateria, é ela que faz o som. */
      reason: string;
    };

/**
 * Se a bateria pode tocar a tentativa (#334): conectada, no kit da Prática, com um perfil que o PC
 * conhece e calibrada neste celular.
 */
export function drumStatus(
  portState: MidiState,
  setup: DrumSetupState,
  drums: PracticeSettings['drums'],
): DrumStatus {
  if (portState.kind !== 'connected') {
    return {
      kind: portState.kind === 'connecting' ? 'connecting' : 'disconnected',
      short:
        portState.kind === 'unsupported'
          ? m.short.noSupport
          : portState.kind === 'connecting'
            ? m.short.connecting
            : m.short.disconnected,
      reason: m.cannotPlay.disconnected,
    };
  }
  if (setup.kind === 'failed') {
    return {
      kind: 'failed',
      short: m.short.failed,
      reason: setup.message ?? m.setupFailed,
    };
  }
  // `idle` com a bateria conectada: a Prática acabou de abrir, e o preparo já vai começar.
  if (setup.kind !== 'ready') {
    return { kind: 'preparing', short: m.short.preparing, reason: m.cannotPlay.preparing };
  }
  const { profile } = setup;
  if (profile === null) return { kind: 'unknown', short: m.short.unknown, reason: m.unknown };
  const calibration = Object.hasOwn(drums, portState.name) ? drums[portState.name] : undefined;
  if (calibration?.profile !== profile) {
    return { kind: 'uncalibrated', short: m.short.uncalibrated, reason: m.cannotPlay.uncalibrated };
  }
  return { kind: 'ready', profile, calibration };
}

/** O estado da bateria por extenso, nos Ajustes: a conexão e o preparo. */
export function midiStatusText(portState: MidiState, setup: DrumSetupState): string {
  switch (portState.kind) {
    case 'unsupported':
      return m.status.noSupport;
    case 'disconnected':
      return portState.failed ? m.status.failed : m.status.disconnected;
    case 'connecting':
      return m.status.connecting;
    case 'connected':
      switch (setup.kind) {
        case 'idle':
        case 'preparing':
          return m.status.preparing(portState.name);
        case 'failed':
          return setup.message ?? m.setupFailed;
        case 'ready':
          return setup.profile === null ? m.unknown : m.status.ready(portState.name);
      }
  }
}
