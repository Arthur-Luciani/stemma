import type { Session, Stem, StemPeaks } from '../../api/types';
import type { AudioEngine } from '../../audio/AudioEngine';
import { formatDuration } from '../../lib/format';
import { strings } from '../../strings';
import type { MixerState } from './mixState';
import type { Edge } from './sections';
import type { Mixer } from './useMixer';

/** O que toda variação do mixer (desktop, 1f, 1e, 1g) recebe. */
export interface MixerViewProps {
  session: Session;
  engine: AudioEngine | null;
  peaks: Partial<Record<Stem, StemPeaks>>;
  mixer: Mixer & { state: MixerState };
  duration: number;
  exportOpen: boolean;
  onOpenExport: () => void;
  onCloseExport: () => void;
  onEdit: () => void;
  /** Abrem "Salvar como preset" e o gerenciador de presets. */
  onSavePreset: () => void;
  onManagePresets: () => void;
}

/** Teclas A e B do PC: o mixer que tem a coluna Trechos registra aqui o "Marcar aqui". */
export interface SectionKeys {
  mark: (edge: Edge) => void;
}

/** Parâmetros da URL que abrem o export e a edição (o ⋯ do mixer simples troca para eles). */
export const EXPORT_PARAM = 'export';
export const EDIT_PARAM = 'edit';
/** `?view=trechos`: a tela de Trechos no celular (o loop só existe nela, ADR 0022). */
export const SECTIONS_VIEW = 'trechos';

/** Nome do stem em PT-BR. */
export const stemLabel = (stem: Stem): string => strings.stems[stem];

/** Tempo do celular, sem décimos: `1:12`. */
export const formatShortClock = (seconds: number): string => formatDuration(Math.floor(seconds));
