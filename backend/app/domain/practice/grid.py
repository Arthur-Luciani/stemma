"""A grade esperada da tentativa (ADR 0039, "Análise no PC")."""

from dataclasses import dataclass

from app.domain.practice.constants import BEATS_PER_BAR
from app.domain.rudiments import Mao, Rudimento

# Folga para o instante que cai exatamente no fim (arredondamento do relógio do áudio).
_EPS_MS = 1e-6


@dataclass(frozen=True, slots=True)
class Esperada:
    """Uma nota principal que devia soar: a repetição `ciclo` da nota `indice` do rudimento."""

    # Ordem da nota na tentativa (0, 1, 2…).
    k: int
    # Ordem da nota no ciclo do rudimento: "a 4ª nota, o L" é o índice 3.
    indice: int
    pos: int
    ciclo: int
    # Compasso (1, 2…) e tempo dentro dele (1 a 4).
    compasso: int
    tempo: int
    mao: Mao
    acento: bool
    # Notas de enfeite pedidas antes da principal (0, 1 = flam, 2 = drag).
    enfeite: int
    rufo: bool
    # ms desde o primeiro tempo.
    t: float


def slot_ms(rudimento: Rudimento, bpm: float) -> float:
    """ms de uma casa da grade."""
    return 60000.0 / bpm / rudimento.grade


def grade_esperada(
    rudimento: Rudimento, bpm: float, compassos: int, tocado_ms: float
) -> list[Esperada]:
    """As notas principais de `compassos` compassos, em ordem, até `tocado_ms`.

    `t_esp = t0 + (r · tempos + pos / grade) · 60000 / BPM`, aqui contado a partir de `t0`. O
    ciclo se repete até o fim do último compasso, mesmo que não feche junto com ele.
    """
    tempo_ms = 60000.0 / bpm
    total_tempos = compassos * BEATS_PER_BAR
    fim = min(tocado_ms, total_tempos * tempo_ms) + _EPS_MS
    out: list[Esperada] = []
    ciclo = 0
    while ciclo * rudimento.tempos < total_tempos:
        for indice, nota in enumerate(rudimento.notas):
            tempos = ciclo * rudimento.tempos + nota.pos / rudimento.grade
            if tempos >= total_tempos:
                return out
            t = tempos * tempo_ms
            if t > fim:
                return out
            out.append(
                Esperada(
                    k=len(out),
                    indice=indice,
                    pos=nota.pos,
                    ciclo=ciclo,
                    compasso=int(tempos // BEATS_PER_BAR) + 1,
                    tempo=int(tempos % BEATS_PER_BAR) + 1,
                    mao=nota.mao,
                    acento=nota.acento,
                    enfeite=nota.enfeite.n if nota.enfeite else 0,
                    rufo=nota.rufo,
                    t=t,
                )
            )
        ciclo += 1
    return out
