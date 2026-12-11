"""Constantes de domínio. Definidas uma única vez; o resto do app importa daqui."""

from enum import StrEnum


class Stem(StrEnum):
    VOCALS = "vocals"
    DRUMS = "drums"
    BASS = "bass"
    OTHER = "other"

    @property
    def label(self) -> str:
        return _STEM_LABELS[self]


_STEM_LABELS = {
    Stem.VOCALS: "Voz",
    Stem.DRUMS: "Bateria",
    Stem.BASS: "Baixo",
    Stem.OTHER: "Outros",
}

# Ordem de exibição dos stems (mixer, exports).
STEMS: tuple[Stem, ...] = tuple(Stem)


class SessionState(StrEnum):
    DRAFT = "draft"
    QUEUED = "queued"
    DOWNLOADING = "downloading"
    SEPARATING = "separating"
    READY = "ready"
    FAILED = "failed"


# Etapas do job de processamento, na ordem. O estado da sessão acompanha a etapa.
PROCESS_STAGES: tuple[SessionState, ...] = (SessionState.DOWNLOADING, SessionState.SEPARATING)
# Estados da sessão com job de processamento na fila ou rodando.
ACTIVE_SESSION_STATES: tuple[SessionState, ...] = (SessionState.QUEUED, *PROCESS_STAGES)


class TempoStatus(StrEnum):
    """Como o BPM de uma música foi obtido (#212, ADR 0033). `sessions.bpm_status` nulo = a
    análise nunca rodou; `NONE` = rodou e não achou batida clara (então `bpm` é nulo)."""

    HIGH = "high"
    # Andamento que oscila: o BPM é aproximado ("~", "confiança média").
    MEDIUM = "medium"
    NONE = "none"
    # Informado pelo usuário; a detecção e o reprocessar não o trocam.
    MANUAL = "manual"


# Faixa do BPM informado à mão.
MIN_BPM = 30.0
MAX_BPM = 300.0


class JobKind(StrEnum):
    PROCESS = "process"
    EXPORT = "export"
    # Nuvem (ADR 0030): jobs sem sessão, na lane `cloud`, fora do dock.
    CLOUD_CONNECT = "cloud_connect"
    CLOUD_BACKUP = "cloud_backup"
    CLOUD_RECONCILE = "cloud_reconcile"
    # Por música (#174): envia original, stems, peaks e capas.
    CLOUD_UPLOAD = "cloud_upload"
    # Sem sessão: manda para a lixeira do Drive os arquivos das músicas excluídas.
    CLOUD_TRASH = "cloud_trash"
    # Por música (#175): traz de volta o que só está na nuvem (original e stems).
    CLOUD_FETCH = "cloud_fetch"
    # Sem sessão (#175): libera do PC as músicas menos usadas quando o uso passa do orçamento.
    CLOUD_EVICT = "cloud_evict"
    # Sem sessão (#176): baixa o backup do banco para restaurar num PC novo e, depois da troca
    # do banco no startup, assume o Drive (manifesto) e põe na fila as capas e ondas.
    CLOUD_RESTORE = "cloud_restore"


# Jobs de nuvem: rodam na lane própria e nunca aparecem no dock (ADR 0030). Os de música
# (`cloud_upload`, `cloud_fetch`) têm sessão; os outros, não.
CLOUD_JOB_KINDS: tuple[JobKind, ...] = (
    JobKind.CLOUD_CONNECT,
    JobKind.CLOUD_BACKUP,
    JobKind.CLOUD_RECONCILE,
    JobKind.CLOUD_UPLOAD,
    JobKind.CLOUD_TRASH,
    JobKind.CLOUD_FETCH,
    JobKind.CLOUD_EVICT,
    JobKind.CLOUD_RESTORE,
)
# Jobs de nuvem de uma música (com `session_id`).
SESSION_CLOUD_JOB_KINDS: tuple[JobKind, ...] = (JobKind.CLOUD_UPLOAD, JobKind.CLOUD_FETCH)


class JobState(StrEnum):
    QUEUED = "queued"
    RUNNING = "running"
    DONE = "done"
    FAILED = "failed"
    CANCELLED = "cancelled"


# Jobs que ainda vão (ou estão) rodando.
ACTIVE_JOB_STATES: frozenset[JobState] = frozenset({JobState.QUEUED, JobState.RUNNING})
# Jobs encerrados que aparecem no dock até o usuário descartar.
DISMISSABLE_JOB_STATES: frozenset[JobState] = frozenset({JobState.DONE, JobState.FAILED})


class EventType(StrEnum):
    """Tipos de evento enviados pelo `/ws`."""

    SESSION_UPDATED = "session.updated"
    SESSION_DELETED = "session.deleted"
    JOB_UPDATED = "job.updated"
    EXPORT_UPDATED = "export.updated"
    CLOUD_UPDATED = "cloud.updated"


class ExportState(StrEnum):
    QUEUED = "queued"
    RUNNING = "running"
    DONE = "done"
    FAILED = "failed"


class ExportFormat(StrEnum):
    WAV = "wav"
    MP3 = "mp3"


class SessionSort(StrEnum):
    NEWEST = "newest"
    OLDEST = "oldest"
    TITLE = "title"
    ARTIST = "artist"
    LONGEST = "longest"
    SHORTEST = "shortest"
    # Ordem do show: só dentro de um repertório (ADR 0029); fora dele, vale a de "newest".
    SHOW = "show"


class UpdateState(StrEnum):
    """Atualização disparada pelo app ou pela tarefa agendada (ADR 0015 e 0016)."""

    RUNNING = "running"
    SUCCEEDED = "succeeded"
    FAILED = "failed"


class UpdateComponent(StrEnum):
    """O que uma linha de `system_updates` atualiza."""

    APP = "app"  # o Stemma inteiro, pelo instalador (ADR 0015)
    YTDLP = "ytdlp"  # só o yt-dlp do venv no ar (ADR 0016)


class CoverSource(StrEnum):
    """De onde veio a capa em LED da sessão (ADR 0025)."""

    ALBUM = "album"  # Cover Art Archive (MusicBrainz)
    THUMB = "thumb"  # thumb do vídeo, baixada com o áudio
    FRAME = "frame"  # um dos 3 quadros automáticos do YouTube
    GENERATED = "generated"  # gerada da energia dos stems
    UPLOAD = "upload"  # imagem do aparelho


class VideoKind(StrEnum):
    """Tipo provável de um resultado da busca (#79), estimado pelo título e pelo canal."""

    ALBUM = "album"  # áudio do álbum: provável gravação de estúdio
    CLIP = "clip"  # clipe oficial (pode ter intro e efeitos)
    LIVE = "live"  # ao vivo
    COVER = "cover"  # outra pessoa tocando
    OTHER = "other"  # sem pista no título nem no canal
