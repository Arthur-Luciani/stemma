import uuid
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

from app.domain.enums import Stem
from app.domain.presets import MAX_PRESET_NAME, MIXING_SLOTS
from app.schemas.mix import ClickMix

# O limite vale ao criar ou editar; nomes antigos maiores só saem do banco (ADR 0023).
# Os espaços saem antes de conferir o tamanho: "   " é vazio e 24 letras com espaços em volta cabem.
PresetName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_PRESET_NAME)
]


class PresetStem(BaseModel):
    """Nível de um stem no preset. O solo também é salvo: aplicar o preset o restaura."""

    model_config = ConfigDict(extra="forbid")

    volume: Annotated[float, Field(ge=0, le=100)] = 100
    pan: Annotated[float, Field(ge=-1, le=1)] = 0
    mute: bool = False
    solo: bool = False


def _all_stems(value: dict[Stem, PresetStem]) -> dict[Stem, PresetStem]:
    missing = [s.value for s in Stem if s not in value]
    if missing:
        raise ValueError(f"faltam os stems: {', '.join(missing)}")
    return value


class PresetCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: PresetName
    stems: dict[Stem, PresetStem]
    # O clique (#214): opcional, para um app antigo aberto não falhar.
    click: ClickMix = Field(default_factory=ClickMix)

    _stems = field_validator("stems")(_all_stems)


class PresetUpdate(BaseModel):
    """Só os campos enviados mudam. O Original não se edita."""

    model_config = ConfigDict(extra="forbid")

    name: PresetName | None = None
    stems: dict[Stem, PresetStem] | None = None
    click: ClickMix | None = None

    @field_validator("stems")
    @classmethod
    def _stems(cls, value: dict[Stem, PresetStem] | None) -> dict[Stem, PresetStem] | None:
        return None if value is None else _all_stems(value)


class PresetMixing(BaseModel):
    """Os presets "Na Mixagem" além do Original, na ordem (até 2)."""

    model_config = ConfigDict(extra="forbid")

    ids: Annotated[list[uuid.UUID], Field(max_length=MIXING_SLOTS)]


class PresetOut(BaseModel):
    id: uuid.UUID
    name: str
    position: int
    # 0 = o Original (fixo), 1 e 2 = os escolhidos "Na Mixagem"; nulo = Outros.
    mixing_slot: int | None
    stems: dict[Stem, PresetStem]
    click: ClickMix


class PresetListOut(BaseModel):
    # O Original, os 2 da Mixagem e os Outros na ordem de criação.
    items: list[PresetOut]
