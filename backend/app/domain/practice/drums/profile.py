"""O que uma bateria precisa saber fazer (ADR 0040, "MIDI padrão no celular")."""

from collections.abc import Generator, Mapping, Sequence
from dataclasses import dataclass, field
from enum import StrEnum
from typing import Literal, Protocol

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
    """Um passo do preparo: o que o celular manda e o que ele espera antes de pedir o próximo."""

    send: tuple[bytes, ...] = ()
    # Quantas respostas SysEx esperar, e por quanto tempo. O tempo acabou: segue com as que vieram.
    await_replies: int = 0
    timeout_ms: int = 2000
    # Quanto esperar antes de seguir, para a bateria assentar o que recebeu.
    wait_ms: int = 0
    # O que mandar ao sair da Prática para a bateria voltar ao kit de antes. Vale o do último
    # passo.
    restore: tuple[bytes, ...] = ()
    # Como a bateria estava antes de o app mexer. Só o perfil entende os nomes e os valores; o PC
    # guarda antes de entregar o passo e devolve no preparo seguinte.
    originals: Mapping[str, int] = field(default_factory=dict)
    done: bool = False


class DrumSetupError(Exception):
    """O preparo não deu certo: a bateria não respondeu ou não ficou com o que foi mandado."""

    def __init__(self, reason: Literal["no_reply", "rejected"]) -> None:
        super().__init__(reason)
        self.reason = reason


# A conversa do preparo: cada `yield` é um passo e recebe as respostas dele. O último passo é o
# `done`.
DrumSetup = Generator[SetupStep, Sequence[bytes], None]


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

    def setup(self, originals: Mapping[str, int]) -> DrumSetup:
        """A conversa que deixa a bateria pronta. `originals` são os do último preparo dela, vazio
        no primeiro. As mesmas respostas dão sempre os mesmos passos: o PC refaz a conversa do
        começo a cada resposta. Sem nada a preparar, o primeiro passo já é o `done`. Levanta
        `DrumSetupError`."""
        ...
