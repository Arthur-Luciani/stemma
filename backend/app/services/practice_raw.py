"""Do bruto da tentativa às batidas que a análise recebe (ADR 0040, issue #328), e do bruto da
rodada à constante da calibração (#330).

Funções puras: o ClockSync acerta o horário, o perfil da bateria diz a peça (e o volume, a força do
microfone). O mesmo bruto dá sempre as mesmas batidas.
"""

import statistics
from collections.abc import Sequence
from dataclasses import dataclass, replace

from app.domain.practice.align import Hit
from app.domain.practice.clock_sync import (
    CalibrationMeasure,
    ClockReading,
    ClockSync,
    ClockSyncReport,
    MicArrival,
    PlayedSound,
    measure_between_clicks,
    measure_on_clicks,
)
from app.domain.practice.constants import CALIB_LISTEN_CLICKS
from app.domain.practice.drums.profile import DrumProfile
from app.domain.practice.mic_force import estimated_force
from app.schemas.practice import (
    ClockReadingIn,
    DrumAttemptCreate,
    DrumCalibrationCreate,
    SpeakerAttemptCreate,
    SpeakerCalibrationCreate,
)


@dataclass(frozen=True, slots=True)
class CorrectedHits:
    hits: list[Hit]
    clock_sync: ClockSyncReport


def drum_hits(
    raw: DrumAttemptCreate, profile: DrumProfile, planned_ms: Sequence[float], sync: ClockSync
) -> CorrectedHits:
    """`planned_ms`: o instante de cada som do plano, desde o primeiro tempo."""
    # O que não é batida (a abertura do chimbal, a troca de kit no módulo) fica só no bruto.
    struck = [
        (h.perf_ms, piece)
        for h in raw.hits
        if (piece := profile.piece(bytes.fromhex(h.midi))) is not None
    ]
    synced = sync.drum(
        raw.t0_perf_ms,
        [t for t, _ in struck],
        [PlayedSound(planned_ms[s.i], s.called_ms) for s in raw.sent],
    )
    hits = [
        Hit(t=t, force=p.force, piece=p.piece, zone=p.zone)
        for t, (_, p) in zip(synced.times, struck, strict=True)
    ]
    return CorrectedHits(hits=hits, clock_sync=synced.report)


def speaker_hits(
    raw: SpeakerAttemptCreate, planned_ms: Sequence[float], sync: ClockSync
) -> CorrectedHits:
    synced = sync.speaker(
        raw.t0.ctx_s * 1000,
        [MicArrival(h.ctx_s * 1000, h.mic_delay_ms) for h in raw.hits],
        [PlayedSound(planned_ms[s.i], s.scheduled_ctx_s * 1000) for s in raw.played],
        [_reading(r) for r in raw.clock],
    )
    hits = [
        Hit(t=t, force=None if raw.tap_db is None else estimated_force(h.level_db, raw.tap_db))
        for t, h in zip(synced.times, raw.hits, strict=True)
    ]
    return CorrectedHits(hits=hits, clock_sync=synced.report)


def drum_calibration(raw: DrumCalibrationCreate, profile: DrumProfile) -> CalibrationMeasure:
    return measure_on_clicks(
        [s.planned_ms for s in raw.sent if s.i >= CALIB_LISTEN_CLICKS],
        [h.perf_ms for h in raw.hits if profile.piece(bytes.fromhex(h.midi)) is not None],
    )


def speaker_calibration(raw: SpeakerCalibrationCreate) -> CalibrationMeasure:
    """O atraso que o microfone mediu nos cliques sai antes da conta e volta na constante: num
    celular ele passa de meio segundo, e sozinho tiraria as batidas atrasadas da faixa aceita."""
    measured = [h.mic_delay_ms for h in raw.hits if h.mic_delay_ms is not None]
    known = statistics.median(measured) if measured else 0.0
    measure = measure_between_clicks(
        [s.scheduled_ctx_s * 1000 for s in raw.played],
        [h.ctx_s * 1000 - known for h in raw.hits],
    )
    if measure.constant_ms is None:
        return measure
    return replace(measure, constant_ms=round(measure.constant_ms - known, 1))


def _reading(r: ClockReadingIn) -> ClockReading:
    return ClockReading(
        perf_ms=r.perf_ms,
        ctx_ms=r.ctx_s * 1000,
        out_ctx_ms=None if r.out_ctx_s is None else r.out_ctx_s * 1000,
        out_perf_ms=r.out_perf_ms,
        declared_delay_ms=(r.output_latency_s + r.base_latency_s) * 1000,
    )
