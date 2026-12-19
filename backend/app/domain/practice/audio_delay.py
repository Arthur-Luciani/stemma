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

from app.domain.practice.align import Batida
from app.domain.practice.constants import (
    AUDIO_MIN_PAIRS,
    AUDIO_PASSES,
    AUDIO_WINDOW_BARS,
    AUDIO_WINDOW_MIN,
    BEATS_PER_BAR,
    GRACE_MAX_MS,
)
from app.domain.practice.grid import Esperada


@dataclass(frozen=True, slots=True)
class AtrasoDoSom:
    """Quanto o atraso calculado andou na tentativa, em ms além da latência da calibração."""

    mediana_ms: float
    minimo_ms: float
    maximo_ms: float


def _pares(esperadas: list[Esperada], ts: list[float], meio: float) -> list[tuple[float, float]]:
    """Cada nota esperada com a batida mais perto dentro de meio espaço: (instante, desvio).

    Numa nota com enfeite, a batida seguida de outra a até 60 ms é o enfeite, não a principal:
    com o som atrasado, o enfeite cai mais perto da grade e puxaria o atraso para baixo.
    """
    out: list[tuple[float, float]] = []
    for e in esperadas:
        a = bisect.bisect_left(ts, e.t - meio)
        b = bisect.bisect_right(ts, e.t + meio)
        melhor: float | None = None
        for j in range(a, b):
            if e.enfeite and j + 1 < len(ts) and ts[j + 1] - ts[j] <= GRACE_MAX_MS:
                continue
            d = ts[j] - e.t
            if melhor is None or abs(d) < abs(melhor):
                melhor = d
        if melhor is not None:
            out.append((e.t, melhor))
    return out


def _deslocamento(pares: list[tuple[float, float]], meia_janela: float) -> Callable[[float], float]:
    """A função instante → mediana dos desvios num trecho de duas `meia_janela` em volta dele."""
    instantes = [p[0] for p in pares]
    geral = statistics.median(p[1] for p in pares)

    def em(t: float) -> float:
        a = bisect.bisect_left(instantes, t - meia_janela)
        b = bisect.bisect_right(instantes, t + meia_janela)
        if b - a < AUDIO_WINDOW_MIN:
            return geral
        return statistics.median(p[1] for p in pares[a:b])

    return em


def centrar_pelo_som(
    esperadas: list[Esperada], batidas: list[Batida], meio: float, bpm: float
) -> tuple[list[Batida], AtrasoDoSom | None]:
    """Tira de cada batida o atraso do som no trecho dela.

    `batidas` em ms desde o primeiro tempo, já sem a latência da calibração e em ordem de tempo.
    Duas passadas: a segunda acerta o que a primeira casou com a nota vizinha. Com poucas batidas
    casadas, devolve as batidas como vieram e `None`.
    """
    meia_janela = AUDIO_WINDOW_BARS * BEATS_PER_BAR * 60000.0 / bpm / 2
    total = [0.0] * len(batidas)
    ts = [b.t for b in batidas]
    pares: list[tuple[float, float]] = []
    for _ in range(AUDIO_PASSES):
        pares = _pares(esperadas, ts, meio)
        if len(pares) < AUDIO_MIN_PAIRS:
            break
        em = _deslocamento(pares, meia_janela)
        desl = [em(t) for t in ts]
        total = [a + d for a, d in zip(total, desl, strict=True)]
        ts = [t - d for t, d in zip(ts, desl, strict=True)]
    if len(pares) < AUDIO_MIN_PAIRS or not any(total):
        return batidas, None

    # O atraso de cada nota esperada: o total tirado da batida mais perto dela.
    corrigidas = sorted(
        (
            (t, Batida(t=t, forca=b.forca, peca=b.peca, zona=b.zona), d)
            for t, b, d in zip(ts, batidas, total, strict=True)
        ),
        key=lambda x: x[0],
    )
    tempos = [c[0] for c in corrigidas]
    por_nota: list[float] = []
    for e in esperadas:
        i = bisect.bisect_left(tempos, e.t)
        vizinhos = [j for j in (i - 1, i) if 0 <= j < len(tempos)]
        if vizinhos:
            j = min(vizinhos, key=lambda k: abs(tempos[k] - e.t))
            por_nota.append(corrigidas[j][2])
    atraso = AtrasoDoSom(
        mediana_ms=round(statistics.median(por_nota), 1),
        minimo_ms=round(min(por_nota), 1),
        maximo_ms=round(max(por_nota), 1),
    )
    return [c[1] for c in corrigidas], atraso
