"""Uma TD-07 de mentira para o preparo (issue #331), com o que as provas #322 e #324 e o teste da
#346 mostraram.

Guarda o kit em uso e o timbre, o Pitch e o Decay do CRASH 2 e do sino da condução do kit 50,
responde às leituras e falha quando o teste pede. Trocar um timbre volta o Pitch e o Decay da peça
ao padrão. Escrever em qualquer outro endereço é erro do app.
"""

from collections.abc import Mapping, Sequence
from copy import deepcopy

from app.domain.practice.drums.profile import SetupStep
from app.domain.practice.drums.td07 import Td07Profile

_HEAD = bytes.fromhex("F0 41 10 00 00 00 75")
_KIT = bytes.fromhex("00 00 00 00")
# Que peça e que ajuste cada endereço guarda.
_SOUNDS = {
    bytes((0x03, 0x62, high + piece, low)): (name, setting)
    for piece, name in ((0x0A, "bow"), (0x0B, "edge"), (0x0E, "bell"))
    for setting, high, low in (("timbre", 0x40, 0), ("pitch", 0x60, 1), ("decay", 0x60, 3))
}
# Quantos bytes cada ajuste ocupa, com meio byte em cada um.
_SIZES = {"timbre": 4, "pitch": 2, "decay": 2}

# O que o módulo carrega com um timbre novo. O Decay 100 foi lido no 808 Maracas; o Pitch 0 é
# suposto.
_DEFAULTS = {"pitch": 0, "decay": 100}

# Os sons da Prática, como o preparo os deixa.
READY = {
    "bow": {"timbre": 137, "pitch": -69, "decay": 100},
    "edge": {"timbre": 134, "pitch": 0, "decay": 50},
    "bell": {"timbre": 137, "pitch": -25, "decay": 100},
}
# Os de antes de o app mexer. Os timbres são os de fábrica do kit 50; o Pitch e o Decay são
# inventados, porque os do Arthur não foram lidos a tempo.
FACTORY = {
    "bow": {"timbre": 94, "pitch": -12, "decay": 80},
    "edge": {"timbre": 95, "pitch": 7, "decay": 90},
    "bell": {"timbre": 84, "pitch": 100, "decay": 1},
}
# FACTORY como o app o guarda, pelo endereço.
FACTORY_ORIGINALS = {a.hex(): FACTORY[name][setting] for a, (name, setting) in _SOUNDS.items()}
# O que um preparo de antes da #362 guardou: só os timbres.
FACTORY_TIMBRES = {a: v for a, v in FACTORY_ORIGINALS.items() if a.endswith("00")}


class FakeTd07:
    def __init__(
        self,
        kit: int = 12,
        *,
        # As leituras (0, 1…) que ficam sem resposta, ou com a resposta estragada.
        lose_replies: set[int] | None = None,
        break_replies: set[int] | None = None,
        # Os endereços que nunca respondem.
        silent: set[str] | None = None,
        # Quantas escritas de som ela ignora, contando a partir da `ignore_from` (0, 1…).
        ignore_writes: int = 0,
        ignore_from: int = 0,
        # Se aceita trocar de kit por Program Change (o ProgChg Rx) e por SysEx.
        program_change: bool = True,
        sysex_kit: bool = True,
    ) -> None:
        # Como no visor: de 1 em diante.
        self.kit = kit
        self.sounds = deepcopy(FACTORY)
        self.received: list[bytes] = []
        self._lose = lose_replies or set()
        self._break = break_replies or set()
        self._silent = silent or set()
        self._ignored = range(ignore_from, ignore_from + ignore_writes)
        self._program_change = program_change
        self._sysex_kit = sysex_kit
        self._reads = 0
        self._writes = 0

    def receive(self, message: bytes) -> list[bytes]:
        """Recebe uma mensagem e devolve as respostas."""
        self.received.append(message)
        if message[0] == 0xC9:
            assert len(message) == 2
            if self._program_change:
                self.kit = message[1] + 1
            return []
        assert message.startswith(_HEAD)
        assert message[-1] == 0xF7
        assert sum(message[8:-1]) % 128 == 0, "soma de verificação"
        address, data = message[8:12], message[12:-2]
        if message[7] == 0x12:
            self._write(address, data)
            return []
        assert message[7] == 0x11
        return self._reply(address, data)

    def _write(self, address: bytes, data: bytes) -> None:
        if address == _KIT:
            assert len(data) == 1
            if self._sysex_kit:
                self.kit = data[0] + 1
            return
        assert address in _SOUNDS, f"escrita fora dos endereços do perfil: {address.hex()}"
        piece, setting = _SOUNDS[address]
        assert len(data) == _SIZES[setting]
        assert max(data) < 16
        n = self._writes
        self._writes += 1
        if n in self._ignored:
            return
        if setting == "timbre":
            self.set_timbre(piece, data[2] * 16 + data[3])
        else:
            self.sounds[piece][setting] = int.from_bytes(
                bytes((data[0] * 16 + data[1],)), signed=True
            )

    def set_timbre(self, piece: str, timbre: int) -> None:
        self.sounds[piece] = {"timbre": timbre, **_DEFAULTS}

    def _reply(self, address: bytes, size: bytes) -> list[bytes]:
        n = self._reads
        self._reads += 1
        if n in self._lose or address.hex() in self._silent:
            return []
        if address == _KIT:
            assert size == bytes((0, 0, 0, 1))
            data = bytes((self.kit - 1,))
        else:
            piece, setting = _SOUNDS[address]
            assert size == bytes((0, 0, 0, _SIZES[setting]))
            value = self.sounds[piece][setting] % 256
            data = bytes((value // 16, value % 16)).rjust(_SIZES[setting], b"\0")
        body = address + data
        checksum = (128 - sum(body) % 128) % 128
        if n in self._break:
            checksum ^= 1
        return [_HEAD + b"\x12" + body + bytes((checksum, 0xF7))]


def prepare(
    drum: FakeTd07, originals: Mapping[str, int] | None = None, noise: Sequence[bytes] = ()
) -> list[SetupStep]:
    """Leva a conversa até o fim com o perfil, como o celular faria. `noise` chega em todo passo,
    antes das respostas."""
    conversation = Td07Profile().setup(originals or {})
    steps = [next(conversation)]
    while not steps[-1].done:
        replies = [r for message in steps[-1].send for r in drum.receive(message)]
        steps.append(conversation.send([*noise, *replies]))
    return steps
