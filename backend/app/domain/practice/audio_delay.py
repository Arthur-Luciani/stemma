"""O atraso do som por Bluetooth, calculado pelas próprias batidas (ADR 0039, adendo de 19/12).

Com o som do celular saindo por Bluetooth (o fone ligado na bateria, uma caixa), o atraso entre o
clique agendado e o que se ouve passa de 100 ms, muda de uma tentativa para outra e anda dentro da
mesma tentativa (de ~70 a ~200 ms, medido no celular do Arthur). A calibração mede um número só e
o navegador não vê parte dele. Por isso, com essa saída, o atraso de cada trecho é a mediana dos
desvios das batidas num trecho de 2 compassos em volta dele, e o tempo é medido em volta disso:
a análise passa a dizer se a pessoa ficou regular, não se ficou adiantada ou atrasada no geral.
"""

import bisect
import statistics
from collections.abc import Callable
from dataclasses import dataclass

from app.domain.practice.align import Hit
from app.domain.practice.constants import (
    AUDIO_MIN_PAIRS,
    AUDIO_PASSES,
    AUDIO_WINDOW_BARS,
    AUDIO_WINDOW_MIN,
    BEATS_PER_BAR,
    GRACE_MAX_MS,
)
from app.domain.practice.grid import ExpectedNote


@dataclass(frozen=True, slots=True)
class SoundDelay:
    """Quanto o atraso calculado andou na tentativa, em ms além da latência da calibração."""

    median_ms: float
    min_ms: float
    max_ms: float


def _pairs(
    expected: list[ExpectedNote], ts: list[float], half_slot: float
) -> list[tuple[float, float]]:
    """Cada nota esperada com a batida mais perto dentro de meio espaço: (instante, desvio).

    Numa nota com enfeite, a batida seguida de outra a até 60 ms é o enfeite, não a principal:
    com o som atrasado, o enfeite cai mais perto da grade e puxaria o atraso para baixo.
    """
    out: list[tuple[float, float]] = []
    for e in expected:
        a = bisect.bisect_left(ts, e.t - half_slot)
        b = bisect.bisect_right(ts, e.t + half_slot)
        best: float | None = None
        for j in range(a, b):
            if e.grace and j + 1 < len(ts) and ts[j + 1] - ts[j] <= GRACE_MAX_MS:
                continue
            d = ts[j] - e.t
            if best is None or abs(d) < abs(best):
                best = d
        if best is not None:
            out.append((e.t, best))
    return out


def _local_delay(pairs: list[tuple[float, float]], half_window: float) -> Callable[[float], float]:
    """A função instante → mediana dos desvios num trecho de duas `half_window` em volta dele."""
    instants = [p[0] for p in pairs]
    overall = statistics.median(p[1] for p in pairs)

    def delay_at(t: float) -> float:
        a = bisect.bisect_left(instants, t - half_window)
        b = bisect.bisect_right(instants, t + half_window)
        if b - a < AUDIO_WINDOW_MIN:
            return overall
        return statistics.median(p[1] for p in pairs[a:b])

    return delay_at


def center_on_sound(
    expected: list[ExpectedNote], hits: list[Hit], half_slot: float, bpm: float
) -> tuple[list[Hit], SoundDelay | None]:
    """Tira de cada batida o atraso do som no trecho dela.

    `hits` em ms desde o primeiro tempo, já sem a latência da calibração e em ordem de tempo.
    Duas passadas: a segunda acerta o que a primeira casou com a nota vizinha. Com poucas batidas
    casadas, devolve as batidas como vieram e `None`.
    """
    half_window = AUDIO_WINDOW_BARS * BEATS_PER_BAR * 60000.0 / bpm / 2
    total = [0.0] * len(hits)
    ts = [b.t for b in hits]
    pairs: list[tuple[float, float]] = []
    for _ in range(AUDIO_PASSES):
        pairs = _pairs(expected, ts, half_slot)
        if len(pairs) < AUDIO_MIN_PAIRS:
            break
        delay_at = _local_delay(pairs, half_window)
        shifts = [delay_at(t) for t in ts]
        total = [a + d for a, d in zip(total, shifts, strict=True)]
        ts = [t - d for t, d in zip(ts, shifts, strict=True)]
    if len(pairs) < AUDIO_MIN_PAIRS or not any(total):
        return hits, None

    # O atraso de cada nota esperada: o total tirado da batida mais perto dela.
    corrected = sorted(
        (
            (t, Hit(t=t, force=b.force, piece=b.piece, zone=b.zone), d)
            for t, b, d in zip(ts, hits, total, strict=True)
        ),
        key=lambda x: x[0],
    )
    times = [c[0] for c in corrected]
    per_note: list[float] = []
    for e in expected:
        i = bisect.bisect_left(times, e.t)
        neighbors = [j for j in (i - 1, i) if 0 <= j < len(times)]
        if neighbors:
            j = min(neighbors, key=lambda k: abs(times[k] - e.t))
            per_note.append(corrected[j][2])
    delay = SoundDelay(
        median_ms=round(statistics.median(per_note), 1),
        min_ms=round(min(per_note), 1),
        max_ms=round(max(per_note), 1),
    )
    return [c[1] for c in corrected], delay
