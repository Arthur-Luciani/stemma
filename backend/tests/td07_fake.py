"""Uma TD-07 de mentira para o preparo (issue #331), com o que as provas #322 e #324 mostraram.

Guarda o kit em uso e os timbres do CRASH 2 e do sino da condução do kit 50, responde às leituras e
falha quando o teste pede. Escrever em qualquer outro endereço é erro do app.
"""

from collections.abc import Mapping, Sequence

from app.domain.practice.drums.profile import SetupStep
from app.domain.practice.drums.td07 import Td07Profile

_HEAD = bytes.fromhex("F0 41 10 00 00 00 75")
_KIT = bytes.fromhex("00 00 00 00")
_BOW = bytes.fromhex("03 62 4A 00")
_EDGE = bytes.fromhex("03 62 4B 00")
_BELL = bytes.fromhex("03 62 4E 00")
# Que atributo guarda o timbre de cada endereço.
_TIMBRES = {_BOW: "bow", _EDGE: "edge", _BELL: "bell"}


class FakeTd07:
    def __init__(
        self,
        kit: int = 12,
        *,
        # As leituras (0, 1…) que ficam sem resposta, ou com a resposta estragada.
        lose_replies: set[int] | None = None,
        break_replies: set[int] | None = None,
        # Quantas escritas de timbre ela ignora.
        ignore_writes: int = 0,
        # Se aceita trocar de kit por Program Change (o ProgChg Rx) e por SysEx.
        program_change: bool = True,
        sysex_kit: bool = True,
    ) -> None:
        # Como no visor: de 1 em diante.
        self.kit = kit
        self.bow = 94
        self.edge = 95
        # Inventado: o do sino ainda não foi lido na bateria.
        self.bell = 90
        self.received: list[bytes] = []
        self._lose = lose_replies or set()
        self._break = break_replies or set()
        self._ignore_writes = ignore_writes
        self._program_change = program_change
        self._sysex_kit = sysex_kit
        self._reads = 0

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
        assert address in _TIMBRES, f"escrita fora dos endereços do perfil: {address.hex()}"
        assert len(data) == 4
        assert max(data) < 16
        if self._ignore_writes:
            self._ignore_writes -= 1
            return
        setattr(self, _TIMBRES[address], data[2] * 16 + data[3])

    def _reply(self, address: bytes, size: bytes) -> list[bytes]:
        n = self._reads
        self._reads += 1
        if n in self._lose:
            return []
        if address == _KIT:
            assert size == bytes((0, 0, 0, 1))
            data = bytes((self.kit - 1,))
        else:
            assert size == bytes((0, 0, 0, 4))
            value = getattr(self, _TIMBRES[address])
            data = bytes((0, 0, value // 16, value % 16))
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
