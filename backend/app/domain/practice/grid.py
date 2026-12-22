"""A grade esperada da tentativa (ADR 0039, "Análise no PC")."""

from dataclasses import dataclass

from app.domain.practice.constants import BEATS_PER_BAR
from app.domain.rudiments import Hand, Rudiment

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


def expected_notes(
    rudiment: Rudiment, bpm: float, bars: int, played_ms: float
) -> list[ExpectedNote]:
    """As notas principais de `bars` compassos, em ordem, até `played_ms`.

    `t_esp = t0 + (r · beats + pos / grid) · 60000 / BPM`, aqui contado a partir de `t0`. O
    ciclo se repete até o fim do último compasso, mesmo que não feche junto com ele.
    """
    beat_ms = 60000.0 / bpm
    total_beats = bars * BEATS_PER_BAR
    end = min(played_ms, total_beats * beat_ms) + _EPS_MS
    out: list[ExpectedNote] = []
    cycle = 0
    while cycle * rudiment.beats < total_beats:
        for index, note in enumerate(rudiment.notes):
            beats = cycle * rudiment.beats + note.pos / rudiment.grid
            if beats >= total_beats:
                return out
            t = beats * beat_ms
            if t > end:
                return out
            out.append(
                ExpectedNote(
                    k=len(out),
                    index=index,
                    pos=note.pos,
                    cycle=cycle,
                    bar=int(beats // BEATS_PER_BAR) + 1,
                    beat=int(beats % BEATS_PER_BAR) + 1,
                    hand=note.hand,
                    accent=note.accent,
                    grace=note.grace.n if note.grace else 0,
                    buzz=note.buzz,
                    t=t,
                )
            )
        cycle += 1
    return out
