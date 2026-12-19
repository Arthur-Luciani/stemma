"""Prática de rudimentos (épico #288, ADR 0039): os 40 rudimentos e as tentativas guardadas.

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

from app.db.models import PracticeAttemptModel
from app.db.types import utcnow
from app.domain.errors import InvalidInputError, NotFoundError
from app.domain.practice.align import Batida
from app.domain.practice.analysis import analisar, notas_esperadas
from app.domain.practice.constants import (
    ANALYSIS_VERSION,
    BEATS_PER_BAR,
    MIN_NOTES,
    NOTES_ATTEMPTS,
)
from app.domain.practice.history import (
    ResumoDoTreino,
    TentativaResumo,
    marcas_de_limpo,
    resumo,
    tendencias,
)
from app.domain.rudiments import RUDIMENTS, Rudimento
from app.schemas.practice import (
    CleanMark,
    LastAttempt,
    PracticeAttemptCreate,
    PracticeAttemptItemOut,
    PracticeAttemptListOut,
    PracticeAttemptOut,
    RudimentHistoryOut,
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


# Os números de cada tentativa que as listas usam, lidos do JSON do resultado no próprio SQLite
# (sem carregar as notas de todas as tentativas).
_T = PracticeAttemptModel.result["tentativa"]
_RESUMO_COLS = (
    PracticeAttemptModel.id,
    PracticeAttemptModel.rudiment,
    PracticeAttemptModel.bpm,
    PracticeAttemptModel.input,
    PracticeAttemptModel.created_at,
    PracticeAttemptModel.clean,
    PracticeAttemptModel.played_ms,
    _T["pct_no_tempo"].as_float(),
    _T["firmeza_ms"].as_float(),
    _T["direita"]["media_ms"].as_float(),
    _T["esquerda"]["media_ms"].as_float(),
    _T["acentos"].as_integer(),
    _T["acentos_fortes"].as_integer(),
    _T["fortes_fora"].as_integer(),
)


def _resumo(row: Any) -> TentativaResumo:
    return TentativaResumo(
        id=row[0],
        rudimento=row[1],
        bpm=row[2],
        entrada=row[3],
        quando=row[4],
        limpa=row[5],
        tocado_ms=row[6],
        pct_no_tempo=row[7] or 0.0,
        firmeza_ms=row[8],
        direita_ms=row[9],
        esquerda_ms=row[10],
        acentos=row[11] or 0,
        acentos_fortes=row[12],
        fortes_fora=row[13],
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
        result = analisar(
            rud,
            data.bpm,
            data.bars_requested,
            played_ms,
            batidas,
            data.input,
            saida=data.audio_output,
            latencia_ms=data.latency_ms,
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

    def attempts(self, rudiment: int | None = None) -> PracticeAttemptListOut:
        """As tentativas da mais nova à mais antiga; com `rudiment`, só as dele e o histórico."""
        rud = _rudiment(rudiment) if rudiment is not None else None
        tentativas = self._tentativas(rud.n if rud else None)
        novas = marcas_de_limpo(tentativas)
        items = [
            PracticeAttemptItemOut(
                id=t.id,
                rudiment=t.rudimento,
                bpm=t.bpm,
                input=t.entrada,
                created_at=t.quando,
                clean=t.limpa,
                new_clean_bpm=t.id in novas,
                played_ms=t.tocado_ms,
                pct_in_time=t.pct_no_tempo,
                firmness_ms=t.firmeza_ms,
                right_ms=t.direita_ms,
                left_ms=t.esquerda_ms,
                accents=t.acentos,
                accents_strong=t.acentos_fortes,
                strong_misplaced=t.fortes_fora,
            )
            for t in reversed(tentativas)
        ]
        history = self._history(rud, tentativas) if rud and tentativas else None
        return PracticeAttemptListOut(items=items, history=history)

    def summary(self, tz_offset_min: int = 0) -> ResumoDoTreino:
        """Os números do Seu treino, nos dias do aparelho (`tz_offset_min` = local menos UTC)."""
        return resumo(self._tentativas(None), utcnow(), timedelta(minutes=tz_offset_min))

    def _tentativas(self, rudiment: int | None) -> list[TentativaResumo]:
        """As tentativas na ordem em que foram tocadas."""
        query = select(*_RESUMO_COLS).order_by(PracticeAttemptModel.created_at)
        if rudiment is not None:
            query = query.where(PracticeAttemptModel.rudiment == rudiment)
        return [_resumo(row) for row in self.db.execute(query).all()]

    def _history(self, rud: Rudimento, tentativas: list[TentativaResumo]) -> RudimentHistoryOut:
        ultimas = self.db.scalars(
            select(PracticeAttemptModel.result)
            .where(PracticeAttemptModel.rudiment == rud.n)
            .order_by(PracticeAttemptModel.created_at.desc())
            .limit(NOTES_ATTEMPTS)
        ).all()
        desvios = [
            [p.get("desvio_medio_ms") for p in result.get("posicoes", [])]
            for result in reversed(ultimas)
        ]
        limpas = [t for t in tentativas if t.limpa]
        primeira = limpas[0] if limpas else None
        return RudimentHistoryOut(
            attempts=len(tentativas),
            clean_attempts=len(limpas),
            played_ms=round(sum(t.tocado_ms for t in tentativas), 1),
            first_at=tentativas[0].quando,
            clean_bpm=max((t.bpm for t in limpas), default=None),
            first_clean=CleanMark(bpm=primeira.bpm, at=primeira.quando) if primeira else None,
            trends=tendencias(rud, tentativas, desvios),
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
