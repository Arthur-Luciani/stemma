import { apiClient, call, isApiError, toApiError } from './client';
import type {
  Beats,
  Artist,
  Calibration,
  CalibrationPlan,
  CloudRestore,
  CloudStatus,
  CoverChoice,
  CoverOption,
  CoverOptions,
  Export,
  ExportFormat,
  Job,
  MixPreset,
  MixState,
  Preview,
  MixStateIn,
  DrumSetupRequest,
  DrumSetupStep,
  PracticeAttempt,
  PracticeAttemptList,
  PracticePlan,
  PracticePlanRequest,
  PracticeSummary,
  RawAttempt,
  RawCalibration,
  PresetCreate,
  PresetUpdate,
  Rudiment,
  Section,
  SectionCreate,
  SectionUpdate,
  SearchResult,
  Session,
  SessionCreate,
  SessionList,
  SessionListParams,
  SessionPatch,
  SessionSourceReplace,
  Setlist,
  SetlistDetail,
  SetlistList,
  SetlistSave,
  Stem,
  StemPeaks,
  DiskUsage,
  Health,
  SystemUpdate,
  UpdateRun,
  YtDlpStatus,
} from './types';

const path = (id: string) => ({ params: { path: { session_id: id } } });
const jobPath = (id: string) => ({ params: { path: { job_id: id } } });

export async function listSessions(
  params: SessionListParams = {},
  signal?: AbortSignal,
): Promise<SessionList> {
  const data = await call(() =>
    apiClient.GET('/api/sessions', { params: { query: params }, signal }),
  );
  return data as SessionList;
}

export function getSession(id: string, signal?: AbortSignal): Promise<Session> {
  return call(() => apiClient.GET('/api/sessions/{session_id}', { ...path(id), signal }));
}

export function createSession(body: SessionCreate): Promise<Session> {
  return call(() => apiClient.POST('/api/sessions', { body }));
}

export function patchSession(id: string, body: SessionPatch): Promise<Session> {
  return call(() => apiClient.PATCH('/api/sessions/{session_id}', { ...path(id), body }));
}

/** Abrir no mixer: renova o uso e, se a música só está na nuvem, enfileira o download. */
export function openSession(id: string): Promise<Session> {
  return call(() => apiClient.POST('/api/sessions/{session_id}/open', path(id)));
}

/** Mede o andamento (BPM) de uma música que nunca foi medida; se já foi, devolve como está. */
export function measureTempo(id: string): Promise<Session> {
  return call(() => apiClient.POST('/api/sessions/{session_id}/tempo/measure', path(id)));
}

/** O BPM que o usuário informa (fica como "manual"; a detecção não o troca). */
/** As batidas reais da música, para o clique do Treino (#214). 404 `beats_not_found` sem elas. */
export function getBeats(id: string, signal?: AbortSignal): Promise<Beats> {
  return call(() => apiClient.GET('/api/sessions/{session_id}/beats', { ...path(id), signal }));
}

export function setTempo(id: string, bpm: number): Promise<Session> {
  return call(() =>
    apiClient.PUT('/api/sessions/{session_id}/tempo', { ...path(id), body: { bpm } }),
  );
}

/** O ajuste manual do Tempo 1 do clique, 0–3 batidas (#228). */
export function setDownbeat(id: string, offset: number): Promise<Session> {
  return call(() =>
    apiClient.PUT('/api/sessions/{session_id}/downbeat', { ...path(id), body: { offset } }),
  );
}

export async function deleteSession(id: string): Promise<void> {
  await call(() => apiClient.DELETE('/api/sessions/{session_id}', path(id)));
}

// --- Trocar capa (ADR 0025) ---------------------------------------------------------

export function getCoverOptions(
  id: string,
  refresh = false,
  signal?: AbortSignal,
): Promise<CoverOptions> {
  return call(() =>
    apiClient.GET('/api/sessions/{session_id}/cover/options', {
      params: { path: { session_id: id }, query: refresh ? { refresh: true } : {} },
      signal,
    }),
  );
}

export function getGeneratedCover(
  id: string,
  seed: number,
  signal?: AbortSignal,
): Promise<CoverOption> {
  return call(() =>
    apiClient.GET('/api/sessions/{session_id}/cover/generated/{seed}', {
      params: { path: { session_id: id, seed } },
      signal,
    }),
  );
}

/** A imagem vai no corpo cru; o servidor confere o tipo pelos bytes e reduz. */
export function uploadCover(id: string, file: Blob): Promise<CoverOption> {
  return call(() =>
    apiClient.POST('/api/sessions/{session_id}/cover/upload', {
      ...path(id),
      body: file as unknown as string,
      bodySerializer: (body: unknown) => body as Blob,
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
    }),
  );
}

export function chooseCover(id: string, body: CoverChoice): Promise<Session> {
  return call(() => apiClient.PUT('/api/sessions/{session_id}/cover', { ...path(id), body }));
}

export function processSession(id: string): Promise<Job> {
  return call(() => apiClient.POST('/api/sessions/{session_id}/process', path(id)));
}

export function reprocessSession(id: string): Promise<Job> {
  return call(() => apiClient.POST('/api/sessions/{session_id}/reprocess', path(id)));
}

/** Escolher outro vídeo (#82): troca a fonte de uma sessão que falhou e a põe na fila. */
export function replaceSessionSource(id: string, body: SessionSourceReplace): Promise<Job> {
  return call(() => apiClient.POST('/api/sessions/{session_id}/source', { ...path(id), body }));
}

export async function listJobs(signal?: AbortSignal): Promise<Job[]> {
  const data = await call(() => apiClient.GET('/api/jobs', { signal }));
  return data.items;
}

export async function cancelJob(id: string): Promise<void> {
  await call(() => apiClient.DELETE('/api/jobs/{job_id}', jobPath(id)));
}

export async function discardJob(id: string): Promise<void> {
  await call(() => apiClient.POST('/api/jobs/{job_id}/discard', jobPath(id)));
}

export async function search(q: string, signal?: AbortSignal): Promise<SearchResult[]> {
  const data = await call(() => apiClient.GET('/api/search', { params: { query: { q } }, signal }));
  return data.items;
}

export function searchArtists(q: string, signal?: AbortSignal, limit = 6): Promise<Artist[]> {
  return call(() => apiClient.GET('/api/artists', { params: { query: { q, limit } }, signal }));
}

// --- Armazenamento na nuvem (ADR 0030) ------------------------------------------------

export function getCloud(signal?: AbortSignal): Promise<CloudStatus> {
  return call(() => apiClient.GET('/api/cloud', { signal }));
}

/** Pede o código do Google; a autorização chega depois pelo `cloud.updated`. */
export function connectCloud(): Promise<CloudStatus> {
  return call(() => apiClient.POST('/api/cloud/connect'));
}

export function disconnectCloud(): Promise<CloudStatus> {
  return call(() => apiClient.POST('/api/cloud/disconnect'));
}

export function backupCloud(): Promise<CloudStatus> {
  return call(() => apiClient.POST('/api/cloud/backup'));
}

/** Confere a biblioteca no Drive e retoma os envios parados (Drive cheio, falha de rede). */
export function syncCloud(): Promise<CloudStatus> {
  return call(() => apiClient.POST('/api/cloud/sync'));
}

/** Novo orçamento do disco local (originais + stems), em bytes; volta a usá-lo se estava suspenso. */
export function setCloudBudget(bytes: number): Promise<CloudStatus> {
  return call(() => apiClient.PUT('/api/cloud/budget', { body: { bytes } }));
}

/** "Trazer tudo para o PC": baixa o que só está na nuvem e suspende o orçamento. */
export function bringAllCloud(): Promise<CloudStatus> {
  return call(() => apiClient.POST('/api/cloud/bring-all'));
}

/** Restaurar a biblioteca da nuvem num PC novo (#176): a oferta e o andamento (só lê o banco). */
export function getCloudRestore(signal?: AbortSignal): Promise<CloudRestore> {
  return call(() => apiClient.GET('/api/cloud/restore', { signal }));
}

/** Baixa o backup e reinicia o serviço para trocar o banco (409 se a biblioteca tem músicas). */
export function startCloudRestore(): Promise<CloudRestore> {
  return call(() => apiClient.POST('/api/cloud/restore'));
}

/** Tira o aviso da última tentativa de restaurar que não deu certo. */
export function dismissCloudRestoreError(): Promise<CloudRestore> {
  return call(() => apiClient.DELETE('/api/cloud/restore/error'));
}

/** URL do MP3 do stem, para o `<audio>` do AudioEngine (o navegador faz os Range requests). */
// --- Prévia de 30 s no Adicionar (#79) -----------------------------------------------

/** Baixa os primeiros 30 s no PC (alguns segundos). Abortar o `signal` interrompe o download. */
export function createPreview(sourceUrl: string, signal?: AbortSignal): Promise<Preview> {
  return call(() => apiClient.POST('/api/previews', { body: { source_url: sourceUrl }, signal }));
}

export function previewAudioUrl(id: string): string {
  return `/api/previews/${encodeURIComponent(id)}/audio`;
}

export async function deletePreview(id: string): Promise<void> {
  await call(() =>
    apiClient.DELETE('/api/previews/{preview_id}', { params: { path: { preview_id: id } } }),
  );
}

/** O áudio do stem, sem extensão: Opus em WebM nas músicas novas e MP3 nas antigas (#167). */
export function stemUrl(id: string, stem: Stem): string {
  return `/api/sessions/${encodeURIComponent(id)}/stems/${stem}`;
}

function isStemPeaks(body: unknown): body is StemPeaks {
  if (typeof body !== 'object' || body === null) return false;
  const { duration_s, peaks } = body as Partial<StemPeaks>;
  return typeof duration_s === 'number' && Array.isArray(peaks);
}

export async function getPeaks(id: string, stem: Stem, signal?: AbortSignal): Promise<StemPeaks> {
  const data: unknown = await call(() =>
    apiClient.GET('/api/sessions/{session_id}/peaks/{stem}.json', {
      params: { path: { session_id: id, stem } },
      signal,
    }),
  );
  if (!isStemPeaks(data)) throw toApiError(200, data);
  return data;
}

/**
 * Peaks do áudio baixado (ADR 0026), no formato dos stems. Só existem do download até o fim do
 * processamento: antes e depois, 404 (`source_peaks_not_found`) vira `null`, a fita sem forma.
 */
export async function getSourcePeaks(id: string, signal?: AbortSignal): Promise<StemPeaks | null> {
  try {
    const data: unknown = await call(() =>
      apiClient.GET('/api/sessions/{session_id}/peaks/source.json', {
        params: { path: { session_id: id } },
        signal,
      }),
    );
    if (!isStemPeaks(data)) throw toApiError(200, data);
    return data;
  } catch (error) {
    if (isApiError(error) && error.status === 404) return null;
    throw error;
  }
}

/** Painel grande da capa em LED (ADR 0021): grade crua, linha a linha, 3 bytes por LED. */
export interface CoverPanel {
  cols: number;
  rows: number;
  rgb: string;
}

function isCoverPanel(body: unknown): body is CoverPanel {
  if (typeof body !== 'object' || body === null) return false;
  const { cols, rows, rgb } = body as Partial<CoverPanel>;
  return typeof cols === 'number' && typeof rows === 'number' && typeof rgb === 'string';
}

/** O painel da porta (#68). */
export async function getCoverPanel(id: string, signal?: AbortSignal): Promise<CoverPanel> {
  const data: unknown = await call(() =>
    apiClient.GET('/api/sessions/{session_id}/cover.json', {
      params: { path: { session_id: id } },
      signal,
    }),
  );
  if (!isCoverPanel(data)) throw toApiError(200, data);
  return data;
}

export function getMix(id: string, signal?: AbortSignal): Promise<MixState> {
  return call(() => apiClient.GET('/api/sessions/{session_id}/mix', { ...path(id), signal }));
}

/** `keepalive`: o save do `pagehide` termina mesmo com a página indo embora. */
export function saveMix(
  id: string,
  body: MixStateIn,
  { keepalive = false }: { keepalive?: boolean } = {},
): Promise<MixState> {
  return call(() =>
    apiClient.PUT('/api/sessions/{session_id}/mix', { ...path(id), body, keepalive }),
  );
}

export async function listSections(id: string, signal?: AbortSignal): Promise<Section[]> {
  const data = await call(() =>
    apiClient.GET('/api/sessions/{session_id}/sections', { ...path(id), signal }),
  );
  return data.items;
}

export function createSection(id: string, body: SectionCreate): Promise<Section> {
  return call(() => apiClient.POST('/api/sessions/{session_id}/sections', { ...path(id), body }));
}

const sectionPath = (id: string, sectionId: string) => ({
  params: { path: { session_id: id, section_id: sectionId } },
});

export function updateSection(
  id: string,
  sectionId: string,
  body: SectionUpdate,
): Promise<Section> {
  return call(() =>
    apiClient.PATCH('/api/sessions/{session_id}/sections/{section_id}', {
      ...sectionPath(id, sectionId),
      body,
    }),
  );
}

export async function deleteSection(id: string, sectionId: string): Promise<void> {
  await call(() =>
    apiClient.DELETE(
      '/api/sessions/{session_id}/sections/{section_id}',
      sectionPath(id, sectionId),
    ),
  );
}

export async function listPresets(signal?: AbortSignal): Promise<MixPreset[]> {
  const data = await call(() => apiClient.GET('/api/presets', { signal }));
  return data.items;
}

export function createPreset(body: PresetCreate): Promise<MixPreset> {
  return call(() => apiClient.POST('/api/presets', { body }));
}

export function updatePreset(id: string, body: PresetUpdate): Promise<MixPreset> {
  return call(() =>
    apiClient.PATCH('/api/presets/{preset_id}', { params: { path: { preset_id: id } }, body }),
  );
}

export async function deletePreset(id: string): Promise<void> {
  await call(() =>
    apiClient.DELETE('/api/presets/{preset_id}', { params: { path: { preset_id: id } } }),
  );
}

/** Os presets "Na Mixagem" além do Original (até 2), na ordem. Devolve a lista toda. */
export async function setMixingPresets(ids: string[]): Promise<MixPreset[]> {
  const data = await call(() => apiClient.PUT('/api/presets/mixing', { body: { ids } }));
  return data.items;
}

/** Os 40 rudimentos da PAS como dado (ADR 0039): grade, mãos, acentos, enfeites e pausas. */
export async function listRudiments(signal?: AbortSignal): Promise<Rudiment[]> {
  const data = await call(() => apiClient.GET('/api/practice/rudiments', { signal }));
  return data.items;
}

/** A sequência inteira de uma tentativa, montada no PC (ADR 0040, #327): vem antes de tocar. */
export function createPracticePlan(
  body: PracticePlanRequest,
  signal?: AbortSignal,
): Promise<PracticePlan> {
  return call(() => apiClient.POST('/api/practice/plans', { body, signal }));
}

/** Guarda o bruto da tentativa no PC e devolve o resultado da análise (ADR 0040, #328). */
export function createPracticeAttempt(body: RawAttempt): Promise<PracticeAttempt> {
  return call(() => apiClient.POST('/api/practice/attempts', { body }));
}

/** A rodada da calibração (ADR 0040, #330): pela bateria do perfil, ou sem ele pelo alto-falante. */
export function getCalibrationPlan(
  profile: string | null,
  signal?: AbortSignal,
): Promise<CalibrationPlan> {
  return call(() =>
    apiClient.GET('/api/practice/calibrations/plan', {
      params: { query: profile === null ? {} : { profile } },
      signal,
    }),
  );
}

/** Manda o bruto da rodada: o PC mede o atraso e guarda, ou recusa dizendo por quê. */
export function createCalibration(
  body: RawCalibration,
  signal?: AbortSignal,
): Promise<Calibration> {
  return call(() => apiClient.POST('/api/practice/calibrations', { body, signal }));
}

/** O próximo passo do preparo da bateria, dadas as respostas dela ao anterior (ADR 0040, #331). */
export function advanceDrumSetup(
  body: DrumSetupRequest,
  signal?: AbortSignal,
): Promise<DrumSetupStep> {
  return call(() => apiClient.POST('/api/practice/drums/setup', { body, signal }));
}

export function getPracticeAttempt(id: string, signal?: AbortSignal): Promise<PracticeAttempt> {
  return call(() =>
    apiClient.GET('/api/practice/attempts/{attempt_id}', {
      params: { path: { attempt_id: id } },
      signal,
    }),
  );
}

/** As tentativas da mais nova à mais antiga; com `rudiment`, só as dele e o histórico (#297). */
export function listPracticeAttempts(
  rudiment: number | null,
  signal?: AbortSignal,
): Promise<PracticeAttemptList> {
  return call(() =>
    apiClient.GET('/api/practice/attempts', {
      params: { query: rudiment === null ? {} : { rudiment } },
      signal,
    }),
  );
}

/** Os números do Seu treino nos dias do aparelho (`tzOffset` = minutos da hora local menos UTC). */
export function getPracticeSummary(
  tzOffset: number,
  signal?: AbortSignal,
): Promise<PracticeSummary> {
  return call(() =>
    apiClient.GET('/api/practice/summary', { params: { query: { tz_offset: tzOffset } }, signal }),
  );
}

export async function listExports(id: string, signal?: AbortSignal): Promise<Export[]> {
  const data = await call(() =>
    apiClient.GET('/api/sessions/{session_id}/exports', { ...path(id), signal }),
  );
  return data.items;
}

/**
 * Sem `stems`, o backend usa o mix salvo: salve antes de pedir. `preset` é o nome do preset
 * que o mix bate (snapshot para o histórico); sem ele, o export não mostra preset.
 */
export function createExport(id: string, format: ExportFormat, preset?: string): Promise<Export> {
  return call(() =>
    apiClient.POST('/api/sessions/{session_id}/exports', {
      ...path(id),
      body: { format, preset },
    }),
  );
}

/** URL do arquivo exportado (o backend manda `Content-Disposition` com o nome). */
export function exportFileUrl(exportId: string): string {
  return `/api/exports/${encodeURIComponent(exportId)}/file`;
}

/** Versão atual, última release e a última atualização pedida pelo app (ADR 0015). */
export function getSystemUpdate(signal?: AbortSignal): Promise<SystemUpdate> {
  return call(() => apiClient.GET('/api/system/update', { signal }));
}

/** Consulta o GitHub agora, ignorando o cache (o servidor limita a uma por minuto). */
export function checkSystemUpdate(): Promise<SystemUpdate> {
  return call(() => apiClient.POST('/api/system/update/check'));
}

/** Dispara a atualização (responde na hora; o servidor sai do ar por ~1 min). */
export function startSystemUpdate(): Promise<UpdateRun> {
  return call(() => apiClient.POST('/api/system/update'));
}

/** Uso de disco do STORAGE_ROOT por categoria e espaço livre do volume. */
export function getDiskUsage(signal?: AbortSignal): Promise<DiskUsage> {
  return call(() => apiClient.GET('/api/system/disk', { signal }));
}

/** Saúde do serviço: banco, FFmpeg, runtime JS, GPU (sonda do torch) e yt-dlp. */
export function getHealth(signal?: AbortSignal): Promise<Health> {
  return call(() => apiClient.GET('/health', { signal }));
}

/** yt-dlp instalado, o último do PyPI e a última atualização dele (ADR 0016). */
export function getYtDlp(signal?: AbortSignal): Promise<YtDlpStatus> {
  return call(() => apiClient.GET('/api/system/ytdlp', { signal }));
}

/** Dispara a atualização do yt-dlp (responde na hora; o servidor sai do ar por ~30 s). */
export function startYtDlpUpdate(): Promise<UpdateRun> {
  return call(() => apiClient.POST('/api/system/ytdlp'));
}

// --- Repertórios (#77, ADR 0029) ------------------------------------------------------------

/** Repertórios com a contagem; com `sessionId`, `contains` diz em quais a música está. */
export function listSetlists(
  params: { q?: string; sessionId?: string } = {},
  signal?: AbortSignal,
): Promise<SetlistList> {
  const query = { q: params.q || undefined, session_id: params.sessionId };
  return call(() => apiClient.GET('/api/setlists', { params: { query }, signal }));
}

export function getSetlist(id: string, signal?: AbortSignal): Promise<SetlistDetail> {
  return call(() =>
    apiClient.GET('/api/setlists/{setlist_id}', { params: { path: { setlist_id: id } }, signal }),
  );
}

export function createSetlist(body: SetlistSave): Promise<Setlist> {
  return call(() => apiClient.POST('/api/setlists', { body }));
}

/** Salva nome e músicas de uma vez, na ordem do show. */
export function saveSetlist(id: string, body: SetlistSave): Promise<Setlist> {
  return call(() =>
    apiClient.PUT('/api/setlists/{setlist_id}', { params: { path: { setlist_id: id } }, body }),
  );
}

export async function deleteSetlist(id: string): Promise<void> {
  await call(() =>
    apiClient.DELETE('/api/setlists/{setlist_id}', { params: { path: { setlist_id: id } } }),
  );
}

/** "Deixar o repertório no PC": baixa e protege do orçamento todas as músicas dele. */
export function setSetlistKeepLocal(id: string, keepLocal: boolean): Promise<Setlist> {
  return call(() =>
    apiClient.PUT('/api/setlists/{setlist_id}/keep-local', {
      params: { path: { setlist_id: id } },
      body: { keep_local: keepLocal },
    }),
  );
}

/** Põe (`inSetlist`) ou tira a música do repertório. */
export function setSessionInSetlist(
  setlistId: string,
  sessionId: string,
  inSetlist: boolean,
): Promise<Setlist> {
  const params = { params: { path: { setlist_id: setlistId, session_id: sessionId } } };
  return call(() =>
    inSetlist
      ? apiClient.PUT('/api/setlists/{setlist_id}/sessions/{session_id}', params)
      : apiClient.DELETE('/api/setlists/{setlist_id}/sessions/{session_id}', params),
  );
}
