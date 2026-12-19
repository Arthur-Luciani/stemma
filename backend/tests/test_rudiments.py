"""Os 40 rudimentos da PAS (issue #290): a sequência de cada um e a grade que ela ocupa."""

import pytest

from app.domain.rudiments import DRAG, FLAM, RUDIMENTS, Enfeite, Familia, Rudimento

# A sequência conhecida de cada rudimento, na ordem da folha da PAS: mão principal em
# maiúscula, enfeite em minúscula colado na frente, `>` acento, `z` rufo. Sem as pausas:
# aqui se confere o que se toca; o ritmo é conferido pela grade, nos testes de baixo.
SEQUENCIAS: dict[int, tuple[str, Familia, str]] = {
    1: ("Single Stroke Roll", Familia.RULOS, "R L R L R L R L"),
    2: ("Single Stroke Four", Familia.RULOS, "R L R L R L R L"),
    3: ("Single Stroke Seven", Familia.RULOS, "R L R L R L R"),
    4: ("Multiple Bounce Roll", Familia.RULOS, "Rz Lz Rz Lz Rz Lz Rz Lz"),
    5: ("Triple Stroke Roll", Familia.RULOS, "R R R L L L R R R L L L"),
    6: ("Double Stroke Open Roll", Familia.RULOS, "R R L L R R L L"),
    7: ("Five Stroke Roll", Familia.RULOS, "R R L L R> L L R R L>"),
    8: ("Six Stroke Roll", Familia.RULOS, "R> L L R R L> R> L L R R L>"),
    9: ("Seven Stroke Roll", Familia.RULOS, "R R L L R R L> R R L L R R L>"),
    10: ("Nine Stroke Roll", Familia.RULOS, "R R L L R R L L R> L L R R L L R R L>"),
    11: ("Ten Stroke Roll", Familia.RULOS, "R R L L R R L L R> L> R R L L R R L L R> L>"),
    12: ("Eleven Stroke Roll", Familia.RULOS, "R R L L R R L L R R L> R R L L R R L L R R L>"),
    13: (
        "Thirteen Stroke Roll",
        Familia.RULOS,
        "R R L L R R L L R R L L R> L L R R L L R R L L R R L>",
    ),
    14: (
        "Fifteen Stroke Roll",
        Familia.RULOS,
        "R R L L R R L L R R L L R R L> R R L L R R L L R R L L R R L>",
    ),
    15: (
        "Seventeen Stroke Roll",
        Familia.RULOS,
        "R R L L R R L L R R L L R R L L R> L L R R L L R R L L R R L L R R L>",
    ),
    16: ("Single Paradiddle", Familia.DIDDLES, "R> L R R L> R L L"),
    17: ("Double Paradiddle", Familia.DIDDLES, "R> L R L R R L> R L R L L"),
    18: ("Triple Paradiddle", Familia.DIDDLES, "R> L R L R L R R L> R L R L R L L"),
    19: ("Single Paradiddle-Diddle", Familia.DIDDLES, "R> L R R L L R> L R R L L"),
    20: ("Flam", Familia.FLAMS, "lR rL"),
    21: ("Flam Accent", Familia.FLAMS, "lR> L R rL> R L"),
    22: ("Flam Tap", Familia.FLAMS, "lR> R rL> L lR> R rL> L"),
    23: ("Flamacue", Familia.FLAMS, "lR L> R L lR"),
    24: ("Flam Paradiddle", Familia.FLAMS, "lR> L R R rL> R L L"),
    25: ("Single Flammed Mill", Familia.FLAMS, "lR> R L R rL> L R L"),
    26: ("Flam Paradiddle-Diddle", Familia.FLAMS, "lR> L R R L L rL> R L L R R"),
    27: ("Pataflafla", Familia.FLAMS, "lR> L R rL> lR> L R rL>"),
    28: ("Swiss Army Triplet", Familia.FLAMS, "lR> R L lR> R L"),
    29: ("Inverted Flam Tap", Familia.FLAMS, "lR> L rL> R lR> L rL> R"),
    30: ("Flam Drag", Familia.FLAMS, "lR> L L R rL> R R L"),
    31: ("Drag", Familia.DRAGS, "llR rrL"),
    32: ("Single Drag Tap", Familia.DRAGS, "llR L> rrL R>"),
    33: ("Double Drag Tap", Familia.DRAGS, "llR llR L> rrL rrL R>"),
    34: ("Lesson 25", Familia.DRAGS, "llR L R> llR L R>"),
    35: ("Single Dragadiddle", Familia.DRAGS, "R> R L R R L> L R L L"),
    36: ("Drag Paradiddle #1", Familia.DRAGS, "R> llR L R R L> rrL R L L"),
    37: ("Drag Paradiddle #2", Familia.DRAGS, "R> llR llR L R R L> rrL rrL R L L"),
    38: ("Single Ratamacue", Familia.DRAGS, "llR L R L> rrL R L R>"),
    39: ("Double Ratamacue", Familia.DRAGS, "llR llR L R L> rrL rrL R L R>"),
    40: ("Triple Ratamacue", Familia.DRAGS, "llR llR llR L R L> rrL rrL rrL R L R>"),
}


def _escrita(r: Rudimento) -> str:
    out = []
    for nota in r.notas:
        enf = nota.enfeite.mao.lower() * nota.enfeite.n if nota.enfeite else ""
        out.append(f"{enf}{nota.mao}{'>' if nota.acento else ''}{'z' if nota.rufo else ''}")
    return " ".join(out)


def test_sao_os_40_na_ordem_da_folha() -> None:
    assert [r.n for r in RUDIMENTS] == list(range(1, 41))
    assert [r.n for r in RUDIMENTS] == list(SEQUENCIAS)
    assert len({r.nome for r in RUDIMENTS}) == 40


def test_familias_em_blocos_como_na_folha() -> None:
    blocos = {f: [r.n for r in RUDIMENTS if r.familia == f] for f in Familia}
    assert blocos[Familia.RULOS] == list(range(1, 16))
    assert blocos[Familia.DIDDLES] == list(range(16, 20))
    assert blocos[Familia.FLAMS] == list(range(20, 31))
    assert blocos[Familia.DRAGS] == list(range(31, 41))


@pytest.mark.parametrize("r", RUDIMENTS, ids=lambda r: f"{r.n:02d}-{r.nome}")
def test_sequencia_bate_com_a_conhecida(r: Rudimento) -> None:
    nome, familia, sequencia = SEQUENCIAS[r.n]
    assert (r.nome, r.familia) == (nome, familia)
    # Número de notas, mãos, acentos, enfeites e rufo, tudo de uma vez.
    assert _escrita(r) == sequencia


@pytest.mark.parametrize("r", RUDIMENTS, ids=lambda r: f"{r.n:02d}-{r.nome}")
def test_notas_dentro_da_grade_sem_repetir_posicao(r: Rudimento) -> None:
    assert r.grade >= 1 and r.tempos >= 1
    posicoes = [nota.pos for nota in r.notas]
    assert all(0 <= p < r.casas for p in posicoes)
    # Em ordem e sem duas notas na mesma casa.
    assert posicoes == sorted(set(posicoes))
    # O ciclo começa no tempo 1.
    assert posicoes[0] == 0


@pytest.mark.parametrize("r", RUDIMENTS, ids=lambda r: f"{r.n:02d}-{r.nome}")
def test_enfeite_so_com_flam_ou_drag(r: Rudimento) -> None:
    for nota in r.notas:
        if nota.enfeite is None:
            continue
        assert nota.enfeite.n in (FLAM, DRAG)
        if r.familia == Familia.FLAMS:
            assert nota.enfeite.n == FLAM


def test_rufo_so_no_multiple_bounce_roll() -> None:
    com_rufo = {r.n for r in RUDIMENTS if any(nota.rufo for nota in r.notas)}
    assert com_rufo == {4}


def _casas(r: Rudimento) -> list[tuple[int, str, bool]]:
    return [(n.pos, n.mao, n.acento) for n in r.notas]


def test_ritmo_de_alguns_como_na_folha() -> None:
    """Casa por casa, um de cada jeito de escrever da folha."""
    por_n = {r.n: r for r in RUDIMENTS}

    # Semicolcheias, acento no começo de cada metade (exemplo da ADR 0039).
    paradiddle = por_n[16]
    assert (paradiddle.grade, paradiddle.tempos) == (4, 2)
    assert _casas(paradiddle) == [
        (0, "R", True), (1, "L", False), (2, "R", False), (3, "R", False),
        (4, "L", True), (5, "R", False), (6, "L", False), (7, "L", False),
    ]  # fmt: skip

    # Semínimas com flam, sem acento na folha.
    flam = por_n[20]
    assert (flam.grade, flam.tempos) == (1, 2)
    assert [(n.pos, n.mao, n.acento, n.enfeite) for n in flam.notas] == [
        (0, "R", False, Enfeite("L", FLAM)),
        (1, "L", False, Enfeite("R", FLAM)),
    ]

    # Rulo em fusas: quatro batidas e o acento na colcheia de cima; a outra metade troca a mão.
    five = por_n[7]
    assert (five.grade, five.tempos) == (8, 2)
    assert _casas(five) == [
        (0, "R", False), (1, "R", False), (2, "L", False), (3, "L", False), (4, "R", True),
        (8, "L", False), (9, "L", False), (10, "R", False), (11, "R", False), (12, "L", True),
    ]  # fmt: skip

    # Tercina de semicolcheias e uma colcheia, sem acento.
    four = por_n[2]
    assert (four.grade, four.tempos) == (6, 2)
    assert [n.pos for n in four.notas] == [0, 1, 2, 3, 6, 7, 8, 9]

    # Colcheia, colcheia com drag e quatro semicolcheias (a primeira com drag).
    dp2 = por_n[37]
    assert (dp2.grade, dp2.tempos) == (4, 4)
    assert [(n.pos, n.enfeite is not None) for n in dp2.notas[:6]] == [
        (0, False), (2, True), (4, True), (5, False), (6, False), (7, False),
    ]  # fmt: skip
