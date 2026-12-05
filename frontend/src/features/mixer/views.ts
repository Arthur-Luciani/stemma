import type { Session, Stem, StemPeaks } from '../../api/types';
import type { AudioEngine } from '../../audio/AudioEngine';
import { formatDuration } from '../../lib/format';
import { strings } from '../../strings';
import type { MixerState } from './mixState';
import type { Mixer } from './useMixer';
import type { SectionEditor } from './useSectionEditor';

/** O que toda tela do mixer (desktop, mixer A, Mixagem, Trechos) recebe. */
export interface MixerViewProps {
  session: Session;
  engine: AudioEngine | null;
  peaks: Partial<Record<Stem, StemPeaks>>;
  mixer: Mixer & { state: MixerState };
  /** Os trechos e o loop da música: um editor só, da tela da música (ADR 0027). */
  sections: SectionEditor;
  duration: number;
  exportOpen: boolean;
  onOpenExport: () => void;
  onCloseExport: () => void;
  onEdit: () => void;
  /** Abrem o editor de preset com o mix atual ("Salvar preset") e o gerenciador. */
  onSavePreset: () => void;
  onManagePresets: () => void;
}

/** Parâmetros da URL que abrem o export e a edição (o ⋯ do mixer simples troca para eles). */
export const EXPORT_PARAM = 'export';
export const EDIT_PARAM = 'edit';
/** Trocar capa (#81), pelo ⋯ do mixer no celular. */
export const COVER_PARAM = 'capa';
/** PC: `?painel=presets` troca a coluna Trechos pelo painel Presets (ADR 0023). */
export const PANEL_PARAM = 'painel';
export const PRESETS_PANEL = 'presets';
/** Celular: `?view=presets`, a tela de gerenciar presets (ADR 0023). */
export const PRESETS_VIEW = 'presets';
/**
 * `&preset=…`: criar ou editar. O id de um preset, `novo` (nasce do Original) ou `atual` (o
 * "Salvar preset": nasce do mix que está tocando).
 */
export const PRESET_PARAM = 'preset';
export const NEW_PRESET = 'novo';
export const CURRENT_MIX_PRESET = 'atual';
/** `?view=mixagem`: a Mixagem no celular em pé (antes `?view=ajustar`, o 1e). */
export const MIXING_VIEW = 'mixagem';
/**
 * `?trecho=1`: o diálogo de editar (renomear, excluir) o trecho em loop; `?trecho=novo`: o nome
 * do trecho novo, depois do Fim aqui (#138). Na URL, o back do Android fecha (#109).
 */
export const SECTION_EDIT_PARAM = 'trecho';
export const SECTION_EDIT = '1';
export const SECTION_CREATE = 'novo';
/** `?view=trechos`: a tela de Trechos no celular (o loop segue nas outras, ADR 0027). */
export const SECTIONS_VIEW = 'trechos';

/** Nome do stem em PT-BR. */
export const stemLabel = (stem: Stem): string => strings.stems[stem];

/** Tempo do celular, sem décimos: `1:12`. */
export const formatShortClock = (seconds: number): string => formatDuration(Math.floor(seconds));
