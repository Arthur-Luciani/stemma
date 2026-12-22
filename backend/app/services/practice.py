"""Prática de rudimentos (épico #288, ADR 0039): os 40 rudimentos, a sequência
de cada tentativa (ADR 0040) e as tentativas guardadas.

A análise é pura (`app.domain.practice`); aqui ela é chamada, guardada e lida. Os agregados (BPM
limpo, primeira limpa, última tentativa) são calculados na hora, a partir das tentativas.
"""

import logging
import uuid
from dataclasses import asdict
from datetime import timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import PracticeAttemptModel, PracticePlanModel
from app.db.types import utcnow
from app.domain.errors import InvalidInputError, NotFoundError
from app.domain.practice.align import Hit
from app.domain.practice.analysis import analyze, expected_note_count
from app.domain.practice.constants import (
    ANALYSIS_VERSION,
    BEATS_PER_BAR,
    MIN_NOTES,
    NOTES_ATTEMPTS,
)
from app.domain.practice.drums.registry import profile_by_id
from app.domain.practice.history import (
    AttemptSummary,
    PracticeSummary,
    clean_bpm_marks,
    history_trends,
    summarize,
)
from app.domain.practice.sequence import SequenceBuilder
from app.domain.rudiments import RUDIMENTS, Rudiment
from app.schemas.practice import (
    CleanMark,
    LastAttempt,
    PlannedNoteOut,
    PlannedSoundOut,
    PracticeAttemptCreate,
    PracticeAttemptItemOut,
    PracticeAttemptListOut,
    PracticeAttemptOut,
    PracticePlanCreate,
    PracticePlanOut,
    RudimentHistoryOut,
    RudimentOut,
    RudimentProgressOut,
)

logger = logging.getLogger(__name__)

_BY_N = {r.n: r for r in RUDIMENTS}


def _rudiment(n: int) -> Rudiment:
    rud = _BY_N.get(n)
    if rud is None:
        raise InvalidInputError("rudiment_unknown", "Rudimento desconhecido.")
    return rud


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
        profile = profile_by_id(data.profile) if data.profile is not None else None
        if data.profile is not None and profile is None:
            raise InvalidInputError(
                "drum_profile_unknown",
                "O app ainda não conhece esta bateria e não consegue tocar por ela.",
            )
        sequence = SequenceBuilder(profile).build(rud, data.bpm, data.bars)
        out = PracticePlanOut(
            plan_id=uuid.uuid4(),
            bpm=data.bpm,
            slot_ms=sequence.slot_ms,
            sounds=[
                PlannedSoundOut(
                    t_ms=s.t_ms,
                    kind=s.kind,
                    strong=s.strong,
                    count_in=s.count_in,
                    midi=s.midi.hex(" ").upper() if s.midi is not None else None,
                )
                for s in sequence.sounds
            ],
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

    def record(self, data: PracticeAttemptCreate) -> PracticeAttemptOut:
        """Analisa a tentativa e guarda com as batidas brutas; devolve o resultado."""
        rud = _rudiment(data.rudiment)
        total_ms = data.bars_requested * BEATS_PER_BAR * 60000.0 / data.bpm
        played_ms = min(data.played_ms, total_ms)
        if expected_note_count(rud, data.bpm, data.bars_requested, played_ms) < MIN_NOTES:
            raise InvalidInputError(
                "practice_attempt_too_short",
                "Tentativa curta demais para medir. Nada foi guardado.",
            )
        if not data.hits:
            raise InvalidInputError(
                "practice_attempt_no_hits",
                "Nenhuma batida chegou. Nada foi guardado.",
            )
        hits = [
            Hit(t=h.t - data.t0_ms, force=h.force, piece=h.piece, zone=h.zone) for h in data.hits
        ]
        result = analyze(
            rud,
            data.bpm,
            data.bars_requested,
            played_ms,
            hits,
            data.input,
            output=data.audio_output,
            latency_ms=data.latency_ms,
        )
        row = PracticeAttemptModel(
            rudiment=rud.n,
            bpm=data.bpm,
            input=data.input,
            bars_requested=data.bars_requested,
            bars_played=data.bars_played,
            played_ms=played_ms,
            t0_ms=data.t0_ms,
            latency_ms=data.latency_ms,
            audio_output=data.audio_output,
            hits=[h.model_dump(exclude_none=True) for h in data.hits],
            result=asdict(result),
            clean=result.totals.clean,
            analysis_version=ANALYSIS_VERSION,
            created_at=utcnow(),
        )
        self.db.add(row)
        self.db.commit()
        logger.info(
            "Tentativa do rudimento %d a %d BPM guardada (%s)",
            rud.n,
            data.bpm,
            "clean" if row.clean else "não limpa",
        )
        return self._out(row)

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
            "audio_output": row.audio_output,
            "created_at": row.created_at,
            "analysis_version": row.analysis_version,
            "clean": row.clean,
            "clean_bpm_before": before,
            "new_clean_bpm": row.clean and (before is None or row.bpm > before),
            "result": row.result,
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
