import uuid
from datetime import datetime
from typing import Annotated

from pydantic import (
    AnyHttpUrl,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)

from app.domain.cloud import SessionStorage
from app.domain.enums import MAX_BPM, MIN_BPM, CoverSource, SessionState, Stem, TempoStatus

ShortText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
OptionalText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] | None


class SessionCreate(BaseModel):
    """Rascunho de sessão: fonte escolhida em Descobrir + identidade confirmada."""

    model_config = ConfigDict(extra="forbid")

    source_url: AnyHttpUrl
    source_title: OptionalText = None
    source_channel: OptionalText = None
    thumbnail_url: AnyHttpUrl | None = None
    duration_s: Annotated[float, Field(ge=0)] | None = None
    artist: ShortText
    title: ShortText


class SessionSourceReplace(SessionCreate):
    """Outro vídeo para uma sessão que falhou (#82): fonte nova + identidade confirmada."""


class TempoIn(BaseModel):
    """O BPM que o usuário informa quando a detecção não achou (ou errou) o andamento."""

    model_config = ConfigDict(extra="forbid")

    bpm: Annotated[float, Field(ge=MIN_BPM, le=MAX_BPM)]


class BeatsOut(BaseModel):
    """As batidas reais da música (#214): instantes em segundos e qual delas, módulo 4, abre o
    compasso. O clique toca em cada uma, na velocidade que estiver."""

    times: list[float]
    phase: int


class DownbeatIn(BaseModel):
    """Onde cai o Tempo 1 (#228): quantas batidas (0–3) depois da fase medida."""

    model_config = ConfigDict(extra="forbid")

    offset: Annotated[int, Field(strict=True, ge=0, lt=4)]


class SessionPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    artist: ShortText | None = None
    title: ShortText | None = None
    # "Manter no PC" (#175): nunca liberada pelo orçamento do disco.
    pinned: bool | None = None

    @model_validator(mode="after")
    def _at_least_one(self) -> "SessionPatch":
        if self.artist is None and self.title is None and self.pinned is None:
            raise ValueError("informe artista, título ou pinned")
        return self


class SessionMetrics(BaseModel):
    """Loudness do áudio original (medido com `loudnorm`); nulo se não deu para medir."""

    lufs: float | None
    true_peak_db: float | None


class SessionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    code: str
    source_url: str
    source_title: str | None
    source_channel: str | None
    thumbnail_url: str | None
    # Capa em LED (ADR 0021): 16x16 LEDs em RGB cru (768 bytes, linha a linha, de cima para
    # baixo), em base64. Nula sem thumb ou antes do download. O tratamento de cor é do app.
    cover: str | None
    # De onde veio a capa (ADR 0025); nula sem capa.
    cover_source: CoverSource | None
    # Escolhida no Trocar capa (o job não troca).
    cover_manual: bool
    # Nº da capa gerada (1–9999), quando ela é a capa.
    cover_seed: int | None
    artist: str
    title: str
    duration_s: float | None
    state: SessionState
    progress: float
    error_code: str | None
    error_message: str | None
    # Só quais stems existem; arquivos em /api/sessions/{id}/stems/{stem} e /peaks.
    stems: list[Stem]
    metrics: SessionMetrics | None
    # Onde a música está (ADR 0030, #174), derivado de `cloud_files` e dos jobs de nuvem.
    storage: SessionStorage
    # Progresso (0–100) do download da nuvem; nulo quando não há download (o mixer, #175).
    fetch_progress: float | None
    # "Manter no PC" e o último uso (abrir o mixer ou tocar).
    pinned: bool
    last_used_at: datetime | None
    # Andamento (#212): `bpm_status` nulo = ainda não medido; `none` = sem batida clara.
    bpm: float | None
    bpm_status: TempoStatus | None
    # As batidas reais (#214; vão por `GET /beats`): nulo = ainda não analisadas; `False` = a
    # análise não achou batidas claras (clique indisponível); `True` = o clique está disponível.
    has_beats: bool | None
    # Ajuste manual do Tempo 1 (#228): 0–3 batidas além da fase medida (0 = como detectado).
    downbeat_offset: int
    created_at: datetime
    updated_at: datetime
    processed_at: datetime | None

    @field_validator("stems", mode="before")
    @classmethod
    def _stem_names(cls, value: dict[str, str] | list[str] | None) -> list[str]:
        if value is None:
            return []
        names = value.keys() if isinstance(value, dict) else value
        return [s.value for s in Stem if s.value in names]


class SessionListOut(BaseModel):
    items: list[SessionOut]
    total: int
    # Contagem por estado com a busca e o artista aplicados (sem o filtro de estado).
    counts: dict[SessionState, int]
    # Num repertório (`setlist`): o nº de cada sessão na ordem do show (1, 2, 3…), por id.
    show_order: dict[uuid.UUID, int] | None = None
