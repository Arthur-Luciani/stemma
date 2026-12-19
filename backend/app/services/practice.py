"""Prática de rudimentos (épico #288, ADR 0039): os 40 rudimentos e as tentativas guardadas.

A análise é pura (`app.domain.practice`); aqui ela é chamada, guardada e lida. Os agregados (BPM
limpo, primeira limpa, última tentativa) são calculados na hora, a partir das tentativas.
"""

import logging
import uuid
from dataclasses import asdict
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import PracticeAttemptModel
from app.db.types import utcnow
from app.domain.errors import InvalidInputError, NotFoundError
from app.domain.practice.align import Batida
from app.domain.practice.analysis import analisar, notas_esperadas
from app.domain.practice.constants import ANALYSIS_VERSION, BEATS_PER_BAR, MIN_NOTES
from app.domain.rudiments import RUDIMENTS, Rudimento
from app.schemas.practice import (
    CleanMark,
    LastAttempt,
    PracticeAttemptCreate,
    PracticeAttemptOut,
    RudimentOut,
    RudimentProgressOut,
)

logger = logging.getLogger(__name__)

_BY_N = {r.n: r for r in RUDIMENTS}


def _rudiment(n: int) -> Rudimento:
    rud = _BY_N.get(n)
    if rud is None:
        raise InvalidInputError("rudiment_unknown", "Rudimento desconhecido.")
    return rud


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

    def record(self, data: PracticeAttemptCreate) -> PracticeAttemptOut:
        """Analisa a tentativa e guarda com as batidas brutas; devolve o resultado."""
        rud = _rudiment(data.rudiment)
        total_ms = data.bars_requested * BEATS_PER_BAR * 60000.0 / data.bpm
        played_ms = min(data.played_ms, total_ms)
        if notas_esperadas(rud, data.bpm, data.bars_requested, played_ms) < MIN_NOTES:
            raise InvalidInputError(
                "practice_attempt_too_short",
                "Tentativa curta demais para medir. Nada foi guardado.",
            )
        if not data.hits:
            raise InvalidInputError(
                "practice_attempt_no_hits",
                "Nenhuma batida chegou. Nada foi guardado.",
            )
        batidas = [
            Batida(t=h.t - data.t0_ms, forca=h.forca, peca=h.peca, zona=h.zona) for h in data.hits
        ]
        result = analisar(rud, data.bpm, data.bars_requested, played_ms, batidas, data.input)
        row = PracticeAttemptModel(
            rudiment=rud.n,
            bpm=data.bpm,
            input=data.input,
            bars_requested=data.bars_requested,
            bars_played=data.bars_played,
            played_ms=played_ms,
            t0_ms=data.t0_ms,
            latency_ms=data.latency_ms,
            hits=[h.model_dump(exclude_none=True) for h in data.hits],
            result=asdict(result),
            clean=result.tentativa.limpa,
            analysis_version=ANALYSIS_VERSION,
            created_at=utcnow(),
        )
        self.db.add(row)
        self.db.commit()
        logger.info(
            "Tentativa do rudimento %d a %d BPM guardada (%s)",
            rud.n,
            data.bpm,
            "limpa" if row.clean else "não limpa",
        )
        return self._out(row)

    def get(self, attempt_id: uuid.UUID) -> PracticeAttemptOut:
        row = self.db.get(PracticeAttemptModel, attempt_id)
        if row is None:
            raise attempt_not_found()
        return self._out(row)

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
