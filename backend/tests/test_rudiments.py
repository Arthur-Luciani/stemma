"""Os 40 rudimentos da PAS (issue #290): a sequência de cada um e a grade que ela ocupa."""

import pytest

from app.domain.rudiments import DRAG, FLAM, RUDIMENTS, Grace, Rudiment, RudimentFamily

# A sequência conhecida de cada rudimento, na ordem da folha da PAS: mão principal em
# maiúscula, enfeite em minúscula colado na frente, `>` acento, `z` rufo. Sem as pausas:
# aqui se confere o que se toca; o ritmo é conferido pela grade, nos testes de baixo.
SEQUENCES: dict[int, tuple[str, RudimentFamily, str]] = {
    1: ("Single Stroke Roll", RudimentFamily.ROLLS, "R L R L R L R L"),
    2: ("Single Stroke Four", RudimentFamily.ROLLS, "R L R L R L R L"),
    3: ("Single Stroke Seven", RudimentFamily.ROLLS, "R L R L R L R"),
    4: ("Multiple Bounce Roll", RudimentFamily.ROLLS, "Rz Lz Rz Lz Rz Lz Rz Lz"),
    5: ("Triple Stroke Roll", RudimentFamily.ROLLS, "R R R L L L R R R L L L"),
    6: ("Double Stroke Open Roll", RudimentFamily.ROLLS, "R R L L R R L L"),
    7: ("Five Stroke Roll", RudimentFamily.ROLLS, "R R L L R> L L R R L>"),
    8: ("Six Stroke Roll", RudimentFamily.ROLLS, "R> L L R R L> R> L L R R L>"),
    9: ("Seven Stroke Roll", RudimentFamily.ROLLS, "R R L L R R L> R R L L R R L>"),
    10: ("Nine Stroke Roll", RudimentFamily.ROLLS, "R R L L R R L L R> L L R R L L R R L>"),
    11: ("Ten Stroke Roll", RudimentFamily.ROLLS, "R R L L R R L L R> L> R R L L R R L L R> L>"),
    12: (
        "Eleven Stroke Roll",
        RudimentFamily.ROLLS,
        "R R L L R R L L R R L> R R L L R R L L R R L>",
    ),
    13: (
        "Thirteen Stroke Roll",
        RudimentFamily.ROLLS,
        "R R L L R R L L R R L L R> L L R R L L R R L L R R L>",
    ),
    14: (
        "Fifteen Stroke Roll",
        RudimentFamily.ROLLS,
        "R R L L R R L L R R L L R R L> R R L L R R L L R R L L R R L>",
    ),
    15: (
        "Seventeen Stroke Roll",
        RudimentFamily.ROLLS,
        "R R L L R R L L R R L L R R L L R> L L R R L L R R L L R R L L R R L>",
    ),
    16: ("Single Paradiddle", RudimentFamily.DIDDLES, "R> L R R L> R L L"),
    17: ("Double Paradiddle", RudimentFamily.DIDDLES, "R> L R L R R L> R L R L L"),
    18: ("Triple Paradiddle", RudimentFamily.DIDDLES, "R> L R L R L R R L> R L R L R L L"),
    19: ("Single Paradiddle-Diddle", RudimentFamily.DIDDLES, "R> L R R L L R> L R R L L"),
    20: ("Flam", RudimentFamily.FLAMS, "lR rL"),
    21: ("Flam Accent", RudimentFamily.FLAMS, "lR> L R rL> R L"),
    22: ("Flam Tap", RudimentFamily.FLAMS, "lR> R rL> L lR> R rL> L"),
    23: ("Flamacue", RudimentFamily.FLAMS, "lR L> R L lR"),
    24: ("Flam Paradiddle", RudimentFamily.FLAMS, "lR> L R R rL> R L L"),
    25: ("Single Flammed Mill", RudimentFamily.FLAMS, "lR> R L R rL> L R L"),
    26: ("Flam Paradiddle-Diddle", RudimentFamily.FLAMS, "lR> L R R L L rL> R L L R R"),
    27: ("Pataflafla", RudimentFamily.FLAMS, "lR> L R rL> lR> L R rL>"),
    28: ("Swiss Army Triplet", RudimentFamily.FLAMS, "lR> R L lR> R L"),
    29: ("Inverted Flam Tap", RudimentFamily.FLAMS, "lR> L rL> R lR> L rL> R"),
    30: ("Flam Drag", RudimentFamily.FLAMS, "lR> L L R rL> R R L"),
    31: ("Drag", RudimentFamily.DRAGS, "llR rrL"),
    32: ("Single Drag Tap", RudimentFamily.DRAGS, "llR L> rrL R>"),
    33: ("Double Drag Tap", RudimentFamily.DRAGS, "llR llR L> rrL rrL R>"),
    34: ("Lesson 25", RudimentFamily.DRAGS, "llR L R> llR L R>"),
    35: ("Single Dragadiddle", RudimentFamily.DRAGS, "R> R L R R L> L R L L"),
    36: ("Drag Paradiddle #1", RudimentFamily.DRAGS, "R> llR L R R L> rrL R L L"),
    37: ("Drag Paradiddle #2", RudimentFamily.DRAGS, "R> llR llR L R R L> rrL rrL R L L"),
    38: ("Single Ratamacue", RudimentFamily.DRAGS, "llR L R L> rrL R L R>"),
    39: ("Double Ratamacue", RudimentFamily.DRAGS, "llR llR L R L> rrL rrL R L R>"),
    40: ("Triple Ratamacue", RudimentFamily.DRAGS, "llR llR llR L R L> rrL rrL rrL R L R>"),
}


def _written(r: Rudiment) -> str:
    out = []
    for note in r.notes:
        grace_letters = note.grace.hand.lower() * note.grace.n if note.grace else ""
        out.append(
            f"{grace_letters}{note.hand}{'>' if note.accent else ''}{'z' if note.buzz else ''}"
        )
    return " ".join(out)


def test_sao_os_40_na_ordem_da_folha() -> None:
    assert [r.n for r in RUDIMENTS] == list(range(1, 41))
    assert [r.n for r in RUDIMENTS] == list(SEQUENCES)
    assert len({r.name for r in RUDIMENTS}) == 40


def test_familias_em_blocos_como_na_folha() -> None:
    blocks = {f: [r.n for r in RUDIMENTS if r.family == f] for f in RudimentFamily}
    assert blocks[RudimentFamily.ROLLS] == list(range(1, 16))
    assert blocks[RudimentFamily.DIDDLES] == list(range(16, 20))
    assert blocks[RudimentFamily.FLAMS] == list(range(20, 31))
    assert blocks[RudimentFamily.DRAGS] == list(range(31, 41))


@pytest.mark.parametrize("r", RUDIMENTS, ids=lambda r: f"{r.n:02d}-{r.name}")
def test_sequencia_bate_com_a_conhecida(r: Rudiment) -> None:
    name, family, sequence = SEQUENCES[r.n]
    assert (r.name, r.family) == (name, family)
    # Número de notas, mãos, acentos, enfeites e rufo, tudo de uma vez.
    assert _written(r) == sequence


@pytest.mark.parametrize("r", RUDIMENTS, ids=lambda r: f"{r.n:02d}-{r.name}")
def test_notas_dentro_da_grade_sem_repetir_posicao(r: Rudiment) -> None:
    assert r.grid >= 1 and r.beats >= 1
    positions = [note.pos for note in r.notes]
    assert all(0 <= p < r.slots for p in positions)
    # Em ordem e sem duas notas na mesma casa.
    assert positions == sorted(set(positions))
    # O ciclo começa no tempo 1.
    assert positions[0] == 0


@pytest.mark.parametrize("r", RUDIMENTS, ids=lambda r: f"{r.n:02d}-{r.name}")
def test_enfeite_so_com_flam_ou_drag(r: Rudiment) -> None:
    for note in r.notes:
        if note.grace is None:
            continue
        assert note.grace.n in (FLAM, DRAG)
        if r.family == RudimentFamily.FLAMS:
            assert note.grace.n == FLAM


def test_rufo_so_no_multiple_bounce_roll() -> None:
    with_buzz = {r.n for r in RUDIMENTS if any(note.buzz for note in r.notes)}
    assert with_buzz == {4}


def _slots(r: Rudiment) -> list[tuple[int, str, bool]]:
    return [(n.pos, n.hand, n.accent) for n in r.notes]


def test_ritmo_de_alguns_como_na_folha() -> None:
    """Casa por casa, um de cada jeito de escrever da folha."""
    by_n = {r.n: r for r in RUDIMENTS}

    # Semicolcheias, acento no começo de cada metade (exemplo da ADR 0039).
    paradiddle = by_n[16]
    assert (paradiddle.grid, paradiddle.beats) == (4, 2)
    assert _slots(paradiddle) == [
        (0, "R", True), (1, "L", False), (2, "R", False), (3, "R", False),
        (4, "L", True), (5, "R", False), (6, "L", False), (7, "L", False),
    ]  # fmt: skip

    # Semínimas com flam, sem acento na folha.
    flam = by_n[20]
    assert (flam.grid, flam.beats) == (1, 2)
    assert [(n.pos, n.hand, n.accent, n.grace) for n in flam.notes] == [
        (0, "R", False, Grace("L", FLAM)),
        (1, "L", False, Grace("R", FLAM)),
    ]

    # Rulo em fusas: quatro batidas e o acento na colcheia de cima; a outra metade troca a mão.
    five = by_n[7]
    assert (five.grid, five.beats) == (8, 2)
    assert _slots(five) == [
        (0, "R", False), (1, "R", False), (2, "L", False), (3, "L", False), (4, "R", True),
        (8, "L", False), (9, "L", False), (10, "R", False), (11, "R", False), (12, "L", True),
    ]  # fmt: skip

    # Tercina de semicolcheias e uma colcheia, sem acento.
    four = by_n[2]
    assert (four.grid, four.beats) == (6, 2)
    assert [n.pos for n in four.notes] == [0, 1, 2, 3, 6, 7, 8, 9]

    # Colcheia, colcheia com drag e quatro semicolcheias (a primeira com drag).
    dp2 = by_n[37]
    assert (dp2.grid, dp2.beats) == (4, 4)
    assert [(n.pos, n.grace is not None) for n in dp2.notes[:6]] == [
        (0, False), (2, True), (4, True), (5, False), (6, False), (7, False),
    ]  # fmt: skip
