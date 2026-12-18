"""Os 40 rudimentos da PAS (issue #290): a sequência de cada um e a grade que ela ocupa."""

import pytest

from app.domain.rudiments import DRAG, FLAM, RUDIMENTS, Familia, Rudimento

# A sequência conhecida de cada rudimento, na ordem da folha da PAS: mão principal em
# maiúscula, enfeite em minúscula colado na frente, `>` acento, `z` rufo. Sem as pausas:
# aqui se confere o que se toca; o ritmo é conferido pela grade, nos testes de baixo.
SEQUENCIAS: dict[int, tuple[str, Familia, str]] = {
    1: ("Single Stroke Roll", Familia.RULOS, "R L R L R L R L"),
    2: ("Single Stroke Four", Familia.RULOS, "R L R L> L R L R>"),
    3: ("Single Stroke Seven", Familia.RULOS, "R L R L R L R> L R L R L R L>"),
    4: ("Multiple Bounce Roll", Familia.RULOS, "Rz Lz Rz Lz Rz Lz Rz Lz"),
    5: ("Triple Stroke Roll", Familia.RULOS, "R R R L L L"),
    6: ("Double Stroke Open Roll", Familia.RULOS, "R R L L R R L L"),
    7: ("Five Stroke Roll", Familia.RULOS, "R R L L R> L L R R L>"),
    8: ("Six Stroke Roll", Familia.RULOS, "R> L L R R L>"),
    9: ("Seven Stroke Roll", Familia.RULOS, "R R L L R R L>"),
    10: ("Nine Stroke Roll", Familia.RULOS, "R R L L R R L L R> L L R R L L R R L>"),
    11: ("Ten Stroke Roll", Familia.RULOS, "R R L L R R L L R> L>"),
    12: ("Eleven Stroke Roll", Familia.RULOS, "R R L L R R L L R R L>"),
    13: (
        "Thirteen Stroke Roll",
        Familia.RULOS,
        "R R L L R R L L R R L L R> L L R R L L R R L L R R L>",
    ),
    14: ("Fifteen Stroke Roll", Familia.RULOS, "R R L L R R L L R R L L R R L>"),
    15: (
        "Seventeen Stroke Roll",
        Familia.RULOS,
        "R R L L R R L L R R L L R R L L R> L L R R L L R R L L R R L L R R L>",
    ),
    16: ("Single Paradiddle", Familia.DIDDLES, "R> L R R L> R L L"),
    17: ("Double Paradiddle", Familia.DIDDLES, "R> L R L R R L> R L R L L"),
    18: ("Triple Paradiddle", Familia.DIDDLES, "R> L R L R L R R L> R L R L R L L"),
    19: ("Single Paradiddle-Diddle", Familia.DIDDLES, "R> L R R L L"),
    20: ("Flam", Familia.FLAMS, "lR> rL>"),
    21: ("Flam Accent", Familia.FLAMS, "lR> L R rL> R L"),
    22: ("Flam Tap", Familia.FLAMS, "lR> R rL> L"),
    23: ("Flamacue", Familia.FLAMS, "lR L> R L lR"),
    24: ("Flam Paradiddle", Familia.FLAMS, "lR> L R R rL> R L L"),
    25: ("Single Flammed Mill", Familia.FLAMS, "lR> R L R rL> L R L"),
    26: ("Flam Paradiddle-Diddle", Familia.FLAMS, "lR> L R R L L rL> R L L R R"),
    27: ("Pataflafla", Familia.FLAMS, "lR> L R rL>"),
    28: ("Swiss Army Triplet", Familia.FLAMS, "lR> R L"),
    29: ("Inverted Flam Tap", Familia.FLAMS, "lR> L rL> R"),
    30: ("Flam Drag", Familia.FLAMS, "lR> L L R rL> R R L"),
    31: ("Drag", Familia.DRAGS, "llR rrL"),
    32: ("Single Drag Tap", Familia.DRAGS, "llR L> rrL R>"),
    33: ("Double Drag Tap", Familia.DRAGS, "llR llR L> rrL rrL R>"),
    34: ("Lesson 25", Familia.DRAGS, "llR L R>"),
    35: ("Single Dragadiddle", Familia.DRAGS, "rrR> L R R llL> R L L"),
    36: ("Drag Paradiddle #1", Familia.DRAGS, "R> llR L R R L> rrL R L L"),
    37: ("Drag Paradiddle #2", Familia.DRAGS, "R> llR llR L R R L> rrL rrL R L L"),
    38: ("Single Ratamacue", Familia.DRAGS, "llR L R L> rrL R L R>"),
    39: ("Double Ratamacue", Familia.DRAGS, "llR llR L R L>"),
    40: ("Triple Ratamacue", Familia.DRAGS, "llR llR llR L R L>"),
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


def test_exemplos_do_desenho_da_engine() -> None:
    """Os três exemplos da ADR 0039 e do desenho da engine, casa por casa."""
    por_n = {r.n: r for r in RUDIMENTS}

    paradiddle = por_n[16]
    assert (paradiddle.grade, paradiddle.tempos) == (4, 2)
    assert [(n.pos, n.mao, n.acento) for n in paradiddle.notas] == [
        (0, "R", True), (1, "L", False), (2, "R", False), (3, "R", False),
        (4, "L", True), (5, "R", False), (6, "L", False), (7, "L", False),
    ]  # fmt: skip

    flam = por_n[20]
    assert (flam.grade, flam.tempos) == (1, 2)
    assert [(n.pos, n.mao, n.acento, n.enfeite and n.enfeite.mao) for n in flam.notas] == [
        (0, "R", True, "L"),
        (1, "L", True, "R"),
    ]

    five = por_n[7]
    assert five.grade == 4
    # Quatro semicolcheias, o R acentuado no tempo 2 e três casas de pausa.
    assert [(n.pos, n.mao, n.acento) for n in five.notas[:5]] == [
        (0, "R", False), (1, "R", False), (2, "L", False), (3, "L", False), (4, "R", True),
    ]  # fmt: skip
    assert five.notas[5].pos == 8
