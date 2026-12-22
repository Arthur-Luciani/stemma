"""A grade da tentativa (ADR 0039, "Análise no PC"; ADR 0040, "A sequência é montada no PC")."""

import math
from collections.abc import Iterator
from dataclasses import dataclass

from app.domain.practice.constants import BEATS_PER_BAR
from app.domain.rudiments import Hand, Note, Rudiment

# Folga para o instante que cai exatamente no fim (arredondamento do relógio do áudio).
_EPS_MS = 1e-6


@dataclass(frozen=True, slots=True)
class ExpectedNote:
    """Uma nota principal que devia soar: a repetição `cycle` da nota `index` do rudimento."""

    # Ordem da nota na tentativa (0, 1, 2…).
    k: int
    # Ordem da nota no ciclo do rudimento: "a 4ª nota, o L" é o índice 3.
    index: int
    pos: int
    cycle: int
    # Compasso (1, 2…) e tempo dentro dele (1 a 4).
    bar: int
    beat: int
    hand: Hand
    accent: bool
    # Notas de enfeite pedidas antes da principal (0, 1 = flam, 2 = drag).
    grace: int
    buzz: bool
    # ms desde o primeiro tempo.
    t: float


def slot_ms(rudiment: Rudiment, bpm: float) -> float:
    """ms de uma casa da grade."""
    return 60000.0 / bpm / rudiment.grid


@dataclass(frozen=True, slots=True)
class GridNote:
    """Uma nota do ciclo repetido, no lugar dela na grade."""

    cycle: int
    # Ordem da nota no ciclo.
    index: int
    note: Note
    # Tempos (semínimas) desde o primeiro tempo; negativo no compasso da contagem.
    beats: float


def grid_notes(rudiment: Rudiment, first_beat: int, end_beat: int) -> Iterator[GridNote]:
    """As notas principais de `first_beat` (dentro) a `end_beat` (fora), em ordem.

    O ciclo se repete para os dois lados a partir do primeiro tempo: nos tempos negativos ele corre
    para trás e emenda no primeiro compasso. É a única conta da grade: a sequência que o celular
    toca e as notas esperadas saem daqui.
    """
    cycle = first_beat // rudiment.beats
    while cycle * rudiment.beats < end_beat:
        for index, note in enumerate(rudiment.notes):
            beats = cycle * rudiment.beats + note.pos / rudiment.grid
            if first_beat <= beats < end_beat:
                yield GridNote(cycle=cycle, index=index, note=note, beats=beats)
        cycle += 1


def expected_notes(
    rudiment: Rudiment, bpm: float, bars: int, played_ms: float = math.inf
) -> list[ExpectedNote]:
    """As notas principais de `bars` compassos, em ordem, até `played_ms`.

    `t_esp = t0 + (r · beats + pos / grid) · 60000 / BPM`, aqui contado a partir de `t0`. O
    ciclo se repete até o fim do último compasso, mesmo que não feche junto com ele.
    """
    beat_ms = 60000.0 / bpm
    total_beats = bars * BEATS_PER_BAR
    end = min(played_ms, total_beats * beat_ms) + _EPS_MS
    out: list[ExpectedNote] = []
    for g in grid_notes(rudiment, 0, total_beats):
        t = g.beats * beat_ms
        if t > end:
            break
        out.append(
            ExpectedNote(
                k=len(out),
                index=g.index,
                pos=g.note.pos,
                cycle=g.cycle,
                bar=int(g.beats // BEATS_PER_BAR) + 1,
                beat=int(g.beats % BEATS_PER_BAR) + 1,
                hand=g.note.hand,
                accent=g.note.accent,
                grace=g.note.grace.n if g.note.grace else 0,
                buzz=g.note.buzz,
                t=t,
            )
        )
    return out
