from typing import Literal

from pydantic import BaseModel

from app.domain.rudiments import Familia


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


class RudimentOut(BaseModel):
    n: int
    nome: str
    familia: Familia
    grade: int
    tempos: int
    notas: list[NotaOut]


class RudimentListOut(BaseModel):
    items: list[RudimentOut]
