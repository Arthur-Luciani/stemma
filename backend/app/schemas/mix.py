from datetime import datetime
from typing import Annotated, Any

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.domain.enums import Stem

_LEGACY_LOOP_KEYS = frozenset({"loop_a_s", "loop_b_s"})


class StemMix(BaseModel):
    model_config = ConfigDict(extra="forbid")

    volume: Annotated[float, Field(ge=0, le=100)] = 100
    pan: Annotated[float, Field(ge=-1, le=1)] = 0
    mute: bool = False
    solo: bool = False


class ClickMix(BaseModel):
    """O clique do Treino (#214): só volume e mudo. Não é um stem: fica fora do solo e do export."""

    model_config = ConfigDict(extra="forbid")

    volume: Annotated[float, Field(ge=0, le=100)] = 70
    mute: bool = False


class MixStateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    stems: dict[Stem, StemMix]
    # Opcional: um app antigo ainda aberto não manda o clique e não pode falhar por isso.
    click: ClickMix = Field(default_factory=ClickMix)

    @model_validator(mode="before")
    @classmethod
    def _drop_legacy_loop(cls, data: Any) -> Any:
        # O loop saiu do mix (ADR 0022). Um app antigo ainda aberto manda `loop_a_s`/`loop_b_s`
        # até recarregar; o save não pode falhar por isso.
        if isinstance(data, dict) and ("loop_a_s" in data or "loop_b_s" in data):
            return {k: v for k, v in data.items() if k not in _LEGACY_LOOP_KEYS}
        return data

    @field_validator("stems")
    @classmethod
    def _all_stems(cls, value: dict[Stem, StemMix]) -> dict[Stem, StemMix]:
        missing = [s.value for s in Stem if s not in value]
        if missing:
            raise ValueError(f"faltam os stems: {', '.join(missing)}")
        return value


class MixStateOut(MixStateIn):
    # Nulo quando a sessão ainda não tem mix salvo (valores padrão).
    updated_at: datetime | None
