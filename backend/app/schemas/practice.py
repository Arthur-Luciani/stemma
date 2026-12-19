import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.domain.practice.analysis import Resultado
from app.domain.practice.constants import MAX_BARS, MAX_BPM, MAX_HITS, MIN_BPM, Entrada
from app.domain.rudiments import RUDIMENTS, Familia


class EnfeiteOut(BaseModel):
    """Notas de enfeite logo antes da principal: `n` 1 = flam, 2 = drag."""

    mao: Literal["R", "L"]
    n: int


class NotaOut(BaseModel):
    """Uma nota principal do ciclo. A pausa é a posição da grade sem nota."""

    pos: int
    mao: Literal["R", "L"]
    acento: bool = False
    enfeite: EnfeiteOut | None = None
    rufo: bool = False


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
    nome: str
    familia: Familia
    grade: int
    tempos: int
    notas: list[NotaOut]
    progress: RudimentProgressOut


class RudimentListOut(BaseModel):
    items: list[RudimentOut]


class HitIn(BaseModel):
    """Uma batida bruta (ADR 0039): o instante e o que a porta mede. Sem medida, fica ausente."""

    model_config = ConfigDict(extra="forbid")

    # ms no relógio do `AudioContext` da tentativa, já sem a latência da calibração.
    t: Annotated[float, Field(allow_inf_nan=False)]
    forca: Annotated[float, Field(ge=0, le=1)] | None = None
    peca: Annotated[str, Field(max_length=32)] | None = None
    zona: Literal["pele", "aro"] | None = None


class PracticeAttemptCreate(BaseModel):
    """A tentativa montada no celular ao fim (ADR 0039, "O que vai para o PC ao fim")."""

    model_config = ConfigDict(extra="forbid")

    rudiment: Annotated[int, Field(ge=1, le=len(RUDIMENTS))]
    bpm: Annotated[int, Field(ge=MIN_BPM, le=MAX_BPM)]
    input: Entrada
    bars_requested: Annotated[int, Field(ge=1, le=MAX_BARS)]
    bars_played: Annotated[int, Field(ge=1, le=MAX_BARS)]
    played_ms: Annotated[float, Field(ge=0, allow_inf_nan=False)]
    # Instante do primeiro tempo depois da contagem, no mesmo relógio das batidas.
    t0_ms: Annotated[float, Field(allow_inf_nan=False)]
    latency_ms: Annotated[float, Field(allow_inf_nan=False)] | None = None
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
    input: Entrada
    bars_requested: int
    bars_played: int
    played_ms: float
    latency_ms: float | None
    created_at: datetime
    analysis_version: int
    clean: bool
    # O BPM limpo do rudimento antes desta tentativa, e se ela o superou ("BPM limpo novo").
    clean_bpm_before: int | None
    new_clean_bpm: bool
    result: Resultado
