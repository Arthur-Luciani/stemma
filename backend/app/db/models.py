"""Modelos ORM. Mudou algo aqui → nova migration Alembic (o teste de drift acusa)."""

import uuid
from datetime import datetime
from enum import StrEnum
from typing import TYPE_CHECKING, Any

from sqlalchemy import (
    JSON,
    BigInteger,
    Enum,
    ForeignKey,
    Index,
    MetaData,
    String,
    Text,
    UniqueConstraint,
    Uuid,
    and_,
    case,
    exists,
    false,
    literal,
    select,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, column_property, mapped_column

from app.db.types import UTCDateTime, utcnow
from app.domain.cloud import (
    AUDIO_FILE_KINDS,
    CLOUD_ACCOUNT_ID,
    NO_ACCOUNT_STATES,
    CloudFileKind,
    CloudProvider,
    CloudState,
    LocalState,
    RemoteState,
    SessionStorage,
)
from app.domain.enums import (
    ACTIVE_JOB_STATES,
    CoverSource,
    ExportFormat,
    ExportState,
    JobKind,
    JobState,
    SessionState,
    TempoStatus,
    UpdateComponent,
    UpdateState,
)
from app.domain.presets import MAX_PRESET_NAME_STORED
from app.domain.sections import MAX_SECTION_NAME
from app.domain.setlists import MAX_SETLIST_NAME

NAMING_CONVENTION = {
    "ix": "ix_%(table_name)s_%(column_0_N_name)s",
    "uq": "uq_%(table_name)s_%(column_0_N_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING_CONVENTION)


def _enum[E: StrEnum](enum: type[E], length: int = 16) -> Enum:
    # Guarda o valor (`"ready"`), não o nome (`"READY"`); sem CHECK para facilitar migrations.
    return Enum(
        enum,
        native_enum=False,
        create_constraint=False,
        length=length,
        values_callable=lambda members: [m.value for m in members],
    )


class SessionModel(Base):
    __tablename__ = "sessions"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    code: Mapped[str] = mapped_column(String(16), unique=True)
    source_url: Mapped[str] = mapped_column(Text)
    source_title: Mapped[str | None] = mapped_column(Text)
    source_channel: Mapped[str | None] = mapped_column(Text)
    thumbnail_url: Mapped[str | None] = mapped_column(Text)
    # Ícone da capa em LED (ADR 0021): 16x16 RGB cru, linha a linha, em base64.
    cover: Mapped[str | None] = mapped_column(Text)
    # Origem da capa (ADR 0025); nula sem capa.
    cover_source: Mapped[CoverSource | None] = mapped_column(_enum(CoverSource))
    # Escolhida no Trocar capa: o job (reprocessar) não troca; "Voltar para a automática" zera.
    cover_manual: Mapped[bool] = mapped_column(default=False, server_default=false())
    # Nº (1–9999) da capa gerada, quando ela é a capa.
    cover_seed: Mapped[int | None]
    # Resultado da busca do álbum: {"release_group": str | None, "releases": [{"id", "label"}]}
    # (o 1º é o automático; vazio = buscou e não achou). Nulo = nunca buscou.
    cover_album: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    artist: Mapped[str] = mapped_column(String(200))
    title: Mapped[str] = mapped_column(String(200))
    # Chaves normalizadas (sem acento/caixa) para autocomplete e busca.
    artist_key: Mapped[str] = mapped_column(String(200), index=True)
    search_key: Mapped[str] = mapped_column(Text)
    duration_s: Mapped[float | None]
    state: Mapped[SessionState] = mapped_column(
        _enum(SessionState), default=SessionState.DRAFT, index=True
    )
    progress: Mapped[float] = mapped_column(default=0.0)
    error_code: Mapped[str | None] = mapped_column(String(64))
    error_message: Mapped[str | None] = mapped_column(Text)
    # Áudio original guardado (#153), relativo ao STORAGE_ROOT. Nulo antes do download e nas
    # sessões processadas antes da #153.
    source_audio: Mapped[str | None] = mapped_column(Text)
    # {stem: path relativo ao STORAGE_ROOT}
    stems: Mapped[dict[str, str] | None] = mapped_column(JSON)
    # {"lufs": float | None, "true_peak_db": float | None}
    metrics: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, onupdate=utcnow)
    processed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    # Aberta ou tocada por último (#175): define "menos usada" no orçamento do disco. Nulo =
    # nunca aberta. Renovar NÃO mexe em `updated_at` (não é mudança de biblioteca: não agenda
    # backup).
    last_used_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    # "Manter no PC": nunca liberada pelo orçamento.
    pinned: Mapped[bool] = mapped_column(default=False, server_default=false())
    # Andamento (#212, ADR 0033): medido uma vez e guardado. `bpm_status` nulo = a análise nunca
    # rodou; `none` = rodou e não achou batida clara (`bpm` nulo); `manual` = informado à mão.
    bpm: Mapped[float | None]
    bpm_status: Mapped[TempoStatus | None] = mapped_column(_enum(TempoStatus))
    # As batidas reais (#214, ADR 0034): `{"times": [s, ...], "phase": 0–3}`. Carregadas só quando
    # pedidas (`deferred`: a Biblioteca lista todas as músicas). `has_beats`: nulo = a análise nunca
    # rodou; `False` = rodou e não achou batidas claras (o clique fica indisponível); `True` = há.
    beats: Mapped[dict[str, Any] | None] = mapped_column(JSON, deferred=True)
    has_beats: Mapped[bool | None]
    # Ajuste manual do Tempo 1 (#228, ADR 0034): quantas batidas (0–3) o acento anda em relação à
    # `phase` medida. Separado das batidas; zerado quando elas são refeitas (novo BPM).
    downbeat_offset: Mapped[int] = mapped_column(default=0, server_default="0")

    if TYPE_CHECKING:
        # Onde a música está (ADR 0030): derivado, nunca gravado. Ver o fim do módulo.
        storage: SessionStorage
        # Progresso (0–100) do `cloud_fetch` ativo da música; nulo sem download.
        fetch_progress: float | None


class CounterModel(Base):
    """Sequências nomeadas (ex.: `session_code` → ST-###). Nunca reaproveita valores."""

    __tablename__ = "counters"

    name: Mapped[str] = mapped_column(String(32), primary_key=True)
    value: Mapped[int]


class ExportModel(Base):
    __tablename__ = "exports"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    session_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("sessions.id", ondelete="CASCADE"), index=True
    )
    format: Mapped[ExportFormat] = mapped_column(_enum(ExportFormat))
    # Snapshot do nome do preset no pedido (o preset pode ser renomeado ou excluído depois).
    preset: Mapped[str | None] = mapped_column(String(MAX_PRESET_NAME_STORED))
    # Snapshot dos níveis usados: {stem: {volume, pan, mute, solo}}
    levels: Mapped[dict[str, Any]] = mapped_column(JSON)
    state: Mapped[ExportState] = mapped_column(_enum(ExportState), default=ExportState.QUEUED)
    progress: Mapped[float] = mapped_column(default=0.0)
    path: Mapped[str | None] = mapped_column(Text)
    size_bytes: Mapped[int | None]
    lufs: Mapped[float | None]
    error_code: Mapped[str | None] = mapped_column(String(64))
    error_message: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, onupdate=utcnow)
    finished_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class JobModel(Base):
    """Fila persistente (ADR 0003). Usada a partir da F2a."""

    __tablename__ = "jobs"
    __table_args__ = (Index(None, "state", "created_at"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    kind: Mapped[JobKind] = mapped_column(_enum(JobKind))
    # Nulo nos jobs sem música (nuvem: conexão, backup, reconciliação; ADR 0030).
    session_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("sessions.id", ondelete="CASCADE"), index=True
    )
    export_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("exports.id", ondelete="CASCADE")
    )
    state: Mapped[JobState] = mapped_column(_enum(JobState), default=JobState.QUEUED)
    # Etapa atual (process: downloading/separating) e progresso dela, 0–100.
    stage: Mapped[SessionState | None] = mapped_column(_enum(SessionState))
    progress: Mapped[float] = mapped_column(default=0.0)
    # Stems já gravados no fim da separação (0–4), na ordem de `STEMS` (ADR 0026).
    stems_done: Mapped[int] = mapped_column(default=0, server_default="0")
    attempt: Mapped[int] = mapped_column(default=0)
    # Ordem dentro da lane (menor primeiro; ADR 0030). Os jobs de música ficam em 0.
    priority: Mapped[int] = mapped_column(default=0, server_default="0")
    # Backoff dos erros transitórios: o claim só pega o job depois disso (nulo = já).
    next_attempt_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    # Erros transitórios seguidos (base do backoff); não gastam tentativa.
    retries: Mapped[int] = mapped_column(default=0, server_default="0")
    error_code: Mapped[str | None] = mapped_column(String(64))
    error_message: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, onupdate=utcnow)
    started_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    stage_started_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    # {etapa: segundos} das etapas concluídas; base do ETA (média móvel).
    stage_durations: Mapped[dict[str, float] | None] = mapped_column(JSON)
    finished_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    # Job falho que o usuário tirou do dock (a sessão continua "Falhou").
    dismissed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class SessionEventModel(Base):
    """Log append-only do que aconteceu com cada sessão."""

    __tablename__ = "session_events"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    session_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("sessions.id", ondelete="CASCADE"), index=True
    )
    type: Mapped[str] = mapped_column(String(64))
    payload: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class MixStateModel(Base):
    __tablename__ = "mix_states"

    session_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("sessions.id", ondelete="CASCADE"), primary_key=True
    )
    # {stem: {volume: 0–100, pan: -1..1, mute: bool, solo: bool}}
    stems: Mapped[dict[str, Any]] = mapped_column(JSON)
    # O clique do Treino (#214): {volume: 0–100, mute: bool}. Nulo = o padrão.
    click: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, onupdate=utcnow)


class SectionModel(Base):
    """Trecho da música com nome, A e B (ADR 0022). O loop é o trecho ativo na tela, não salvo."""

    __tablename__ = "session_sections"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    session_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("sessions.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(MAX_SECTION_NAME))
    start_s: Mapped[float]
    end_s: Mapped[float]
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, onupdate=utcnow)


class MixPresetModel(Base):
    """Perfil de som do usuário (global, vale para qualquer música). ADR 0018 e ADR 0023."""

    __tablename__ = "mix_presets"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    # Até 24 letras ao criar ou editar; a coluna aceita os nomes de antes (até 40).
    name: Mapped[str] = mapped_column(String(MAX_PRESET_NAME_STORED), unique=True)
    # Ordem de criação: a dos "Outros" e o desempate do match.
    position: Mapped[int]
    # "Na Mixagem": 0 = o Original (fixo), 1 e 2 = os escolhidos; nulo = Outros.
    mixing_slot: Mapped[int | None] = mapped_column(unique=True)
    # {stem: {volume: 0–100, pan: -1..1, mute: bool, solo: bool}}.
    stems: Mapped[dict[str, Any]] = mapped_column(JSON)
    # O clique do Treino (#214): {volume: 0–100, mute: bool}. Nulo = o padrão.
    click: Mapped[dict[str, Any] | None] = mapped_column(JSON)


class SystemUpdateModel(Base):
    """Atualização do Stemma (ADR 0015) ou só do yt-dlp (ADR 0016). Quem grava `running` é o
    backend (pedido pelo app) ou o CLI (tarefa diária do yt-dlp); o CLI, rodado pela tarefa
    agendada no fim, grava o resultado."""

    __tablename__ = "system_updates"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    component: Mapped[UpdateComponent] = mapped_column(
        _enum(UpdateComponent), default=UpdateComponent.APP, server_default=UpdateComponent.APP
    )
    from_version: Mapped[str] = mapped_column(String(32))
    target_version: Mapped[str] = mapped_column(String(32))
    state: Mapped[UpdateState] = mapped_column(_enum(UpdateState), default=UpdateState.RUNNING)
    message: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    finished_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class SetlistModel(Base):
    """Repertório: músicas em ordem para um ensaio ou show (ADR 0029)."""

    __tablename__ = "setlists"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    # Único sem caixa e sem espaços em volta (o service confere).
    name: Mapped[str] = mapped_column(String(MAX_SETLIST_NAME))
    # "Deixar o repertório no PC" (#175): as músicas dele nunca saem do PC.
    keep_local: Mapped[bool] = mapped_column(default=False, server_default=false())
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, onupdate=utcnow)


class SetlistItemModel(Base):
    """Música num repertório, na ordem do show. Excluir a música a tira dos repertórios."""

    __tablename__ = "setlist_items"

    setlist_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("setlists.id", ondelete="CASCADE"), primary_key=True
    )
    session_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("sessions.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    # 0, 1, 2… na ordem do show. Pode ter buracos depois de excluir uma música; a ordem vale.
    position: Mapped[int]


class CloudAccountModel(Base):
    """Conta da nuvem conectada (ADR 0030): no máximo uma linha, `id = 1`, criada pela migration.

    O token **não** fica aqui (o banco vai para a nuvem como backup): só o estado da conexão.
    O refresh token mora cifrado em `<STORAGE_ROOT>/secrets` (`TokenVault`)."""

    __tablename__ = "cloud_accounts"

    id: Mapped[int] = mapped_column(primary_key=True)
    provider: Mapped[CloudProvider] = mapped_column(
        _enum(CloudProvider, 32), default=CloudProvider.GOOGLE_DRIVE
    )
    state: Mapped[CloudState] = mapped_column(_enum(CloudState), default=CloudState.DISCONNECTED)
    account_email: Mapped[str | None] = mapped_column(String(320))
    account_name: Mapped[str | None] = mapped_column(String(200))
    # Pasta `Stemma/` no Drive (achada de novo por appProperties se sumir).
    root_folder_id: Mapped[str | None] = mapped_column(String(128))
    # UUID desta instalação, gravado no manifesto: um Drive, uma instalação (ADR 0030, regra 5).
    install_id: Mapped[uuid.UUID] = mapped_column(Uuid, default=uuid.uuid4)
    # Só durante o `connecting`: o `device_code` expira em minutos e é zerado ao terminar.
    device_code: Mapped[str | None] = mapped_column(Text)
    user_code: Mapped[str | None] = mapped_column(String(32))
    verification_url: Mapped[str | None] = mapped_column(Text)
    code_expires_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    code_interval_s: Mapped[int | None]
    last_error_code: Mapped[str | None] = mapped_column(String(64))
    last_error_message: Mapped[str | None] = mapped_column(Text)
    connected_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    last_backup_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    # Impressão digital da biblioteca no último backup: sem mudança, o backup espera o diário.
    last_backup_fingerprint: Mapped[str | None] = mapped_column(String(64))
    last_backup_name: Mapped[str | None] = mapped_column(String(64))
    last_backup_size: Mapped[int | None]
    last_reconcile_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    # `403 storageQuotaExceeded` (#174): os envios pausam até a reconciliação ver espaço livre
    # no Drive ou a pessoa pedir "Tentar de novo".
    uploads_paused_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    # Uso e limite do Drive inteiro (`about.storageQuota`), lidos na reconciliação. Limite nulo
    # = sem limite (contas pagas ilimitadas).
    drive_usage_bytes: Mapped[int | None] = mapped_column(BigInteger)
    drive_limit_bytes: Mapped[int | None] = mapped_column(BigInteger)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, onupdate=utcnow)


class AppSettingModel(Base):
    """Ajustes do app guardados no banco (chave → valor JSON), como `local_budget_bytes`
    (ADR 0030). Separados da conta para sobreviver a desconectar e reconectar."""

    __tablename__ = "app_settings"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[Any] = mapped_column(JSON)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, onupdate=utcnow)


class CloudFileModel(Base):
    """Um arquivo sincronizável de uma música (ADR 0030, seção 4; #174).

    `session_id` vira nulo quando a música é excluída (`ON DELETE SET NULL`): a linha órfã é o
    que o `cloud_trash` manda para a lixeira do Drive, e só sai do banco depois disso. O
    `cleanup` (ADR 0010) nunca apaga um arquivo que esteja aqui."""

    __tablename__ = "cloud_files"
    __table_args__ = (UniqueConstraint("session_id", "kind", "name"),)

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    session_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("sessions.id", ondelete="SET NULL"), index=True
    )
    kind: Mapped[CloudFileKind] = mapped_column(_enum(CloudFileKind))
    # `vocals`, `drums`… nos stems e peaks; `cover`, `cover.auto`… nas capas; vazio no original.
    name: Mapped[str] = mapped_column(String(32), default="", server_default="")
    # Relativo ao STORAGE_ROOT (helper único do `Storage`).
    rel_path: Mapped[str] = mapped_column(Text)
    # Do arquivo do PC quando foi conferido.
    size_bytes: Mapped[int | None] = mapped_column(BigInteger)
    md5: Mapped[str | None] = mapped_column(String(32))
    local_state: Mapped[LocalState] = mapped_column(
        _enum(LocalState), default=LocalState.PRESENT, server_default=LocalState.PRESENT
    )
    remote_state: Mapped[RemoteState] = mapped_column(
        _enum(RemoteState), default=RemoteState.NONE, server_default=RemoteState.NONE
    )
    remote_id: Mapped[str | None] = mapped_column(String(128), unique=True)
    remote_md5: Mapped[str | None] = mapped_column(String(32))
    # Sessão *resumable* em andamento: um restart retoma do byte em que o Drive parou.
    upload_uri: Mapped[str | None] = mapped_column(Text)
    upload_offset: Mapped[int] = mapped_column(BigInteger, default=0, server_default="0")
    uploaded_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    verified_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, onupdate=utcnow)
    last_error_code: Mapped[str | None] = mapped_column(String(64))


class PracticePlanModel(Base):
    """A sequência que o PC montou para uma tentativa (ADR 0040, #327).

    `sounds` e `notes` ficam como foram para o celular: a tentativa cita cada som pela posição na
    lista, e o resultado se recalcula mesmo que o rudimento ou o perfil da bateria mudem depois."""

    __tablename__ = "practice_plans"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    rudiment: Mapped[int]
    bpm: Mapped[int]
    bars: Mapped[int]
    # `drum_midi` ou `speaker`.
    output: Mapped[str] = mapped_column(String(16))
    # O `id` do perfil da bateria; `None` no alto-falante.
    profile: Mapped[str | None] = mapped_column(String(32))
    slot_ms: Mapped[float]
    # [{t_ms, kind, strong, count_in, midi?}] em ordem de tempo.
    sounds: Mapped[list[Any]] = mapped_column(JSON)
    # [{k, t_ms, hand, accent}] em ordem.
    notes: Mapped[list[Any]] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class PracticeAttemptModel(Base):
    """Uma tentativa da Prática (ADR 0039, "Guardar e recalcular"; #295).

    As batidas brutas ficam guardadas para recalcular o resultado quando a análise mudar
    (`analysis_version`). `clean` repete o veredito do resultado para o BPM limpo sair numa
    consulta direta; os agregados são calculados na hora."""

    __tablename__ = "practice_attempts"
    __table_args__ = (Index("ix_practice_attempts_rudiment_created_at", "rudiment", "created_at"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    # Número do rudimento na lista dos 40 da PAS.
    rudiment: Mapped[int]
    bpm: Mapped[int]
    # `midi` ou `microphone` (a porta de entrada).
    input: Mapped[str] = mapped_column(String(16))
    bars_requested: Mapped[int]
    bars_played: Mapped[int]
    played_ms: Mapped[float]
    # Instante do primeiro tempo no relógio de `hits`: o do `AudioContext` no formato de antes, 0
    # nas tentativas com o bruto guardado (#328), em que `hits` já conta do primeiro tempo.
    t0_ms: Mapped[float]
    # Latência da calibração, já descontada das batidas.
    latency_ms: Mapped[float | None]
    # `speaker` ou `bluetooth`, nas tentativas de antes do bruto; com ele, a saída está em
    # `clock_sync.output`, e aqui fica o padrão. Nada lê: é o registro de quais tentativas da
    # `analysis_version` 1 tiveram o tempo medido em volta do atraso do som (ADR 0040, #329).
    audio_output: Mapped[str] = mapped_column(
        String(16), default="speaker", server_default="speaker"
    )
    # [{t, force?, piece?, zone?}] no relógio de `t0_ms`: como chegaram, no formato de antes; já
    # corrigidas pelo ClockSync, com o bruto (que fica em `practice_attempt_raws`).
    hits: Mapped[list[Any]] = mapped_column(JSON)
    # O que o ClockSync fez (`ClockSyncReport`); vazio nas tentativas sem o bruto.
    clock_sync: Mapped[dict[str, Any] | None] = mapped_column(JSON(none_as_null=True))
    result: Mapped[dict[str, Any]] = mapped_column(JSON)
    clean: Mapped[bool]
    analysis_version: Mapped[int]
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class PracticeAttemptRawModel(Base):
    """O bruto de uma tentativa (ADR 0040, #328): o que o celular registrou, sem mexer em nada.

    Com ele, o plano e a calibração, o resultado se recalcula do zero. Fica numa tabela à parte
    porque é grande e só interessa para refazer a conta."""

    __tablename__ = "practice_attempt_raws"

    attempt_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("practice_attempts.id", ondelete="CASCADE"), primary_key=True
    )
    plan_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("practice_plans.id"))
    # O corpo do `POST /api/practice/attempts` (`DrumAttemptCreate` ou `SpeakerAttemptCreate`).
    data: Mapped[dict[str, Any]] = mapped_column(JSON)


class PracticeCalibrationModel(Base):
    """Uma calibração da Prática (ADR 0040, #330): a constante de ida e volta de um celular com uma
    saída.

    O celular guarda o `id` e o cita em cada tentativa. Calibrar de novo cria outra linha e nenhuma
    muda depois, para as tentativas antigas se recalcularem com a constante que usaram."""

    __tablename__ = "practice_calibrations"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    # `drum_midi` ou `speaker`.
    output: Mapped[str] = mapped_column(String(16))
    # O `id` do perfil da bateria; `None` no alto-falante.
    profile: Mapped[str | None] = mapped_column(String(32))
    # O que se soma às batidas: negativa quando elas chegam depois.
    constant_ms: Mapped[float]
    spread_ms: Mapped[float]
    # O corpo do `POST /api/practice/calibrations`, como veio.
    data: Mapped[dict[str, Any]] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class PracticeDrumSetupModel(Base):
    """Uma conversa de preparo da bateria (ADR 0040, #331): o kit da Prática e os sons dela.

    `originals` diz como a bateria estava antes de o app mexer e passa de um preparo para o outro.
    Fica aqui, fora da bateria e do celular, porque ela continua no kit da Prática quando o
    Bluetooth cai."""

    __tablename__ = "practice_drum_setups"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    # O `id` do perfil da bateria.
    profile: Mapped[str] = mapped_column(String(32))
    # O nome com que o aparelho se apresentou.
    device_name: Mapped[str] = mapped_column(String(128))
    # {nome: número}, que só o perfil entende: os do preparo anterior, e os deste até aqui.
    known: Mapped[dict[str, int]] = mapped_column(JSON)
    originals: Mapped[dict[str, int]] = mapped_column(JSON)
    # As respostas da bateria a cada passo, em hexadecimal: a conversa se refaz delas.
    replies: Mapped[list[list[str]]] = mapped_column(JSON)
    done: Mapped[bool] = mapped_column(default=False)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


def _session_storage_expression() -> Any:
    """`sessions.storage` (ADR 0030, seção 4), calculado no SELECT de cada sessão:

    - `local_only`: sem conta, ou algum arquivo sem cópia conferida (`none`, `stale`…);
    - `downloading` / `uploading`: há `cloud_fetch` / `cloud_upload` ativo da música;
    - `cloud_only`: todos conferidos e algum original ou stem fora do PC;
    - `local`: todos conferidos e no PC.

    Uma expressão SQL (e não um campo gravado) para nunca divergir de `cloud_files`."""
    sid = SessionModel.id
    files = CloudFileModel

    def active_job(kind: JobKind) -> Any:
        return (
            exists()
            .where(
                JobModel.session_id == sid,
                JobModel.kind == kind,
                JobModel.state.in_(ACTIVE_JOB_STATES),
            )
            .correlate_except(JobModel)
        )

    # Correlação explícita: a sessão vem da consulta de fora, mesmo quando ela também lê
    # `jobs` ou `cloud_files` (o dock, a lista de problemas da nuvem).
    no_account = (
        exists()
        .where(
            CloudAccountModel.id == CLOUD_ACCOUNT_ID,
            CloudAccountModel.state.in_(NO_ACCOUNT_STATES),
        )
        .correlate_except(CloudAccountModel)
    )
    has_files = exists().where(files.session_id == sid).correlate_except(files)
    unverified = (
        exists()
        .where(files.session_id == sid, files.remote_state != RemoteState.VERIFIED)
        .correlate_except(files)
    )
    audio_absent = (
        exists()
        .where(
            and_(
                files.session_id == sid,
                files.kind.in_(AUDIO_FILE_KINDS),
                files.local_state == LocalState.ABSENT,
            )
        )
        .correlate_except(files)
    )
    return case(
        (no_account, literal(SessionStorage.LOCAL_ONLY.value)),
        (active_job(JobKind.CLOUD_FETCH), literal(SessionStorage.DOWNLOADING.value)),
        (active_job(JobKind.CLOUD_UPLOAD), literal(SessionStorage.UPLOADING.value)),
        (~has_files | unverified, literal(SessionStorage.LOCAL_ONLY.value)),
        (audio_absent, literal(SessionStorage.CLOUD_ONLY.value)),
        else_=literal(SessionStorage.LOCAL.value),
    )


def _fetch_progress_expression() -> Any:
    """Progresso do `cloud_fetch` ativo da música (a barra do mixer)."""
    return (
        select(JobModel.progress)
        .where(
            JobModel.session_id == SessionModel.id,
            JobModel.kind == JobKind.CLOUD_FETCH,
            JobModel.state.in_(ACTIVE_JOB_STATES),
        )
        .correlate_except(JobModel)
        .limit(1)
        .scalar_subquery()
    )


SessionModel.storage = column_property(_session_storage_expression())  # type: ignore[assignment]
SessionModel.fetch_progress = column_property(_fetch_progress_expression())  # type: ignore[assignment]
