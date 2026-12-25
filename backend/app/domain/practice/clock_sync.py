"""O ClockSync (ADR 0040, issues #328, #330 e #349): põe as batidas em ms desde o primeiro tempo e
mede a constante da calibração.

Só mexe com tempo: não sabe o rudimento, a peça nem se a batida foi certa. Cada saída tem o seu
relógio, em que o som é agendado e a batida chega:

- bateria: `performance.now()`. Uma constante (a ida do clique mais a volta da batida) corrige tudo;
- alto-falante: o do `AudioContext`. O microfone mede o próprio atraso nos cliques da contagem, e
  ele já é a ida mais a volta: a constante da calibração só vale para a batida sem essa medida.
"""

import statistics
from collections.abc import Sequence
from dataclasses import dataclass
from itertools import pairwise
from typing import Literal

from app.domain.practice.constants import (
    CALIB_CLICK_BPM,
    CALIB_CLICK_EARLY,
    CALIB_GAP_EARLY,
    CALIB_MIN_TAPS,
    SoundOutput,
)

# O atraso de saída que se aceita ler do navegador: acima disto a leitura é ruim.
MAX_OUTPUT_DELAY_MS = 1000.0

# De onde veio o que foi somado às batidas.
OffsetSource = Literal["none", "calibration", "mic_delay"]


@dataclass(frozen=True, slots=True)
class PlayedSound:
    """Um som que saiu: quando devia (`planned_ms`, desde o primeiro tempo) e quando foi mandado, no
    relógio da saída."""

    planned_ms: float
    actual_ms: float


@dataclass(frozen=True, slots=True)
class MicArrival:
    """Uma batida ouvida, no instante gravado (ainda com o atraso)."""

    ctx_ms: float
    # Do alto-falante ao microfone, medido na tentativa; `None` sem clique para medir.
    delay_ms: float | None


@dataclass(frozen=True, slots=True)
class ClockReading:
    """Os dois relógios do celular lidos juntos: agora são `perf_ms` e `ctx_ms`. O par `out_*` (o
    `getOutputTimestamp`) diz que o som do instante `out_ctx_ms` sai em `out_perf_ms`."""

    perf_ms: float
    ctx_ms: float
    out_ctx_ms: float | None
    out_perf_ms: float | None
    # O atraso que o contexto declara: vale quando não há o par.
    declared_delay_ms: float


@dataclass(frozen=True, slots=True)
class ClockSyncReport:
    """A conta feita, para ver esta etapa separada das outras."""

    output: SoundOutput
    # O primeiro tempo, no relógio das batidas.
    t0_ms: float
    # O que foi somado a cada batida (a mediana, se o atraso do microfone variou).
    offset_ms: float
    offset_source: OffsetSource
    # Quanto os sons saíram depois do planejado (mediana e máximo); `None` sem som registrado.
    sound_late_ms: float | None
    sound_late_max_ms: float | None
    # Quanto o som leva do agendamento ao alto-falante, segundo o navegador. Só informa: não entra
    # na correção. `None` na bateria e sem leitura dos relógios.
    output_delay_ms: float | None = None


@dataclass(frozen=True, slots=True)
class SyncedTimes:
    # ms desde o primeiro tempo, na ordem em que as batidas vieram.
    times: list[float]
    report: ClockSyncReport


def output_delay_ms(reading: ClockReading) -> float:
    """Quanto depois de agendado um som é ouvido, numa leitura dos relógios.

    O instante do contexto que se ouve agora é o do par levado até `perf_ms`; a diferença para o
    relógio do contexto é o atraso da saída.
    """
    if reading.out_ctx_ms and reading.out_perf_ms:
        heard_ms = reading.out_ctx_ms + (reading.perf_ms - reading.out_perf_ms)
        delay = reading.ctx_ms - heard_ms
    else:
        delay = reading.declared_delay_ms
    return min(MAX_OUTPUT_DELAY_MS, max(0.0, delay))


@dataclass(frozen=True, slots=True)
class CalibrationMeasure:
    """O que saiu de uma rodada de calibração."""

    # Quantas batidas foram pedidas, e quantas vieram e servem.
    asked: int
    taps: int
    # Batidas longe do instante pedido: no meio dos cliques em vez de junto, ou o contrário.
    off_beat: int
    # O que somar às batidas, e quanto o atraso variou de uma para outra (desvio padrão); `None`
    # com menos de `CALIB_MIN_TAPS` batidas.
    constant_ms: float | None = None
    spread_ms: float | None = None


def measure_on_clicks(clicks: Sequence[float], arrivals: Sequence[float]) -> CalibrationMeasure:
    """A constante de ida e volta, com a pessoa batendo junto com cada clique (#349).

    O intervalo é o da rodada, e não o que há entre os `clicks`: um que não saiu deixaria um buraco.
    Um atraso de quase um intervalo pareceria uma batida adiantada no clique seguinte, e por isso a
    faixa aceita é só meio intervalo: daí para a frente, a batida é recusada.
    """
    interval = 60000.0 / CALIB_CLICK_BPM
    clicks = sorted(clicks)
    # Quem já bate nos cliques que são só para ouvir não ganha nem perde nada.
    heard = [t for t in arrivals if clicks and t >= clicks[0] - interval / 2]
    return _measure([(c, interval) for c in clicks], heard, CALIB_CLICK_EARLY)


def measure_between_clicks(
    clicks: Sequence[float], arrivals: Sequence[float]
) -> CalibrationMeasure:
    """A constante de ida e volta, com a pessoa batendo no meio de cada dois cliques."""
    asked = [((a + b) / 2, b - a) for a, b in pairwise(sorted(clicks)) if b > a]
    return _measure(asked, arrivals, CALIB_GAP_EARLY)


def _measure(
    asked: Sequence[tuple[float, float]], arrivals: Sequence[float], early: float
) -> CalibrationMeasure:
    """`asked` são os instantes em que a pessoa devia bater, pelo som planejado (o mesmo de que a
    tentativa conta), cada um com o intervalo entre os cliques em volta; `arrivals`, as chegadas sem
    nada descontado. Tudo em ms no relógio da saída.

    O atraso de uma batida é a distância dela até o instante pedido. A faixa aceita começa `early`
    intervalos antes dele e tem meio intervalo de largura, então quem bate meio intervalo fora do
    lugar cai sempre fora dela, com o mesmo atraso.
    """
    by_tap = [
        [d for t in arrivals if -early * interval <= (d := t - at) < (0.5 - early) * interval]
        for at, interval in asked
    ]
    usable = [d for delays in by_tap for d in delays]
    off_beat = len(arrivals) - len(usable)
    taps = sum(1 for delays in by_tap if delays)
    if taps < CALIB_MIN_TAPS:
        return CalibrationMeasure(asked=len(asked), taps=taps, off_beat=off_beat)
    # Uma por vez: num repique, a que chegou com o atraso mais parecido com o das outras.
    typical = statistics.median(usable)
    chosen = [min(delays, key=lambda d: abs(d - typical)) for delays in by_tap if delays]
    return CalibrationMeasure(
        asked=len(asked),
        taps=taps,
        off_beat=off_beat,
        # `+ 0.0` para não sair um "-0.0".
        constant_ms=round(-statistics.median(chosen), 1) + 0.0,
        spread_ms=round(statistics.stdev(chosen), 1),
    )


class ClockSync:
    """`constant_ms` é a constante da calibração (negativa quando a batida chega depois); `None` sem
    calibração, e aí nada é corrigido."""

    def __init__(self, constant_ms: float | None = None) -> None:
        self._constant_ms = constant_ms

    def drum(
        self, t0_ms: float, arrivals: Sequence[float], sounds: Sequence[PlayedSound]
    ) -> SyncedTimes:
        """Bateria: tudo em ms de `performance.now()`."""
        offset = self._constant_ms or 0.0
        late, late_max = _lateness(t0_ms, sounds)
        return SyncedTimes(
            times=[t - t0_ms + offset for t in arrivals],
            report=ClockSyncReport(
                output="drum_midi",
                t0_ms=t0_ms,
                offset_ms=offset,
                offset_source=self._constant_source(),
                sound_late_ms=late,
                sound_late_max_ms=late_max,
            ),
        )

    def speaker(
        self,
        t0_ms: float,
        arrivals: Sequence[MicArrival],
        sounds: Sequence[PlayedSound],
        clock: Sequence[ClockReading],
    ) -> SyncedTimes:
        """Alto-falante com o microfone: tudo em ms do `AudioContext`."""
        constant = self._constant_ms or 0.0
        offsets = [constant if a.delay_ms is None else -a.delay_ms for a in arrivals]
        measured = any(a.delay_ms is not None for a in arrivals)
        late, late_max = _lateness(t0_ms, sounds)
        delays = [output_delay_ms(r) for r in clock]
        return SyncedTimes(
            times=[a.ctx_ms - t0_ms + o for a, o in zip(arrivals, offsets, strict=True)],
            report=ClockSyncReport(
                output="speaker",
                t0_ms=t0_ms,
                offset_ms=round(statistics.median(offsets), 1) if offsets else constant,
                offset_source="mic_delay" if measured else self._constant_source(),
                sound_late_ms=late,
                sound_late_max_ms=late_max,
                output_delay_ms=round(statistics.median(delays), 1) if delays else None,
            ),
        )

    def _constant_source(self) -> OffsetSource:
        return "none" if self._constant_ms is None else "calibration"


def _lateness(t0_ms: float, sounds: Sequence[PlayedSound]) -> tuple[float | None, float | None]:
    late = [s.actual_ms - t0_ms - s.planned_ms for s in sounds]
    if not late:
        return None, None
    return round(statistics.median(late), 1), round(max(late), 1)
