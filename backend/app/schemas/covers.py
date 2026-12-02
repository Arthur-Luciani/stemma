"""Trocar capa (ADR 0025): opções com as grades de LED para a prévia, e a escolha."""

from typing import Literal

from pydantic import BaseModel, Field, model_validator

from app.domain.covers import SEED_MAX, SEED_MIN
from app.domain.enums import CoverSource


class CoverPanelOut(BaseModel):
    # Painel grande: 48x48 ou 60x34 LEDs em RGB cru (linha a linha), em base64.
    cols: int
    rows: int
    rgb: str


class CoverOptionOut(BaseModel):
    """Uma capa possível: `key` identifica a escolha ("album:<id>", "frame:2", "generated:4821",
    "upload", "auto")."""

    key: str
    # O que vai no `ref` da escolha (MBID do lançamento, `group:<id>` do disco, "1"–"3" do
    # quadro); nulo para as que não têm. O app não deve recortar a `key`.
    ref: str | None = None
    label: str
    # Ícone 16x16 (como `SessionOut.cover`).
    icon: str
    panel: CoverPanelOut


class CoverCurrentOut(BaseModel):
    source: CoverSource | None
    manual: bool
    seed: int | None
    # Nome do estilo da capa gerada ("Equalizador"), quando ela é a capa.
    style: str | None


class CoverOptionsOut(BaseModel):
    current: CoverCurrentOut
    # A capa automática (álbum, thumb ou gerada); nula se a música nunca teve capa.
    auto: CoverOptionOut | None
    auto_source: CoverSource | None
    # Outras capas do álbum (lançamentos do mesmo release group com capa no CAA).
    album: list[CoverOptionOut]
    # Os 3 quadros automáticos do YouTube.
    frames: list[CoverOptionOut]
    # A música tem os stems (peaks) para gerar a capa.
    generated_available: bool


CoverChoiceKind = Literal["auto", "album", "frame", "generated", "upload"]


class CoverChoice(BaseModel):
    choice: CoverChoiceKind
    # Lançamento do álbum (MBID) ou quadro do vídeo ("1"–"3").
    ref: str | None = Field(default=None, max_length=64)
    seed: int | None = Field(default=None, ge=SEED_MIN, le=SEED_MAX)

    @model_validator(mode="after")
    def _required(self) -> "CoverChoice":
        if self.choice in ("album", "frame") and not self.ref:
            raise ValueError("ref é obrigatório para album e frame")
        if self.choice == "generated" and self.seed is None:
            raise ValueError("seed é obrigatório para generated")
        return self
