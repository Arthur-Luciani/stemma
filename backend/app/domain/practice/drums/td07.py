"""Roland TD-07 (o módulo da TD-07KV). Só este arquivo conhece as notas e o canal dela."""

import re
from collections.abc import Generator, Mapping, Sequence
from dataclasses import dataclass

from app.domain.practice.constants import Zone
from app.domain.practice.drums.profile import (
    DrumPiece,
    DrumSetup,
    DrumSetupError,
    Piece,
    SetupStep,
    SoundKind,
)

_NOTE_ON = 0x90
_PROGRAM_CHANGE = 0xC0
_MAX_VELOCITY = 127
# Canal 10, o que o módulo usa de fábrica (conferido na #322). Vale para o que o app manda; na
# chegada, a batida é aceita em qualquer canal.
_CHANNEL = 10

# O nome do aparelho pode vir com sufixo ("TD-07KV", "TD-07 MIDI").
_DEVICE_RE = re.compile(r"(?<![a-z0-9])td[- ]?07(?!\d)", re.IGNORECASE)

# O mapa de fábrica (manual da TD-07). Só a caixa e os tons têm zona (pele ou aro).
_NOTES: Mapping[int, tuple[DrumPiece, Zone | None]] = {
    36: (DrumPiece.KICK, None),
    38: (DrumPiece.SNARE, "head"),
    40: (DrumPiece.SNARE, "rim"),
    # Cross stick: a baqueta deitada no aro da caixa.
    37: (DrumPiece.SNARE, "rim"),
    48: (DrumPiece.TOM1, "head"),
    50: (DrumPiece.TOM1, "rim"),
    45: (DrumPiece.TOM2, "head"),
    47: (DrumPiece.TOM2, "rim"),
    43: (DrumPiece.TOM3, "head"),
    58: (DrumPiece.TOM3, "rim"),
    42: (DrumPiece.HIHAT, None),
    22: (DrumPiece.HIHAT, None),
    46: (DrumPiece.HIHAT, None),
    26: (DrumPiece.HIHAT, None),
    49: (DrumPiece.CRASH, None),
    55: (DrumPiece.CRASH, None),
    # As duas do CRASH 2 e o sino da condução também tocam a guia. A TD-07 não devolve o que o app
    # manda (#324), então uma que chega é batida de verdade.
    57: (DrumPiece.CRASH2, None),
    52: (DrumPiece.CRASH2, None),
    51: (DrumPiece.RIDE, None),
    59: (DrumPiece.RIDE, None),
    53: (DrumPiece.RIDE, None),
}

# O pedal do chimbal fechando: o pé apoiado não pode virar batida (ADR 0039).
_IGNORED_NOTES = frozenset({44})

# Os sons saem de peças que ninguém toca na TD-07KV: o CRASH 2, que não vem nela (#322), com o
# clique no corpo do prato (bow) e o rudimento na borda (edge); e o sino da condução (bell), que o
# CY-8 dela não tem, com o clique do tempo 1 (#351).
_CLICK_NOTE = 57
_FIRST_BEAT_NOTE = 53
_RUDIMENT_NOTE = 52

# (som, forte) → nota e força. As forças foram acertadas de ouvido na TD-07 (#350). O clique forte é
# o do tempo 1, com nota própria porque só a força não o destacou (#346).
_SOUNDS: Mapping[tuple[SoundKind, bool], tuple[int, int]] = {
    (SoundKind.CLICK, True): (_FIRST_BEAT_NOTE, 127),
    (SoundKind.CLICK, False): (_CLICK_NOTE, 60),
    (SoundKind.RUDIMENT, True): (_RUDIMENT_NOTE, 127),
    (SoundKind.RUDIMENT, False): (_RUDIMENT_NOTE, 60),
    (SoundKind.GRACE, True): (_RUDIMENT_NOTE, 40),
    (SoundKind.GRACE, False): (_RUDIMENT_NOTE, 40),
}

# ---------------------------------------------------------------- o kit da Prática (#331)

# O kit que o app usa e ajusta. Na bateria, o kit 1 é o valor 0. Outro kit pede outros endereços
# para os timbres, conferidos por leitura na bateria antes de escrever.
_PRACTICE_KIT = 50 - 1


# Roland (41), aparelho 17 (10), TD-07 (00 00 00 75).
_SYSEX_HEAD = bytes.fromhex("F0 41 10 00 00 00 75")


def _sysex(command: int, body: bytes) -> bytes:
    checksum = -sum(body) % 128
    return _SYSEX_HEAD + bytes((command,)) + body + bytes((checksum, 0xF7))


@dataclass(frozen=True, slots=True)
class _Setting:
    """Um ajuste da TD-07 que se lê e escreve por SysEx."""

    address: bytes
    # 1 byte inteiro, ou mais de um com meio byte em cada (2 no Pitch e no Decay, 4 no timbre).
    size: int
    # Negativo em complemento de dois: em 2 bytes, -69 é 0B 0B.
    signed: bool = False

    def read(self) -> bytes:
        return _sysex(0x11, self.address + bytes((0, 0, 0, self.size)))

    def write(self, value: int) -> bytes:
        data = (
            bytes((value,))
            if self.size == 1
            else bytes(value >> 4 * i & 0x0F for i in reversed(range(self.size)))
        )
        return _sysex(0x12, self.address + data)

    def value(self, replies: Sequence[bytes]) -> int | None:
        """O valor na resposta a `read`. Ignora o que não é ela ou chegou estragado; a mais nova
        vale, porque uma leitura repetida pode ter duas respostas."""
        head = len(_SYSEX_HEAD) + 1 + len(self.address)
        for reply in reversed(replies):
            data = reply[head : head + self.size]
            if len(data) == self.size and reply == _sysex(0x12, self.address + data):
                value = 0
                for byte in data:
                    value = value << 4 | byte
                if self.signed and data[0] & 0x08:
                    value -= 1 << 4 * self.size
                return value
        return None


def _program_change(kit: int) -> bytes:
    return bytes((_PROGRAM_CHANGE | (_CHANNEL - 1), kit))


_CURRENT_KIT = _Setting(bytes.fromhex("00 00 00 00"), 1)


@dataclass(frozen=True, slots=True)
class _Slot:
    """Onde ficam os ajustes de uma peça do kit da Prática. Trocar o timbre faz o módulo voltar o
    Pitch e o Decay dela ao padrão do som novo (#346)."""

    timbre: _Setting
    pitch: _Setting
    decay: _Setting


def _slot(piece: int) -> _Slot:
    return _Slot(
        timbre=_Setting(bytes((0x03, 0x62, 0x40 + piece, 0x00)), 4),
        pitch=_Setting(bytes((0x03, 0x62, 0x60 + piece, 0x01)), 2, signed=True),
        decay=_Setting(bytes((0x03, 0x62, 0x60 + piece, 0x03)), 2, signed=True),
    )


@dataclass(frozen=True, slots=True)
class _Sound:
    """Um som da guia. O ajuste sem valor fica no padrão do timbre."""

    slot: _Slot
    # O número na lista do módulo.
    timbre: int
    # De -100 a 100.
    pitch: int | None = None
    # De 1 a 100.
    decay: int | None = None


# Aprovados de ouvido na TD-07 (28/12, #362). O clique é o do metrônomo do app: o mesmo tom puro,
# mais agudo no tempo 1. Para trocar um som, basta mudar aqui: o preparo seguinte escreve o novo.
#
# Com o kit, são os únicos endereços em que o app escreve, todos conferidos na bateria por escrita e
# leitura (#322, #324 e #346). O Pitch ou o Decay que um som não acerta só é lido, para guardar; o
# endereço dele segue a conta dos outros e não foi conferido.
_PRACTICE_SOUNDS = (
    # Clique, no bow do CRASH 2: 808 Claves.
    _Sound(_slot(0x0A), timbre=137, pitch=-69),
    # Rudimento, no edge do CRASH 2: 808 Maracas, mais curto.
    _Sound(_slot(0x0B), timbre=134, decay=50),
    # Tempo 1, no sino da condução: 808 Claves.
    _Sound(_slot(0x0E), timbre=137, pitch=-25),
)

# As esperas da #324: um limite que deu certo sempre, não o mínimo medido. A do timbre vale também
# para o Pitch e o Decay, que não foram medidos.
_SOUND_WAIT_MS = 1200
_KIT_WAIT_MS = 800
# Uma leitura ficou sem resposta na #324, com a bateria funcionando.
_READ_TRIES = 3
_WRITE_TRIES = 2

_Read = Generator[SetupStep, Sequence[bytes], int]


class _KitSetup:
    """Lê o kit em uso, acerta os sons no kit da Prática e só então muda para ele. Uma mensagem
    por passo: na #324, esperar cada resposta foi o que manteve tudo estável."""

    def __init__(self, originals: Mapping[str, int]) -> None:
        self._originals = dict(originals)
        self._restore: tuple[bytes, ...] = ()

    def run(self) -> DrumSetup:
        kit = yield from self._read(_CURRENT_KIT)
        if kit != _PRACTICE_KIT:
            self._originals["kit"] = kit
        elif "kit" in self._originals:
            # Ficou no kit da Prática: a conexão caiu antes da volta. Volta-se ao que já se sabia.
            self._restore = (_program_change(self._originals["kit"]),)
        for sound in _PRACTICE_SOUNDS:
            yield from self._tune(sound)
        if kit != _PRACTICE_KIT:
            yield from self._enter(kit)
        yield self._step(done=True)

    def _tune(self, sound: _Sound) -> DrumSetup:
        slot = sound.slot
        timbre = yield from self._read(slot.timbre)
        if slot.timbre.address.hex() not in self._originals:
            yield from self._keep(sound, timbre)
        yield from self._put(slot.timbre, sound.timbre, timbre)
        # Sempre depois do timbre, que os apaga, e com leitura própria: o timbre pode já estar certo
        # e o ajuste não.
        for setting, value in ((slot.pitch, sound.pitch), (slot.decay, sound.decay)):
            if value is not None:
                yield from self._put(setting, value, (yield from self._read(setting)))

    def _keep(self, sound: _Sound, timbre: int) -> DrumSetup:
        """Guarda a peça como estava antes de o app mexer nela pela primeira vez. Depois disso, o
        que se lê é do app; por isso a preparada antes da #362 fica sem o Pitch e o Decay de
        antes."""
        slot = sound.slot
        before = {slot.timbre.address.hex(): timbre}
        for setting, value in ((slot.pitch, sound.pitch), (slot.decay, sound.decay)):
            try:
                before[setting.address.hex()] = yield from self._read(setting)
            except DrumSetupError:
                # O que é só para guardar não impede o preparo.
                if value is not None:
                    raise
        # Tudo de uma vez: numa queda no meio das leituras, o preparo seguinte as refaz.
        self._originals |= before

    def _put(self, setting: _Setting, target: int, value: int) -> DrumSetup:
        """Deixa o ajuste em `target`, sabendo que ele está em `value`."""
        for _ in range(_WRITE_TRIES):
            if value == target:
                return
            yield self._step(setting.write(target), wait_ms=_SOUND_WAIT_MS)
            value = yield from self._read(setting)
        if value != target:
            raise DrumSetupError("rejected")

    def _enter(self, kit: int) -> DrumSetup:
        """Muda por Program Change, que é MIDI padrão; se a leitura disser que não mudou, por
        SysEx. A volta é pelo mesmo caminho da ida."""
        ways = (
            (_program_change(_PRACTICE_KIT), _program_change(kit)),
            (_CURRENT_KIT.write(_PRACTICE_KIT), _CURRENT_KIT.write(kit)),
        )
        try:
            for there, back in ways:
                self._restore = (back,)
                yield self._step(there, wait_ms=_KIT_WAIT_MS)
                if (yield from self._read(_CURRENT_KIT)) == _PRACTICE_KIT:
                    return
            raise DrumSetupError("rejected")
        except DrumSetupError:
            # Sem a confirmação, a bateria pode ter mudado mesmo assim.
            yield self._step(*self._restore, wait_ms=_KIT_WAIT_MS)
            raise

    def _read(self, setting: _Setting) -> _Read:
        for _ in range(_READ_TRIES):
            replies = yield self._step(setting.read(), await_replies=1)
            value = setting.value(replies)
            if value is not None:
                return value
        raise DrumSetupError("no_reply")

    def _step(
        self, *send: bytes, await_replies: int = 0, wait_ms: int = 0, done: bool = False
    ) -> SetupStep:
        return SetupStep(
            send=send,
            await_replies=await_replies,
            wait_ms=wait_ms,
            restore=self._restore,
            originals=dict(self._originals),
            done=done,
        )


class Td07Profile:
    id = "td07"
    name = "Roland TD-07"

    def matches(self, device_name: str) -> bool:
        return _DEVICE_RE.search(device_name) is not None

    def piece(self, midi: bytes) -> Piece | None:
        # Fora o note on, nada é batida: note off, abertura do chimbal (CC 4), a troca de kit no
        # módulo (Program Change) e SysEx.
        if len(midi) < 3 or midi[0] & 0xF0 != _NOTE_ON:
            return None
        note, velocity = midi[1], midi[2]
        # Força 0 é o jeito curto de soltar a nota.
        if velocity == 0 or note in _IGNORED_NOTES:
            return None
        piece, zone = _NOTES.get(note, (None, None))
        return Piece(force=velocity / _MAX_VELOCITY, piece=piece, zone=zone)

    def sound(self, kind: SoundKind, strong: bool = False) -> bytes:
        note, velocity = _SOUNDS[kind, strong]
        return bytes((_NOTE_ON | (_CHANNEL - 1), note, velocity))

    def setup(self, originals: Mapping[str, int]) -> DrumSetup:
        return _KitSetup(originals).run()
