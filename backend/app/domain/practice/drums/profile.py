"""O que uma bateria precisa saber fazer (ADR 0040, "MIDI padrão no celular")."""

from collections.abc import Sequence
from dataclasses import dataclass
from enum import StrEnum
from typing import Protocol

from app.domain.practice.constants import Zone


class DrumPiece(StrEnum):
    """A peça em que a batida caiu. São os nomes guardados nas tentativas."""

    KICK = "kick"
    SNARE = "snare"
    TOM1 = "tom1"
    TOM2 = "tom2"
    TOM3 = "tom3"
    HIHAT = "hihat"
    CRASH = "crash"
    CRASH2 = "crash2"
    RIDE = "ride"


@dataclass(frozen=True, slots=True)
class Piece:
    """Uma batida lida do MIDI. O que não se sabe fica `None`, nunca um valor inventado."""

    # 0–1: a força (velocity) sobre 127.
    force: float
    # `None`: a nota não está no mapa do perfil. Continua sendo uma batida.
    piece: DrumPiece | None = None
    zone: Zone | None = None


class SoundKind(StrEnum):
    """O que a Prática pede para tocar. O enfeite é um som à parte, mais fraco que o toque."""

    CLICK = "click"
    RUDIMENT = "rudiment"
    GRACE = "grace"


@dataclass(frozen=True, slots=True)
class SetupStep:
    """Um passo do preparo: o que o celular manda e quantas respostas espera antes do próximo."""

    send: tuple[bytes, ...] = ()
    await_replies: int = 0
    done: bool = False


class DrumProfile(Protocol):
    """Tudo o que é de uma bateria. Não sabe de tempo, relógio nem avaliação."""

    # Vai no plano e na tentativa guardada: não muda depois de publicado.
    @property
    def id(self) -> str: ...

    @property
    def name(self) -> str: ...

    def matches(self, device_name: str) -> bool:
        """Se o aparelho MIDI com esse nome é esta bateria."""
        ...

    def piece(self, midi: bytes) -> Piece | None:
        """A batida de uma mensagem MIDI inteira; `None` quando a mensagem não é uma batida."""
        ...

    def sound(self, kind: SoundKind, strong: bool = False) -> bytes:
        """O note on de um som. `strong` é o tempo 1 do clique ou o acento do rudimento; o enfeite
        não tem acento e ignora."""
        ...

    def setup(self, step: int, replies: Sequence[bytes]) -> SetupStep:
        """O passo `step` (0, 1…) do preparo, dadas as respostas da bateria ao passo anterior."""
        ...
