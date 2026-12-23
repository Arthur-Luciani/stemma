import type { components } from './schema';

type Schemas = components['schemas'];

export type Session = Schemas['SessionOut'];
export type SessionState = Schemas['SessionState'];
export type TempoStatus = Schemas['TempoStatus'];
export type SessionSort = Schemas['SessionSort'];
export type SessionCreate = Schemas['SessionCreate'];
export type SessionPatch = Schemas['SessionPatch'];
export type SessionSourceReplace = Schemas['SessionSourceReplace'];
export type Job = Schemas['JobOut'];
export type JobState = Schemas['JobState'];
export type SearchResult = Schemas['SearchResultOut'];
export type VideoKind = Schemas['VideoKind'];
export type Preview = Schemas['PreviewOut'];
export type Artist = Schemas['ArtistOut'];
export type LiveEvent = Schemas['LiveEvent'];
export type Stem = Schemas['Stem'];
export type StemMix = Schemas['StemMix'];
export type ClickMix = Schemas['ClickMix'];
export type Beats = Schemas['BeatsOut'];
export type MixState = Schemas['MixStateOut'];
export type MixStateIn = Schemas['MixStateIn'];
export type MixPreset = Schemas['PresetOut'];
export type PresetStem = Schemas['PresetStem'];
export type PresetCreate = Schemas['PresetCreate'];
export type PresetUpdate = Schemas['PresetUpdate'];
export type Section = Schemas['SectionOut'];
export type SectionCreate = Schemas['SectionCreate'];
export type SectionUpdate = Schemas['SectionUpdate'];
export type Export = Schemas['ExportOut'];
export type ExportFormat = Schemas['ExportFormat'];
export type ExportState = Schemas['ExportState'];
export type SystemUpdate = Schemas['SystemUpdateOut'];
export type DiskUsage = Schemas['DiskUsageOut'];
export type Health = Schemas['HealthOut'];
export type UpdateRun = Schemas['UpdateRunOut'];
export type YtDlpStatus = Schemas['YtDlpStatusOut'];
export type ReleaseNotes = Schemas['ReleaseNotes'];
export type Rudiment = Schemas['RudimentOut'];
export type RudimentNote = Schemas['RudimentNoteOut'];
export type RudimentFamily = Schemas['RudimentFamily'];
export type RudimentProgressOut = Schemas['RudimentProgressOut'];
export type PracticeAttempt = Schemas['PracticeAttemptOut'];
export type PracticePlanRequest = Schemas['PracticePlanCreate'];
export type PracticePlan = Schemas['PracticePlanOut'];
export type PlannedSound = Schemas['PlannedSoundOut'];
export type PlannedNote = Schemas['PlannedNoteOut'];
/** O bruto da tentativa (ADR 0040), pela bateria ou pelo alto-falante com o microfone. */
export type RawAttempt = Schemas['DrumAttemptCreate'] | Schemas['SpeakerAttemptCreate'];
export type SentSound = Schemas['SentSoundIn'];
export type RawMidiHit = Schemas['MidiHitIn'];
export type RawPlayedSound = Schemas['PlayedSoundIn'];
export type RawMicHit = Schemas['MicHitIn'];
/** A rodada da calibração e o que sai dela (ADR 0040, #330). */
export type CalibrationPlan = Schemas['CalibrationPlanOut'];
export type RawCalibration = Schemas['DrumCalibrationCreate'] | Schemas['SpeakerCalibrationCreate'];
export type Calibration = Schemas['CalibrationOut'];
export type ClockReading = Schemas['ClockReadingIn'];
export type DrumSetupRequest = Schemas['DrumSetupIn'];
export type DrumSetupStep = Schemas['DrumSetupOut'];
export type AttemptResult = Schemas['AttemptResult'];
export type PracticeAttemptItem = Schemas['PracticeAttemptItemOut'];
export type PracticeAttemptList = Schemas['PracticeAttemptListOut'];
export type RudimentHistory = Schemas['RudimentHistoryOut'];
export type HistoryTrends = Schemas['HistoryTrends'];
export type PracticeSummary = Schemas['PracticeSummary'];
export type CoverOption = Schemas['CoverOptionOut'];
export type CoverOptions = Schemas['CoverOptionsOut'];
export type CoverChoice = Schemas['CoverChoice'];
export type CoverSource = Schemas['CoverSource'];
export type Setlist = Schemas['SetlistOut'];
export type SetlistList = Schemas['SetlistListOut'];
export type SetlistDetail = Schemas['SetlistDetailOut'];
export type SetlistSave = Schemas['SetlistSave'];
export type CloudStatus = Schemas['CloudStatusOut'];
export type CloudState = Schemas['CloudState'];
export type CloudLibrary = Schemas['CloudLibraryOut'];
export type CloudFileIssue = Schemas['CloudFileIssueOut'];
export type CloudRestore = Schemas['CloudRestoreOut'];
export type RestoreState = Schemas['RestoreState'];
export type SessionStorage = Schemas['SessionStorage'];

/** `GET /peaks/{stem}.json` (o OpenAPI não tipa: é um arquivo servido como está). */
export interface StemPeaks {
  duration_s: number;
  peaks: number[];
}

/** O Pydantic gera `counts` como `{[key: string]: number}`; aqui ele é tipado pelos estados. */
export type SessionCounts = Record<SessionState, number>;

export interface SessionList {
  items: Session[];
  total: number;
  counts: SessionCounts;
  /** Num repertório (`setlist`): o nº de cada sessão na ordem do show, por id (#77). */
  show_order?: Record<string, number> | null;
}

export interface SessionListParams {
  q?: string;
  /** Artista pela forma normalizada (#78). */
  artist?: string;
  /** Só as sessões deste repertório (#77). */
  setlist?: string;
  state?: SessionState[];
  sort?: SessionSort;
  limit?: number;
  offset?: number;
}
