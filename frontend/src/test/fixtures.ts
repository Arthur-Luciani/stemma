import type { CoverPanel } from '../api/endpoints';
import type {
  ClickMix,
  CloudLibrary,
  CloudRestore,
  CloudStatus,
  DiskUsage,
  Health,
  Export,
  Job,
  MixPreset,
  MixState,
  PresetStem,
  PracticeAttempt,
  PracticeAttemptList,
  PracticeSummary,
  Rudiment,
  RudimentProgressOut,
  SearchResult,
  Section,
  Session,
  SessionList,
  SessionState,
  Stem,
  SystemUpdate,
  UpdateRun,
  YtDlpStatus,
} from '../api/types';
import practiceAttempts from './practiceAttempts.json';
import practiceHistory from './practiceHistory.json';
import rudiments from './rudiments.json';

let seq = 0;
const uuid = () => {
  seq += 1;
  return `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`;
};

export function makeSession(overrides: Partial<Session> = {}): Session {
  const id = overrides.id ?? uuid();
  return {
    id,
    code: 'ST-001',
    artist: 'Green Day',
    title: 'Basket Case',
    state: 'ready',
    progress: 0,
    duration_s: 182,
    source_url: 'https://www.youtube.com/watch?v=abc',
    source_title: 'Green Day - Basket Case [Official Music Video]',
    source_channel: 'Green Day',
    thumbnail_url: null,
    cover: null,
    cover_source: null,
    cover_manual: false,
    cover_seed: null,
    stems: [],
    metrics: null,
    storage: 'local_only',
    fetch_progress: null,
    pinned: false,
    last_used_at: null,
    bpm: null,
    bpm_status: null,
    has_beats: null,
    downbeat_offset: 0,
    error_code: null,
    error_message: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    processed_at: null,
    ...overrides,
  };
}

export function makeJob(overrides: Partial<Job> = {}, session?: Partial<Session>): Job {
  const s = makeSession({ state: 'separating', progress: 62, ...session });
  return {
    id: uuid(),
    kind: 'process',
    state: 'running',
    stage: 'separating',
    progress: 62,
    stems_done: 0,
    position: null,
    eta_s: 40,
    attempt: 1,
    export_id: null,
    error_code: null,
    error_message: null,
    created_at: new Date().toISOString(),
    started_at: new Date().toISOString(),
    finished_at: null,
    dismissed_at: null,
    session_id: s.id,
    session: s,
    ...overrides,
  };
}

export function makeResult(overrides: Partial<SearchResult> = {}): SearchResult {
  return {
    source_url: 'https://www.youtube.com/watch?v=abc',
    source_title: 'Green Day - Basket Case [Official Music Video]',
    source_channel: 'Green Day',
    duration_s: 182,
    thumbnail_url: null,
    artist: 'Green Day',
    title: 'Basket Case',
    kind: 'clip',
    ...overrides,
  };
}

const ZERO: Record<SessionState, number> = {
  draft: 0,
  queued: 0,
  downloading: 0,
  separating: 0,
  ready: 0,
  failed: 0,
};

export function sessionList(
  items: Session[],
  counts: Partial<SessionList['counts']> = {},
): SessionList {
  const all = { ...ZERO };
  for (const s of items) all[s.state] += 1;
  return { items, total: items.length, counts: { ...all, ...counts } };
}

const STEM_DEFAULT = { volume: 100, pan: 0, mute: false, solo: false };

export function makeMix(overrides: Partial<MixState> = {}): MixState {
  return {
    stems: {
      vocals: { ...STEM_DEFAULT },
      drums: { ...STEM_DEFAULT },
      bass: { ...STEM_DEFAULT },
      other: { ...STEM_DEFAULT },
    },
    click: { volume: 70, mute: false },
    updated_at: null,
    ...overrides,
  };
}

let sectionSeq = 0;

export function makeSection(overrides: Partial<Section> = {}): Section {
  sectionSeq += 1;
  return {
    id: `section-${String(sectionSeq)}`,
    name: `Trecho ${String(sectionSeq)}`,
    start_s: 0,
    end_s: 10,
    created_at: `2026-11-30T12:00:${String(sectionSeq % 60).padStart(2, '0')}Z`,
    updated_at: '2026-11-30T12:00:00Z',
    ...overrides,
  };
}

export function makePreset(
  name: string,
  position: number,
  levels: Partial<Record<Stem, Partial<PresetStem>>> = {},
  mixingSlot: number | null = null,
  click: Partial<ClickMix> = {},
): MixPreset {
  const stem = (s: Stem) => ({ volume: 100, pan: 0, mute: false, solo: false, ...levels[s] });
  return {
    id: uuid(),
    name,
    position,
    mixing_slot: mixingSlot,
    stems: {
      vocals: stem('vocals'),
      drums: stem('drums'),
      bass: stem('bass'),
      other: stem('other'),
    },
    click: { volume: 70, mute: false, ...click },
  };
}

/** Os cinco presets de fábrica depois da 0009: Original (0), Sem voz (1) e Sem bateria (2) na Mixagem. */
export function makeDefaultPresets(): MixPreset[] {
  const mute = { mute: true };
  return [
    makePreset('Original', 0, {}, 0),
    makePreset('Sem voz', 1, { vocals: mute }, 1),
    makePreset('Sem bateria', 2, { drums: mute }, 2),
    makePreset('Sem baixo', 3, { bass: mute }),
    makePreset('Só voz', 4, { drums: mute, bass: mute, other: mute }),
  ];
}

export function makeExport(overrides: Partial<Export> = {}): Export {
  return {
    id: uuid(),
    session_id: uuid(),
    format: 'mp3',
    preset: 'Original',
    stems: makeMix().stems,
    state: 'done',
    progress: 100,
    size_bytes: 7_100_000,
    lufs: -10.6,
    error_code: null,
    error_message: null,
    file_name: 'Green Day - Basket Case (Original).mp3',
    created_at: new Date().toISOString(),
    finished_at: new Date().toISOString(),
    ...overrides,
  };
}

/** `GET /api/system/update` sem versão nova (o padrão do servidor de teste). */
export function makeSystemUpdate(overrides: Partial<SystemUpdate> = {}): SystemUpdate {
  return {
    current_version: '1.5.0',
    check: 'ok',
    checked_at: '2026-10-06T18:00:00Z',
    latest_version: '1.5.0',
    available: false,
    notes: [],
    can_update: true,
    active_jobs: 0,
    last_run: null,
    ...overrides,
  };
}

export function makeUpdateRun(overrides: Partial<UpdateRun> = {}): UpdateRun {
  return {
    id: 1,
    from_version: '1.5.0',
    target_version: '1.5.1',
    state: 'running',
    message: null,
    created_at: '2026-10-06T18:00:00Z',
    finished_at: null,
    ...overrides,
  };
}

/** `GET /health` com tudo em dia (o padrão do servidor de teste). */
export function makeHealth(overrides: Partial<Health> = {}): Health {
  return {
    status: 'ok',
    version: '1.5.0',
    db: 'ok',
    ffmpeg: 'ok',
    js_runtime: 'ok',
    gpu: 'ok',
    ytdlp: '2025.07.06',
    ...overrides,
  };
}

/** `GET /api/system/disk` (o padrão do servidor de teste). */
export function makeDiskUsage(overrides: Partial<DiskUsage> = {}): DiskUsage {
  return {
    total_bytes: 500_000_000_000,
    free_bytes: 123_400_000_000,
    stems_bytes: 294_200_000,
    sources_bytes: 41_000_000,
    local_bytes: 335_200_000,
    cloud_only_bytes: 0,
    cloud_only_sessions: 0,
    budget_bytes: 2_147_483_648,
    budget_suspended: false,
    exports_bytes: 87_000_000,
    backups_bytes: 300_000,
    exports_keep: 5,
    backups_keep: 5,
    ...overrides,
  };
}

/** `GET /api/cloud` desconectado (o padrão do servidor de teste). */
export function makeCloudStatus(overrides: Partial<CloudStatus> = {}): CloudStatus {
  return {
    available: true,
    provider: 'google_drive',
    state: 'disconnected',
    account_email: null,
    account_name: null,
    user_code: null,
    verification_url: null,
    code_expires_at: null,
    connected_at: null,
    last_backup_at: null,
    last_backup_size: null,
    backup_active: false,
    backups_keep: 7,
    last_error_code: null,
    last_error_message: null,
    library: makeCloudLibrary(),
    ...overrides,
  };
}

export function makeCloudRestore(overrides: Partial<CloudRestore> = {}): CloudRestore {
  return {
    state: 'none',
    backup_at: null,
    sessions: null,
    progress: 0,
    files_done: 0,
    files_total: 0,
    error_code: null,
    error_message: null,
    ...overrides,
  };
}

export function makeCloudLibrary(overrides: Partial<CloudLibrary> = {}): CloudLibrary {
  return {
    cloud_bytes: 0,
    cloud_files: 0,
    pending_sessions: 0,
    pending_files: 0,
    pending_bytes: 0,
    trash_pending: 0,
    uploads_paused: false,
    drive_usage_bytes: null,
    drive_limit_bytes: null,
    last_reconcile_at: null,
    budget_bytes: 2_147_483_648,
    budget_suspended: false,
    cloud_only_sessions: 0,
    cloud_only_bytes: 0,
    fetching_sessions: 0,
    issues: [],
    issues_total: 0,
    ...overrides,
  };
}

/** `GET /api/system/ytdlp` em dia (o padrão do servidor de teste). */
export function makeYtDlpStatus(overrides: Partial<YtDlpStatus> = {}): YtDlpStatus {
  return {
    installed_version: '2025.07.06',
    check: 'ok',
    checked_at: '2026-10-06T18:00:00Z',
    latest_version: '2025.07.06',
    latest_published_at: '2025-07-06T18:00:00Z',
    available: false,
    stale: false,
    can_update: true,
    active_jobs: 0,
    last_run: null,
    ...overrides,
  };
}

/** Ícone de capa em LED de uma cor só (16×16 RGB em base64), como vem do servidor. */
export function solidCover(r: number, g: number, b: number): string {
  return btoa(String.fromCharCode(...Array.from({ length: 256 }, () => [r, g, b]).flat()));
}

/**
 * Painel grande da capa (`cover.json`): `colorAt(x, y)` dá a cor de cada LED. Por padrão 48×48; o
 * painel largo do servidor (thumbs 16:9) é 60×34.
 */
export function panelOf(
  colorAt: (x: number, y: number) => readonly [number, number, number],
  cols = 48,
  rows = 48,
): CoverPanel {
  const bytes: number[] = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) bytes.push(...colorAt(x, y));
  return { cols, rows, rgb: btoa(String.fromCharCode(...bytes)) };
}

/** Painel grande de uma cor só. */
export function solidPanel(r: number, g: number, b: number, cols = 48, rows = 48): CoverPanel {
  return panelOf(() => [r, g, b], cols, rows);
}

const NO_PROGRESS: RudimentProgressOut = {
  attempts: 0,
  clean_bpm: null,
  first_clean: null,
  last_attempt: null,
};

/**
 * Os 40 rudimentos como o `GET /api/practice/rudiments` devolve (o dado copiado do backend, #290),
 * com o treino de cada um (#295): nunca tocados, a não ser os de `progress`, pelo número.
 */
export function makeRudiments(
  progress: Record<number, Partial<RudimentProgressOut>> = {},
): Rudiment[] {
  return (rudiments as Omit<Rudiment, 'progress'>[]).map((r) => ({
    ...r,
    progress: { ...NO_PROGRESS, ...progress[r.n] },
  }));
}

/**
 * Tentativas guardadas de exemplo (#296), geradas pela análise do backend (`analisar`) com
 * batidas sintéticas: limpa, nota que escapa com acentos fracos, acelerou e parou, microfone,
 * sem força medida, o Seventeen Stroke Roll (fusas) e o Flam com forte fora do lugar.
 */
export type AttemptExample = keyof typeof practiceAttempts;

export function makeAttempt(
  key: AttemptExample,
  overrides: Partial<PracticeAttempt> = {},
): PracticeAttempt {
  return { ...(practiceAttempts[key] as unknown as PracticeAttempt), ...overrides };
}

export const ATTEMPT_EXAMPLES = Object.keys(practiceAttempts) as AttemptExample[];

/**
 * O histórico do Single Paradiddle (#297) como o `GET /api/practice/attempts?rudiment=16` devolve,
 * gerado pelo backend com as 12 tentativas do protótipo (10/11 a 15/12, duas pelo microfone).
 */
export function makeHistory(): PracticeAttemptList {
  return structuredClone(practiceHistory) as unknown as PracticeAttemptList;
}

/** O Seu treino (#297) como o `GET /api/practice/summary` devolve; vazio por padrão. */
export function makeSummary(overrides: Partial<PracticeSummary> = {}): PracticeSummary {
  return {
    hoje: '2026-12-17',
    inicio_mapa: '2026-11-02',
    dias: [],
    dias_nesta_semana: 0,
    ganho: { bpm: 0, rudimentos: 0, desde: '2026-11-17' },
    tocado_ms_mapa: 0,
    tocado_ms_semana: 0,
    tentativas_no_mes: 0,
    limpas_no_mes: 0,
    rudimentos_tocados: 0,
    rudimentos_recentes: [],
    ...overrides,
  };
}
