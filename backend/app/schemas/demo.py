"""Carga da demo (`docs/demo/biblioteca.json`): a biblioteca fixa dos prints do README e do site.

Só metadados e desenhos: título, artista, datas, o ícone da capa em LED, as ondas de cada stem,
trechos, mix, BPM e batidas. O áudio das músicas não entra (tem dono); o `demo-seed` grava
silêncio no lugar, com a duração de cada uma.
"""

from typing import Annotated

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator

from app.domain.enums import CoverSource, Stem, TempoStatus, VideoKind
from app.domain.sections import MAX_SECTION_NAME
from app.domain.setlists import MAX_SETLIST_NAME
from app.schemas.mix import MixStateIn

DEMO_FORMAT = 1
# Ondas guardadas em bytes (0–255 por ponto) em base64: 4x menor que a lista de números.
PEAK_LEVELS = 255


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class DemoSearchResult(_Strict):
    source_url: str
    source_title: str
    source_channel: str | None = None
    duration_s: float | None = None
    artist: str
    title: str
    kind: VideoKind = VideoKind.OTHER


class DemoSearch(_Strict):
    """O que a tela Adicionar mostra: a busca digitada e os resultados (sem rede nem thumbs)."""

    query: str
    results: list[DemoSearchResult]


class DemoBeats(_Strict):
    times: list[float]
    phase: Annotated[int, Field(ge=0, le=3)] = 0


class DemoSection(_Strict):
    name: Annotated[str, Field(min_length=1, max_length=MAX_SECTION_NAME)]
    start_s: Annotated[float, Field(ge=0)]
    end_s: float


class DemoSession(_Strict):
    code: Annotated[str, Field(pattern=r"^ST-\d{3,}$")]
    artist: str
    title: str
    source_url: str
    source_title: str | None = None
    source_channel: str | None = None
    duration_s: Annotated[float, Field(gt=0)]
    created_at: AwareDatetime
    processed_at: AwareDatetime
    last_used_at: AwareDatetime | None = None
    pinned: bool = False
    # Ícone 16x16 RGB em base64 (ADR 0021).
    cover: str | None = None
    cover_source: CoverSource | None = None
    metrics: dict[str, float | None] | None = None
    bpm: float | None = None
    bpm_status: TempoStatus | None = None
    beats: DemoBeats | None = None
    downbeat_offset: Annotated[int, Field(ge=0, le=3)] = 0
    # Onda de cada stem: bytes 0–255 em base64, espalhados pela duração.
    peaks: dict[Stem, str]
    sections: list[DemoSection] = []
    mix: MixStateIn | None = None

    @field_validator("peaks")
    @classmethod
    def _all_stems(cls, value: dict[Stem, str]) -> dict[Stem, str]:
        missing = [s.value for s in Stem if s not in value]
        if missing:
            raise ValueError(f"faltam as ondas dos stems: {', '.join(missing)}")
        return value


class DemoSetlist(_Strict):
    name: Annotated[str, Field(min_length=1, max_length=MAX_SETLIST_NAME)]
    codes: list[str]


class DemoFixture(_Strict):
    format: int = DEMO_FORMAT
    # O "agora" do cenário: os prints congelam o relógio do navegador nele ("ontem", "há 3 dias").
    now: AwareDatetime
    search: DemoSearch | None = None
    sessions: list[DemoSession]
    setlists: list[DemoSetlist] = []

    @field_validator("format")
    @classmethod
    def _known_format(cls, value: int) -> int:
        if value != DEMO_FORMAT:
            raise ValueError(f"formato {value} desconhecido (esperado {DEMO_FORMAT})")
        return value
