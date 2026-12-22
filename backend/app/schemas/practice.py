import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.domain.practice.analysis import AttemptResult
from app.domain.practice.constants import (
    MAX_BARS,
    MAX_BPM,
    MAX_HITS,
    MIN_BPM,
    AudioOutput,
    PortId,
    SoundOutput,
    Zone,
)
from app.domain.practice.drums.profile import SoundKind
from app.domain.practice.history import HistoryTrends
from app.domain.rudiments import RUDIMENTS, RudimentFamily


class GraceOut(BaseModel):
    """Notas de enfeite logo antes da principal: `n` 1 = flam, 2 = drag."""

    hand: Literal["R", "L"]
    n: int


class RudimentNoteOut(BaseModel):
    """Uma nota principal do ciclo. A pausa é a posição da grade sem nota."""

    pos: int
    hand: Literal["R", "L"]
    accent: bool = False
    grace: GraceOut | None = None
    buzz: bool = False


class CleanMark(BaseModel):
    """A primeira tentativa limpa: é dela que a evolução conta ("+16 BPM desde 10/11")."""

    bpm: int
    at: datetime


class LastAttempt(BaseModel):
    id: uuid.UUID
    at: datetime
    bpm: int
    clean: bool


class RudimentProgressOut(BaseModel):
    """O treino de um rudimento, calculado na hora a partir das tentativas guardadas."""

    attempts: int = 0
    # O maior BPM entre as tentativas limpas.
    clean_bpm: int | None = None
    first_clean: CleanMark | None = None
    last_attempt: LastAttempt | None = None


class RudimentOut(BaseModel):
    n: int
    name: str
    family: RudimentFamily
    grid: int
    beats: int
    notes: list[RudimentNoteOut]
    progress: RudimentProgressOut


class RudimentListOut(BaseModel):
    items: list[RudimentOut]


class PracticePlanCreate(BaseModel):
    """O pedido da sequência de uma tentativa (ADR 0040, "A sequência é montada no PC")."""

    model_config = ConfigDict(extra="forbid")

    rudiment: Annotated[int, Field(ge=1, le=len(RUDIMENTS))]
    bpm: Annotated[int, Field(ge=MIN_BPM, le=MAX_BPM)]
    # Em compassos: a duração em minutos já chega convertida.
    bars: Annotated[int, Field(ge=1, le=MAX_BARS)]
    output: SoundOutput
    # O perfil da bateria que vai tocar; só com `drum_midi`.
    profile: Annotated[str, Field(max_length=32)] | None = None

    @model_validator(mode="after")
    def _profile_goes_with_drum(self) -> "PracticePlanCreate":
        if (self.output == "drum_midi") != (self.profile is not None):
            raise ValueError("profile é obrigatório com drum_midi e não existe com speaker")
        return self


class PlannedSoundOut(BaseModel):
    """Um som da sequência. A tentativa cita cada um pela posição na lista."""

    # ms desde o primeiro tempo; negativo na contagem e no enfeite da primeira nota.
    t_ms: float
    # Com o clique desligado, o celular pula os `click`; a lista não muda.
    kind: SoundKind
    # O tempo 1 no clique, o acento no rudimento.
    strong: bool
    # Do compasso da contagem: não conta nota nem vai para a análise.
    count_in: bool
    # Os bytes prontos para a bateria, em hexadecimal ("99 39 7F"); ausente no alto-falante.
    midi: str | None = None


class PlannedNoteOut(BaseModel):
    """Uma nota principal esperada."""

    k: int
    t_ms: float
    hand: Literal["R", "L"]
    accent: bool


class PracticePlanOut(BaseModel):
    """A sequência inteira da tentativa, para tocar sem depender da rede."""

    plan_id: uuid.UUID
    bpm: int
    # ms de uma casa da grade.
    slot_ms: float
    sounds: list[PlannedSoundOut]
    notes: list[PlannedNoteOut]


class HitIn(BaseModel):
    """Uma batida bruta (ADR 0039): o instante e o que a porta mede. Sem medida, fica ausente."""

    model_config = ConfigDict(extra="forbid")

    # ms no relógio do `AudioContext` da tentativa, já sem a latência da calibração.
    t: Annotated[float, Field(allow_inf_nan=False)]
    force: Annotated[float, Field(ge=0, le=1)] | None = None
    piece: Annotated[str, Field(max_length=32)] | None = None
    zone: Zone | None = None


class PracticeAttemptCreate(BaseModel):
    """A tentativa montada no celular ao fim (ADR 0039, "O que vai para o PC ao fim")."""

    model_config = ConfigDict(extra="forbid")

    rudiment: Annotated[int, Field(ge=1, le=len(RUDIMENTS))]
    bpm: Annotated[int, Field(ge=MIN_BPM, le=MAX_BPM)]
    input: PortId
    bars_requested: Annotated[int, Field(ge=1, le=MAX_BARS)]
    bars_played: Annotated[int, Field(ge=1, le=MAX_BARS)]
    played_ms: Annotated[float, Field(ge=0, allow_inf_nan=False)]
    # Instante do primeiro tempo depois da contagem, no mesmo relógio das batidas.
    t0_ms: Annotated[float, Field(allow_inf_nan=False)]
    latency_ms: Annotated[float, Field(allow_inf_nan=False)] | None = None
    # Por onde o som saiu: com `bluetooth`, o tempo é medido em volta do atraso do som.
    audio_output: AudioOutput = "speaker"
    hits: Annotated[list[HitIn], Field(max_length=MAX_HITS)]

    @model_validator(mode="after")
    def _played_within_requested(self) -> "PracticeAttemptCreate":
        if self.bars_played > self.bars_requested:
            raise ValueError("bars_played maior que bars_requested")
        return self


class PracticeAttemptOut(BaseModel):
    """Uma tentativa guardada, com o resultado completo da análise."""

    id: uuid.UUID
    rudiment: int
    bpm: int
    input: PortId
    bars_requested: int
    bars_played: int
    played_ms: float
    latency_ms: float | None
    audio_output: AudioOutput
    created_at: datetime
    analysis_version: int
    clean: bool
    # O BPM limpo do rudimento antes desta tentativa, e se ela o superou ("BPM limpo novo").
    clean_bpm_before: int | None
    new_clean_bpm: bool
    result: AttemptResult


class PracticeAttemptItemOut(BaseModel):
    """Uma tentativa nas listas do histórico e do Seu treino (#297): o que as linhas e os gráficos
    mostram, sem o resultado inteiro (que abre na tela da tentativa)."""

    id: uuid.UUID
    rudiment: int
    bpm: int
    input: PortId
    created_at: datetime
    clean: bool
    # Subiu o BPM limpo do rudimento quando foi tocada.
    new_clean_bpm: bool
    played_ms: float
    pct_in_time: float
    # Firmeza (±ms) e a média de cada mão; `None` sem batida bastante.
    firmness_ms: float | None
    right_ms: float | None
    left_ms: float | None
    accents: int
    # `None` quando a porta não mediu a força.
    accents_strong: int | None
    strong_misplaced: int | None


class RudimentHistoryOut(BaseModel):
    """O cartão e as tendências do histórico de um rudimento."""

    attempts: int
    clean_attempts: int
    # Tempo tocando: a soma da duração tocada das tentativas.
    played_ms: float
    first_at: datetime
    clean_bpm: int | None
    first_clean: CleanMark | None
    trends: HistoryTrends


class PracticeAttemptListOut(BaseModel):
    """As tentativas, da mais nova à mais antiga. Com `rudiment`, vem também o histórico dele
    (`None` se ainda não foi tocado)."""

    items: list[PracticeAttemptItemOut]
    history: RudimentHistoryOut | None
