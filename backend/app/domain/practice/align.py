"""Alinhamento das batidas com a grade esperada (ADR 0039, "Análise no PC").

Cada nota esperada fica com no máximo uma batida, na ordem, dentro de meio espaço da grade para
cada lado. Numa nota com enfeite, as batidas logo antes da principal (até 60 ms) são o enfeite.
A atribuição é resolvida por programação dinâmica: primeiro o máximo de notas com batida, depois o
máximo de enfeites achados (assim a principal de um flam nunca fica com a batida do enfeite), por
fim o menor desvio somado.
"""

from dataclasses import dataclass

from app.domain.practice.constants import GRACE_MAX_MS
from app.domain.practice.grid import ExpectedNote


@dataclass(frozen=True, slots=True)
class Hit:
    """Uma batida bruta, em ms desde o primeiro tempo. Campo que a porta não mede fica `None`."""

    t: float
    force: float | None = None
    piece: str | None = None
    zone: str | None = None


@dataclass(frozen=True, slots=True)
class Match:
    """O que a nota esperada `k` recebeu: a batida principal e as do enfeite (índices)."""

    k: int
    main: int | None
    graces: tuple[int, ...] = ()


# Pontuação comparada como tupla: (notas com batida, enfeites achados, -desvio somado).
_Score = tuple[int, int, float]


@dataclass(frozen=True, slots=True)
class _Step:
    """O caminho da programação dinâmica, como lista ligada (do último casamento ao primeiro)."""

    previous: "_Step | None"
    k: int
    main: int
    graces: tuple[int, ...]


_Path = _Step | None


def _add(a: _Score, notes: int, graces: int, deviation: float) -> _Score:
    return (a[0] + notes, a[1] + graces, a[2] - deviation)


def align_hits(expected: list[ExpectedNote], hits: list[Hit], half_slot: float) -> list[Match]:
    """Casa as notas `expected` (em ordem) com as `hits` (em ordem de tempo).

    `half_slot` é meio espaço da grade, em ms. O estado da programação dinâmica é a última batida já
    usada; só sobrevivem os estados que nenhum outro supera (usou menos batidas e pontuou mais).
    """
    ts = [b.t for b in hits]
    # estado: última batida usada (-1 = nenhuma) → (pontos, caminho)
    states: dict[int, tuple[_Score, _Path]] = {-1: ((0, 0, 0.0), None)}
    start = 0
    reach = 0
    for e in expected:
        while start < len(ts) and ts[start] < e.t - half_slot:
            start += 1
        # As batidas antes de `reach` não servem mais (nem como enfeite): os estados que só
        # diferem nelas são iguais daqui em diante, e fica o melhor deles.
        while reach < len(ts) and ts[reach] < e.t - half_slot - GRACE_MAX_MS:
            reach += 1
        states = _merge_before(states, reach - 1)
        candidates: list[int] = []
        j = start
        while j < len(ts) and ts[j] <= e.t + half_slot:
            candidates.append(j)
            j += 1

        new_states: dict[int, tuple[_Score, _Path]] = dict(states)  # falta: o estado não muda
        for last, (score, path) in states.items():
            for j in candidates:
                if j <= last:
                    continue
                deviation = abs(ts[j] - e.t)
                for g in range(e.grace + 1):
                    grace_letters = tuple(range(j - g, j))
                    if g and (j - g <= last or ts[j] - ts[j - g] > GRACE_MAX_MS):
                        break
                    p = _add(score, 1, g, deviation)
                    current = new_states.get(j)
                    if current is None or p > current[0]:
                        new_states[j] = (p, _Step(path, e.k, j, grace_letters))
        states = _frontier(new_states)

    _, best = max(states.values(), key=lambda v: v[0])
    matched: dict[int, Match] = {}
    node = best
    while node is not None:
        matched[node.k] = Match(k=node.k, main=node.main, graces=node.graces)
        node = node.previous
    return [matched.get(e.k, Match(k=e.k, main=None)) for e in expected]


def _merge_before(
    states: dict[int, tuple[_Score, _Path]], limit: int
) -> dict[int, tuple[_Score, _Path]]:
    """Os estados que pararam antes de `limit` viram um só, o melhor, em `limit`."""
    older = [v for last, v in states.items() if last < limit]
    if not older:
        return states
    out = {last: v for last, v in states.items() if last >= limit}
    best = max(older, key=lambda v: v[0])
    current = out.get(limit)
    if current is None or best[0] > current[0]:
        out[limit] = best
    return out


def _frontier(
    states: dict[int, tuple[_Score, _Path]],
) -> dict[int, tuple[_Score, _Path]]:
    """Tira os estados superados: outro usou até a mesma batida e pontuou pelo menos igual."""
    out: dict[int, tuple[_Score, _Path]] = {}
    best: _Score | None = None
    for last in sorted(states):
        score = states[last][0]
        if best is not None and score <= best:
            continue
        out[last] = states[last]
        best = score
    return out
