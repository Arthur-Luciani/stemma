"""O ClockSync (ADR 0040, issue #328): põe as batidas em ms desde o primeiro tempo.

Só mexe com tempo: não sabe o rudimento, a peça nem se a batida foi certa. Cada saída tem o seu
relógio, em que o som é agendado e a batida chega:

- bateria: `performance.now()`. Uma constante (a ida do clique mais a volta da batida) corrige tudo;
- alto-falante: o do `AudioContext`. O microfone mede o próprio atraso nos cliques da contagem, e
  ele já é a ida mais a volta: a constante da calibração só vale para a batida sem essa medida.
"""

import statistics
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal

from app.domain.practice.constants import SoundOutput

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
