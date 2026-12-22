"""O perfil da bateria (ADR 0040, issue #326): peças, sons e escolha pelo nome do aparelho."""

import pytest

from app.domain.practice.drums.profile import DrumPiece, Piece, SetupStep, SoundKind
from app.domain.practice.drums.registry import PROFILES, profile_by_id, profile_for_device
from app.domain.practice.drums.td07 import Td07Profile

TD07 = Td07Profile()

# O mapa que o celular usava (`ports/td07.ts`), nota a nota.
NOTES = {
    36: ("kick", None),
    38: ("snare", "head"),
    40: ("snare", "rim"),
    37: ("snare", "rim"),
    48: ("tom1", "head"),
    50: ("tom1", "rim"),
    45: ("tom2", "head"),
    47: ("tom2", "rim"),
    43: ("tom3", "head"),
    58: ("tom3", "rim"),
    42: ("hihat", None),
    22: ("hihat", None),
    46: ("hihat", None),
    26: ("hihat", None),
    49: ("crash", None),
    55: ("crash", None),
    57: ("crash2", None),
    52: ("crash2", None),
    51: ("ride", None),
    59: ("ride", None),
    53: ("ride", None),
}
HIHAT_PEDAL = 44


def note_on(note: int, velocity: int = 100, channel: int = 10) -> bytes:
    return bytes((0x90 | (channel - 1), note, velocity))


# ------------------------------------------------------------------ registro


@pytest.mark.parametrize("name", ["TD-07", "TD-07KV", "TD-07 MIDI", "Roland TD-07", "td07"])
def test_td07_pelo_nome_do_aparelho(name: str) -> None:
    profile = profile_for_device(name)
    assert profile is not None
    assert profile.id == "td07"


@pytest.mark.parametrize("name", ["", "Bateria", "TD-17", "TD-070", "STD-07", "DTX6K-X"])
def test_outro_aparelho_fica_sem_perfil(name: str) -> None:
    assert profile_for_device(name) is None


def test_perfil_pelo_id() -> None:
    assert [p.id for p in PROFILES] == ["td07"]
    assert profile_by_id("td07") is PROFILES[0]
    assert profile_by_id("dtx") is None


# ------------------------------------------------------------------ peça de cada batida


def test_mapa_de_notas_inteiro() -> None:
    """As 128 notas: as do mapa, o pedal do chimbal de fora e o resto como batida sem peça."""
    for note in range(128):
        hit = TD07.piece(note_on(note, 127))
        if note == HIHAT_PEDAL:
            assert hit is None
        else:
            assert hit is not None
            assert (hit.piece, hit.zone) == NOTES.get(note, (None, None)), note


def test_batida_na_caixa_com_a_forca() -> None:
    # Os bytes do exemplo da especificação: nota 38, força 105.
    assert TD07.piece(bytes.fromhex("99 26 69")) == Piece(
        force=105 / 127, piece=DrumPiece.SNARE, zone="head"
    )


def test_batida_vale_em_qualquer_canal() -> None:
    assert TD07.piece(note_on(38, channel=1)) == TD07.piece(note_on(38, channel=10))


@pytest.mark.parametrize(
    "midi",
    [
        "99 26 00",  # note on com força 0: soltou a nota
        "89 26 40",  # note off
        "b9 04 5a",  # abertura do chimbal (CC 4)
        "c9 31",  # a pessoa trocou de kit no módulo
        "f0 41 10 00 00 00 75 12 00 00 00 00 31 4f f7",  # SysEx
        "f8",  # relógio
        "99 26",  # mensagem cortada
        "",
    ],
)
def test_o_que_nao_e_batida(midi: str) -> None:
    assert TD07.piece(bytes.fromhex(midi)) is None


# ------------------------------------------------------------------ sons


def test_clique_e_rudimento_saem_em_notas_diferentes_do_canal_10() -> None:
    assert TD07.sound(SoundKind.CLICK, strong=True) == bytes.fromhex("99 39 7f")
    assert TD07.sound(SoundKind.RUDIMENT, strong=True) == bytes.fromhex("99 34 7f")
    for kind in SoundKind:
        for strong in (True, False):
            status, note, velocity = TD07.sound(kind, strong)
            assert status == 0x99
            assert note == (57 if kind is SoundKind.CLICK else 52)
            assert 1 <= velocity <= 127


def test_forca_separa_acento_toque_e_enfeite() -> None:
    accent = TD07.sound(SoundKind.RUDIMENT, strong=True)[2]
    tap = TD07.sound(SoundKind.RUDIMENT)[2]
    grace = TD07.sound(SoundKind.GRACE)[2]
    assert accent > tap > grace
    assert TD07.sound(SoundKind.CLICK, strong=True)[2] > TD07.sound(SoundKind.CLICK)[2]


def test_enfeite_nao_tem_acento() -> None:
    assert TD07.sound(SoundKind.GRACE, strong=True) == TD07.sound(SoundKind.GRACE)


# ------------------------------------------------------------------ preparo


def test_preparo_acaba_no_primeiro_passo() -> None:
    assert TD07.setup(0, []) == SetupStep(send=(), await_replies=0, done=True)
