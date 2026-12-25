"""Prática de rudimentos (épico #288, ADR 0039): os 40 rudimentos, a sequência
de cada tentativa (ADR 0040) e as tentativas guardadas.

A análise é pura (`app.domain.practice`); aqui ela é chamada, guardada e lida. Os agregados (BPM
limpo, primeira limpa, última tentativa) são calculados na hora, a partir das tentativas.
"""

import logging
import math
import uuid
from dataclasses import asdict
from datetime import timedelta
from typing import Any, NamedTuple

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import (
    PracticeAttemptModel,
    PracticeAttemptRawModel,
    PracticeCalibrationModel,
    PracticePlanModel,
)
from app.db.types import utcnow
from app.domain.errors import ConflictError, InvalidInputError, NotFoundError
from app.domain.practice.align import Hit
from app.domain.practice.analysis import PerformanceEvaluator
from app.domain.practice.clock_sync import ClockSync
from app.domain.practice.constants import (
    ANALYSIS_VERSION,
    BEATS_PER_BAR,
    CALIB_MAX_SPREAD_MS,
    MIN_NOTES,
    NOTES_ATTEMPTS,
    SoundOutput,
)
from app.domain.practice.drums.profile import DrumProfile
from app.domain.practice.drums.registry import profile_by_id
from app.domain.practice.history import (
    AttemptSummary,
    PracticeSummary,
    clean_bpm_marks,
    history_trends,
    summarize,
)
from app.domain.practice.sequence import PlannedSound, SequenceBuilder
from app.domain.rudiments import RUDIMENTS, Rudiment
from app.schemas.practice import (
    RAW_ATTEMPT,
    CalibrationCreate,
    CalibrationOut,
    CalibrationPlanOut,
    CleanMark,
    DrumAttemptCreate,
    DrumCalibrationCreate,
    LastAttempt,
    PlannedNoteOut,
    PlannedSoundOut,
    PracticeAttemptItemOut,
    PracticeAttemptListOut,
    PracticeAttemptOut,
    PracticePlanCreate,
    PracticePlanOut,
    RawAttemptCreate,
    RudimentHistoryOut,
    RudimentOut,
    RudimentProgressOut,
)
from app.services.practice_raw import (
    drum_calibration,
    drum_hits,
    speaker_calibration,
    speaker_hits,
)

logger = logging.getLogger(__name__)

_BY_N = {r.n: r for r in RUDIMENTS}


def _rudiment(n: int) -> Rudiment:
    rud = _BY_N.get(n)
    if rud is None:
        raise InvalidInputError("rudiment_unknown", "Rudimento desconhecido.")
    return rud


def _profile(profile_id: str) -> DrumProfile:
    profile = profile_by_id(profile_id)
    if profile is None:
        raise InvalidInputError(
            "drum_profile_unknown",
            "O app ainda não conhece esta bateria e não consegue tocar por ela.",
        )
    return profile


class _HowToTap(NamedTuple):
    off_beat: str
    again: str


# Como se bate em cada rodada, para as recusas da calibração.
_HOW_TO_TAP: dict[SoundOutput, _HowToTap] = {
    "drum_midi": _HowToTap("longe dos cliques", "uma vez junto com cada clique"),
    "speaker": _HowToTap("longe do meio dos cliques", "uma vez entre um clique e o outro"),
}


def _sound_out(s: PlannedSound) -> PlannedSoundOut:
    return PlannedSoundOut(
        t_ms=s.t_ms,
        kind=s.kind,
        strong=s.strong,
        count_in=s.count_in,
        midi=s.midi.hex(" ").upper() if s.midi is not None else None,
    )


# Os números de cada tentativa que as listas usam, lidos do JSON do resultado no próprio SQLite
# (sem carregar as notas de todas as tentativas).
_T = PracticeAttemptModel.result["totals"]
_SUMMARY_COLS = (
    PracticeAttemptModel.id,
    PracticeAttemptModel.rudiment,
    PracticeAttemptModel.bpm,
    PracticeAttemptModel.input,
    PracticeAttemptModel.created_at,
    PracticeAttemptModel.clean,
    PracticeAttemptModel.played_ms,
    _T["pct_in_time"].as_float(),
    _T["firmness_ms"].as_float(),
    _T["right"]["mean_ms"].as_float(),
    _T["left"]["mean_ms"].as_float(),
    _T["accents"].as_integer(),
    _T["accents_strong"].as_integer(),
    _T["strong_misplaced"].as_integer(),
)


def _summary(row: Any) -> AttemptSummary:
    return AttemptSummary(
        id=row[0],
        rudiment=row[1],
        bpm=row[2],
        input=row[3],
        at=row[4],
        clean=row[5],
        played_ms=row[6],
        pct_in_time=row[7] or 0.0,
        firmness_ms=row[8],
        right_ms=row[9],
        left_ms=row[10],
        accents=row[11] or 0,
        accents_strong=row[12],
        strong_misplaced=row[13],
    )


def attempt_not_found() -> NotFoundError:
    return NotFoundError("practice_attempt_not_found", "Tentativa não encontrada.")


class PracticeService:
    def __init__(self, db: Session) -> None:
        self.db = db

    def rudiments(self) -> list[RudimentOut]:
        progress = self._progress()
        return [
            RudimentOut.model_validate(
                {**asdict(r), "progress": progress.get(r.n, RudimentProgressOut())}
            )
            for r in RUDIMENTS
        ]

    def plan(self, data: PracticePlanCreate) -> PracticePlanOut:
        """Monta a sequência da tentativa, guarda e devolve inteira."""
        rud = _rudiment(data.rudiment)
        profile = _profile(data.profile) if data.profile is not None else None
        sequence = SequenceBuilder(profile).build(rud, data.bpm, data.bars)
        out = PracticePlanOut(
            plan_id=uuid.uuid4(),
            bpm=data.bpm,
            slot_ms=sequence.slot_ms,
            sounds=[_sound_out(s) for s in sequence.sounds],
            notes=[
                PlannedNoteOut(k=n.k, t_ms=n.t, hand=n.hand, accent=n.accent)
                for n in sequence.notes
            ],
        )
        stored = out.model_dump(mode="json", exclude_none=True)
        self.db.add(
            PracticePlanModel(
                id=out.plan_id,
                rudiment=rud.n,
                bpm=data.bpm,
                bars=data.bars,
                output=data.output,
                profile=data.profile,
                slot_ms=out.slot_ms,
                sounds=stored["sounds"],
                notes=stored["notes"],
                created_at=utcnow(),
            )
        )
        self.db.commit()
        return out

    def calibration_plan(self, profile_id: str | None) -> CalibrationPlanOut:
        """A rodada da calibração, igual para todos; com o perfil, os cliques levam os bytes."""
        profile = _profile(profile_id) if profile_id is not None else None
        plan = SequenceBuilder(profile).calibration()
        return CalibrationPlanOut(
            sounds=[_sound_out(s) for s in plan.sounds], tap_on=plan.tap_on, taps=plan.taps
        )

    def calibrate(self, data: CalibrationCreate) -> CalibrationOut:
        """Mede a constante de ida e volta de uma rodada e guarda, com o bruto intacto."""
        if isinstance(data, DrumCalibrationCreate):
            profile = _profile(data.profile)
            measure = drum_calibration(data, profile)
        else:
            profile = None
            measure = speaker_calibration(data)
        how = _HOW_TO_TAP[data.output]
        if measure.constant_ms is None or measure.spread_ms is None:
            if measure.off_beat > measure.taps:
                raise InvalidInputError(
                    "practice_calibration_off_beat",
                    f"As batidas caíram {how.off_beat}. Calibre de novo, batendo {how.again}.",
                )
            raise InvalidInputError(
                "practice_calibration_few_taps",
                f"Batidas de menos para calibrar: {measure.taps} de {measure.asked}. Calibre de"
                f" novo, batendo {how.again}.",
            )
        if measure.spread_ms > CALIB_MAX_SPREAD_MS:
            # Nada é guardado, então os números só ficam aqui.
            logger.info(
                "Calibração da Prática recusada (%s): %.1f ms, variação de %.1f ms",
                data.output,
                measure.constant_ms,
                measure.spread_ms,
            )
            spread = f"{measure.spread_ms:.1f}".replace(".", ",")
            raise InvalidInputError(
                "practice_calibration_irregular",
                f"As batidas variaram demais: ±{spread} ms, e o limite é"
                f" ±{CALIB_MAX_SPREAD_MS:.0f} ms. Calibre de novo, batendo {how.again}.",
            )
        row = PracticeCalibrationModel(
            id=uuid.uuid4(),
            output=data.output,
            profile=profile.id if profile else None,
            constant_ms=measure.constant_ms,
            spread_ms=measure.spread_ms,
            data=data.model_dump(mode="json", exclude_unset=True),
            created_at=utcnow(),
        )
        self.db.add(row)
        self.db.commit()
        logger.info(
            "Calibração da Prática guardada (%s): %.1f ms, variação de %.1f ms",
            row.output,
            row.constant_ms,
            row.spread_ms,
        )
        return CalibrationOut(id=row.id, constant_ms=row.constant_ms, spread_ms=row.spread_ms)

    def record(self, data: RawAttemptCreate) -> PracticeAttemptOut:
        """Analisa a tentativa e guarda, com o bruto intacto; devolve o resultado."""
        row = PracticeAttemptModel(id=uuid.uuid4(), created_at=utcnow())
        self._fill_from_raw(row, data)
        self.db.add(
            PracticeAttemptRawModel(
                attempt_id=row.id,
                plan_id=data.plan_id,
                data=data.model_dump(mode="json", exclude_unset=True),
            )
        )
        self.db.add(row)
        self.db.commit()
        logger.info(
            "Tentativa do rudimento %d a %d BPM guardada (%s)",
            row.rudiment,
            row.bpm,
            "clean" if row.clean else "não limpa",
        )
        return self._out(row)

    def recalculate(self, attempt_id: uuid.UUID) -> PracticeAttemptOut:
        """Refaz a conta da tentativa do zero, a partir do bruto, e guarda o resultado novo."""
        row = self.db.get(PracticeAttemptModel, attempt_id)
        if row is None:
            raise attempt_not_found()
        raw = self.db.get(PracticeAttemptRawModel, attempt_id)
        if raw is None:
            raise ConflictError(
                "practice_attempt_without_raw",
                "Esta tentativa é de antes de o app guardar o registro completo, e não dá para"
                " refazer a conta dela.",
            )
        self._fill_from_raw(row, RAW_ATTEMPT.validate_python(raw.data))
        self.db.commit()
        return self._out(row)

    def _fill_from_raw(self, row: PracticeAttemptModel, raw: RawAttemptCreate) -> None:
        """Tudo o que sai do bruto: as batidas corrigidas, a conta do ClockSync e o resultado."""
        plan = self._plan_of(raw)
        planned_ms = [float(s["t_ms"]) for s in plan.sounds]
        sync = ClockSync(self._constant_ms(raw))
        if isinstance(raw, DrumAttemptCreate):
            corrected = drum_hits(raw, _profile(raw.profile), planned_ms, sync)
        else:
            corrected = speaker_hits(raw, planned_ms, sync)
        bar_ms = BEATS_PER_BAR * 60000.0 / plan.bpm
        row.input = raw.input
        # O compasso interrompido conta. A folga é o arredondamento do relógio.
        row.bars_played = min(plan.bars, max(1, math.ceil(raw.played_ms / bar_ms - 1e-6)))
        # As batidas já contam do primeiro tempo, sem latência a descontar.
        row.t0_ms = 0.0
        row.latency_ms = None
        row.hits = [{k: v for k, v in asdict(h).items() if v is not None} for h in corrected.hits]
        row.clock_sync = asdict(corrected.clock_sync)
        self._analyze(
            row, _rudiment(plan.rudiment), plan.bpm, plan.bars, raw.played_ms, corrected.hits
        )

    def _plan_of(self, raw: RawAttemptCreate) -> PracticePlanModel:
        """O plano que a tentativa tocou, conferido com o que ela diz."""
        plan = self.db.get(PracticePlanModel, raw.plan_id)
        if plan is None:
            raise InvalidInputError(
                "practice_plan_unknown",
                "O PC não tem a sequência desta tentativa. Nada foi guardado.",
            )
        profile = raw.profile if isinstance(raw, DrumAttemptCreate) else None
        cited = (
            [s.i for s in raw.sent]
            if isinstance(raw, DrumAttemptCreate)
            else [p.i for p in raw.played]
        )
        if (plan.output, plan.profile) != (raw.output, profile) or any(
            i >= len(plan.sounds) for i in cited
        ):
            raise InvalidInputError(
                "practice_plan_mismatch",
                "A tentativa não corresponde à sequência montada para ela. Nada foi guardado.",
            )
        return plan

    def _constant_ms(self, raw: RawAttemptCreate) -> float | None:
        """A constante da calibração que a tentativa cita; sem calibração, `None`."""
        if raw.calibration_id is None:
            return None
        calibration = self.db.get(PracticeCalibrationModel, raw.calibration_id)
        if calibration is None:
            raise InvalidInputError(
                "practice_calibration_unknown",
                "O PC não tem a calibração desta tentativa. Calibre de novo nos Ajustes.",
            )
        profile = raw.profile if isinstance(raw, DrumAttemptCreate) else None
        if (calibration.output, calibration.profile) != (raw.output, profile):
            raise InvalidInputError(
                "practice_calibration_mismatch",
                "A calibração desta tentativa é de outra bateria ou de outra saída do som."
                " Calibre de novo nos Ajustes.",
            )
        return calibration.constant_ms

    def _analyze(
        self,
        row: PracticeAttemptModel,
        rud: Rudiment,
        bpm: int,
        bars: int,
        played_ms: float,
        hits: list[Hit],
    ) -> None:
        """Avalia as batidas (em ms desde o primeiro tempo) e põe o resultado na tentativa."""
        played_ms = min(played_ms, bars * BEATS_PER_BAR * 60000.0 / bpm)
        evaluator = PerformanceEvaluator(rud, bpm, bars, played_ms)
        if len(evaluator.expected) < MIN_NOTES:
            raise InvalidInputError(
                "practice_attempt_too_short",
                "Tentativa curta demais para medir. Nada foi guardado.",
            )
        if not hits:
            raise InvalidInputError(
                "practice_attempt_no_hits",
                "Nenhuma batida chegou. Nada foi guardado.",
            )
        # Pelo microfone, a força sai do volume.
        result = evaluator.evaluate(
            hits, force="estimated" if row.input == "microphone" else "measured"
        )
        row.rudiment = rud.n
        row.bpm = bpm
        row.bars_requested = bars
        row.played_ms = played_ms
        row.result = asdict(result)
        row.clean = result.totals.clean
        row.analysis_version = ANALYSIS_VERSION

    def get(self, attempt_id: uuid.UUID) -> PracticeAttemptOut:
        row = self.db.get(PracticeAttemptModel, attempt_id)
        if row is None:
            raise attempt_not_found()
        return self._out(row)

    def attempts(self, rudiment: int | None = None) -> PracticeAttemptListOut:
        """As tentativas da mais nova à mais antiga; com `rudiment`, só as dele e o histórico."""
        rud = _rudiment(rudiment) if rudiment is not None else None
        attempts = self._attempts(rud.n if rud else None)
        new_marks = clean_bpm_marks(attempts)
        items = [
            PracticeAttemptItemOut(
                id=t.id,
                rudiment=t.rudiment,
                bpm=t.bpm,
                input=t.input,
                created_at=t.at,
                clean=t.clean,
                new_clean_bpm=t.id in new_marks,
                played_ms=t.played_ms,
                pct_in_time=t.pct_in_time,
                firmness_ms=t.firmness_ms,
                right_ms=t.right_ms,
                left_ms=t.left_ms,
                accents=t.accents,
                accents_strong=t.accents_strong,
                strong_misplaced=t.strong_misplaced,
            )
            for t in reversed(attempts)
        ]
        history = self._history(rud, attempts) if rud and attempts else None
        return PracticeAttemptListOut(items=items, history=history)

    def summary(self, tz_offset_min: int = 0) -> PracticeSummary:
        """Os números do Seu treino, nos dias do aparelho (`tz_offset_min` = local menos UTC)."""
        return summarize(self._attempts(None), utcnow(), timedelta(minutes=tz_offset_min))

    def _attempts(self, rudiment: int | None) -> list[AttemptSummary]:
        """As tentativas na ordem em que foram tocadas."""
        query = select(*_SUMMARY_COLS).order_by(PracticeAttemptModel.created_at)
        if rudiment is not None:
            query = query.where(PracticeAttemptModel.rudiment == rudiment)
        return [_summary(row) for row in self.db.execute(query).all()]

    def _history(self, rud: Rudiment, attempts: list[AttemptSummary]) -> RudimentHistoryOut:
        latest = self.db.scalars(
            select(PracticeAttemptModel.result)
            .where(PracticeAttemptModel.rudiment == rud.n)
            .order_by(PracticeAttemptModel.created_at.desc())
            .limit(NOTES_ATTEMPTS)
        ).all()
        deviations = [
            [p.get("mean_deviation_ms") for p in result.get("positions", [])]
            for result in reversed(latest)
        ]
        clean = [t for t in attempts if t.clean]
        first = clean[0] if clean else None
        return RudimentHistoryOut(
            attempts=len(attempts),
            clean_attempts=len(clean),
            played_ms=round(sum(t.played_ms for t in attempts), 1),
            first_at=attempts[0].at,
            clean_bpm=max((t.bpm for t in clean), default=None),
            first_clean=CleanMark(bpm=first.bpm, at=first.at) if first else None,
            trends=history_trends(rud, attempts, deviations),
        )

    def _out(self, row: PracticeAttemptModel) -> PracticeAttemptOut:
        before = self.db.scalar(
            select(PracticeAttemptModel.bpm)
            .where(
                PracticeAttemptModel.rudiment == row.rudiment,
                PracticeAttemptModel.clean.is_(True),
                PracticeAttemptModel.created_at < row.created_at,
            )
            .order_by(PracticeAttemptModel.bpm.desc())
            .limit(1)
        )
        data: dict[str, Any] = {
            "id": row.id,
            "rudiment": row.rudiment,
            "bpm": row.bpm,
            "input": row.input,
            "bars_requested": row.bars_requested,
            "bars_played": row.bars_played,
            "played_ms": row.played_ms,
            "latency_ms": row.latency_ms,
            "created_at": row.created_at,
            "analysis_version": row.analysis_version,
            "clean": row.clean,
            "clean_bpm_before": before,
            "new_clean_bpm": row.clean and (before is None or row.bpm > before),
            "result": row.result,
            "clock_sync": row.clock_sync,
        }
        return PracticeAttemptOut.model_validate(data)

    def _progress(self) -> dict[int, RudimentProgressOut]:
        """BPM limpo, primeira limpa e última tentativa de cada rudimento tocado."""
        rows = self.db.execute(
            select(
                PracticeAttemptModel.id,
                PracticeAttemptModel.rudiment,
                PracticeAttemptModel.bpm,
                PracticeAttemptModel.clean,
                PracticeAttemptModel.created_at,
            ).order_by(PracticeAttemptModel.created_at)
        ).all()
        out: dict[int, RudimentProgressOut] = {}
        for attempt_id, n, bpm, clean, at in rows:
            p = out.setdefault(n, RudimentProgressOut())
            p.attempts += 1
            p.last_attempt = LastAttempt(id=attempt_id, at=at, bpm=bpm, clean=clean)
            if clean:
                if p.first_clean is None:
                    p.first_clean = CleanMark(bpm=bpm, at=at)
                p.clean_bpm = max(bpm, p.clean_bpm or 0)
        return out
