"""Roland TD-07 (o módulo da TD-07KV). Só este arquivo conhece as notas e o canal dela."""

import re
from collections.abc import Mapping, Sequence

from app.domain.practice.constants import Zone
from app.domain.practice.drums.profile import DrumPiece, Piece, SetupStep, SoundKind

_NOTE_ON = 0x90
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
    # As duas do CRASH 2 também tocam o clique e o rudimento. A TD-07 não devolve o que o app manda
    # (#324), então uma que chega é batida de verdade.
    57: (DrumPiece.CRASH2, None),
    52: (DrumPiece.CRASH2, None),
    51: (DrumPiece.RIDE, None),
    59: (DrumPiece.RIDE, None),
    53: (DrumPiece.RIDE, None),
}

# O pedal do chimbal fechando: o pé apoiado não pode virar batida (ADR 0039).
_IGNORED_NOTES = frozenset({44})

# Os sons saem do CRASH 2, que não vem na TD-07KV (#322): o clique no corpo do prato (bow) e o
# rudimento na borda (edge).
_CLICK_NOTE = 57
_RUDIMENT_NOTE = 52

# (som, forte) → nota e força. As forças são um ponto de partida, sem medida na bateria: seguem a
# proporção de volume dos sons do celular (`sounds.ts`), supondo que o volume cresce com o quadrado
# da força. Acertam-se de ouvido junto com os timbres (#331).
_SOUNDS: Mapping[tuple[SoundKind, bool], tuple[int, int]] = {
    (SoundKind.CLICK, True): (_CLICK_NOTE, 127),
    (SoundKind.CLICK, False): (_CLICK_NOTE, 90),
    (SoundKind.RUDIMENT, True): (_RUDIMENT_NOTE, 127),
    (SoundKind.RUDIMENT, False): (_RUDIMENT_NOTE, 82),
    (SoundKind.GRACE, True): (_RUDIMENT_NOTE, 55),
    (SoundKind.GRACE, False): (_RUDIMENT_NOTE, 55),
}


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

    def setup(self, step: int, replies: Sequence[bytes]) -> SetupStep:
        # A troca para o kit da Prática e os timbres entram na #331.
        return SetupStep(done=True)
