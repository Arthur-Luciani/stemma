"""Os 40 rudimentos da PAS como dado (ADR 0039, issue #290).

Um rudimento é um ciclo de notas numa grade, sem nada sobre peça. A mesma estrutura alimenta
as letras grandes da tela de praticar, o som do rudimento, a análise e, no futuro, a partitura.

O ritmo, as mãos e os acentos de cada um saem da folha oficial da PAS ("International Drum
Rudiments", 1984). Cada batida ocupa uma casa da grade, inclusive as dos rulos; a pausa é a
casa sem nota, e uma nota longa deixa as casas seguintes vazias.
"""

from dataclasses import dataclass
from enum import StrEnum
from typing import Literal

Mao = Literal["R", "L"]


class Familia(StrEnum):
    """Família do rudimento na folha da PAS; escolhe o emblema na lista."""

    RULOS = "Rulos"
    DIDDLES = "Diddles"
    FLAMS = "Flams"
    DRAGS = "Drags"


# Notas de enfeite antes da principal: 1 = flam, 2 = drag.
FLAM = 1
DRAG = 2


@dataclass(frozen=True, slots=True)
class Enfeite:
    mao: Mao
    n: int


@dataclass(frozen=True, slots=True)
class Nota:
    """Uma nota principal. A pausa não tem campo: é a posição da grade sem nota."""

    pos: int
    mao: Mao
    acento: bool = False
    enfeite: Enfeite | None = None
    # Rufo fechado (Multiple Bounce Roll): conta a continuidade, não o número de batidas.
    rufo: bool = False


@dataclass(frozen=True, slots=True)
class Rudimento:
    n: int
    nome: str
    familia: Familia
    # Subdivisões por tempo: 4 = semicolcheia, 8 = fusa, 3 = tercina de colcheia, 6 = tercina
    # de semicolcheia (sextina), 9 = tercina de semicolcheia dentro do grupo de três colcheias.
    grade: int
    # Tamanho do ciclo em tempos.
    tempos: int
    notas: tuple[Nota, ...]

    @property
    def casas(self) -> int:
        """Quantas posições a grade tem no ciclo (as notas ficam de 0 a `casas - 1`)."""
        return self.grade * self.tempos


def _nota(pos: int, token: str) -> Nota:
    """Uma casa com nota: enfeite em minúsculas na frente, `>` acento, `z` rufo. Ex.: `llR>`."""
    enf = ""
    while token and token[0] in "rl":
        enf += token[0]
        token = token[1:]
    if not token or token[0] not in "RL":
        raise ValueError(f"nota sem mão principal: {token!r}")
    mao: Mao = "R" if token[0] == "R" else "L"
    marcas = token[1:]
    if set(marcas) - {">", "z"}:
        raise ValueError(f"marca desconhecida: {token!r}")
    enfeite = None
    if enf:
        if len(set(enf)) != 1 or len(enf) not in (FLAM, DRAG):
            raise ValueError(f"enfeite inválido: {enf!r}")
        enfeite = Enfeite(mao="R" if enf[0] == "r" else "L", n=len(enf))
    return Nota(pos=pos, mao=mao, acento=">" in marcas, enfeite=enfeite, rufo="z" in marcas)


def _rud(n: int, nome: str, familia: Familia, grade: int, tempos: int, casas: str) -> Rudimento:
    """Escreve o ciclo como na folha: uma palavra por casa da grade, `-` é pausa."""
    tokens = casas.split()
    if len(tokens) != grade * tempos:
        raise ValueError(f"{nome}: {len(tokens)} casas para uma grade de {grade * tempos}")
    notas = tuple(_nota(pos, t) for pos, t in enumerate(tokens) if t != "-")
    return Rudimento(n=n, nome=nome, familia=familia, grade=grade, tempos=tempos, notas=notas)


_R, _D, _F, _G = Familia.RULOS, Familia.DIDDLES, Familia.FLAMS, Familia.DRAGS

# O ciclo é o que a folha escreve na linha do rudimento. Os rulos são fusas (grade 8): na
# folha, cada nota com traços vira batidas duplas de fusa. Os grupos de três colcheias ou
# seis semicolcheias, que a folha escreve sem compasso, ficam em tercina: o clique cai no
# começo de cada grupo, como num 6/8.
RUDIMENTS: tuple[Rudimento, ...] = (
    # I. Rulos. A. Single stroke
    _rud(1, "Single Stroke Roll", _R, 4, 2, "R L R L R L R L"),
    _rud(2, "Single Stroke Four", _R, 6, 2, "R L R L - - R L R L - -"),
    _rud(3, "Single Stroke Seven", _R, 6, 2, "R L R L R L R - - - - -"),
    # B. Multiple bounce: a folha escreve uma mínima em buzz; aqui, rufo alternado.
    _rud(4, "Multiple Bounce Roll", _R, 4, 2, "Rz Lz Rz Lz Rz Lz Rz Lz"),
    _rud(5, "Triple Stroke Roll", _R, 6, 2, "R R R L L L R R R L L L"),
    # C. Double stroke open roll
    _rud(6, "Double Stroke Open Roll", _R, 8, 1, "R R L L R R L L"),
    _rud(7, "Five Stroke Roll", _R, 8, 2, "R R L L R> - - - L L R R L> - - -"),
    _rud(8, "Six Stroke Roll", _R, 8, 2, "R> - L L R R L> - R> - L L R R L> -"),
    _rud(9, "Seven Stroke Roll", _R, 8, 2, "R R L L R R L> - R R L L R R L> -"),
    _rud(
        10,
        "Nine Stroke Roll",
        _R,
        8,
        4,
        "R R L L R R L L R> - - - - - - - L L R R L L R R L> - - - - - - -",
    ),
    _rud(
        11,
        "Ten Stroke Roll",
        _R,
        8,
        4,
        "R R L L R R L L R> - L> - - - - - R R L L R R L L R> - L> - - - - -",
    ),
    _rud(
        12,
        "Eleven Stroke Roll",
        _R,
        8,
        4,
        "R R L L R R L L R R L> - - - - - R R L L R R L L R R L> - - - - -",
    ),
    _rud(
        13,
        "Thirteen Stroke Roll",
        _R,
        8,
        4,
        "R R L L R R L L R R L L R> - - - L L R R L L R R L L R R L> - - -",
    ),
    _rud(
        14,
        "Fifteen Stroke Roll",
        _R,
        8,
        4,
        "R R L L R R L L R R L L R R L> - R R L L R R L L R R L L R R L> -",
    ),
    _rud(
        15,
        "Seventeen Stroke Roll",
        _R,
        8,
        6,
        "R R L L R R L L R R L L R R L L R> - - - - - - - "
        "L L R R L L R R L L R R L L R R L> - - - - - - -",
    ),
    # II. Diddles
    _rud(16, "Single Paradiddle", _D, 4, 2, "R> L R R L> R L L"),
    _rud(17, "Double Paradiddle", _D, 6, 2, "R> L R L R R L> R L R L L"),
    _rud(18, "Triple Paradiddle", _D, 4, 4, "R> L R L R L R R L> R L R L R L L"),
    _rud(19, "Single Paradiddle-Diddle", _D, 6, 2, "R> L R R L L R> L R R L L"),
    # III. Flams
    _rud(20, "Flam", _F, 1, 2, "lR rL"),
    _rud(21, "Flam Accent", _F, 3, 2, "lR> L R rL> R L"),
    _rud(22, "Flam Tap", _F, 4, 2, "lR> R rL> L lR> R rL> L"),
    _rud(23, "Flamacue", _F, 4, 2, "lR L> R L lR - - -"),
    _rud(24, "Flam Paradiddle", _F, 4, 2, "lR> L R R rL> R L L"),
    _rud(25, "Single Flammed Mill", _F, 4, 2, "lR> R L R rL> L R L"),
    _rud(26, "Flam Paradiddle-Diddle", _F, 6, 2, "lR> L R R L L rL> R L L R R"),
    _rud(27, "Pataflafla", _F, 4, 2, "lR> L R rL> lR> L R rL>"),
    _rud(28, "Swiss Army Triplet", _F, 6, 1, "lR> R L lR> R L"),
    _rud(29, "Inverted Flam Tap", _F, 4, 2, "lR> L rL> R lR> L rL> R"),
    _rud(30, "Flam Drag", _F, 6, 2, "lR> - L L R - rL> - R R L -"),
    # IV. Drags
    _rud(31, "Drag", _G, 1, 2, "llR rrL"),
    _rud(32, "Single Drag Tap", _G, 2, 2, "llR L> rrL R>"),
    _rud(33, "Double Drag Tap", _G, 3, 2, "llR llR L> rrL rrL R>"),
    _rud(34, "Lesson 25", _G, 4, 2, "llR L R> - llR L R> -"),
    # O "drag" do dragadiddle é uma batida dupla de fusa na primeira semicolcheia.
    _rud(35, "Single Dragadiddle", _G, 8, 2, "R> R L - R - R - L> L R - L - L -"),
    _rud(36, "Drag Paradiddle #1", _G, 6, 2, "R> - llR L R R L> - rrL R L L"),
    _rud(37, "Drag Paradiddle #2", _G, 4, 4, "R> - llR - llR L R R L> - rrL - rrL R L L"),
    _rud(38, "Single Ratamacue", _G, 6, 2, "llR L R L> - - rrL R L R> - -"),
    # Colcheia, tercina de semicolcheias e colcheia: 9 casas por grupo de três colcheias.
    _rud(39, "Double Ratamacue", _G, 9, 2, "llR - - llR L R L> - - rrL - - rrL R L R> - -"),
    _rud(
        40,
        "Triple Ratamacue",
        _G,
        6,
        4,
        "llR - - llR - - llR L R L> - - rrL - - rrL - - rrL R L R> - -",
    ),
)
