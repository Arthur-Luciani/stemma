"""Trechos da música: nome, A e B por sessão (ADR 0022). O loop não é salvo: é o trecho ativo
na tela de Trechos."""

import logging
import uuid

from sqlalchemy import func, select

from app.db.models import SectionModel
from app.domain.errors import ConflictError, InvalidInputError, NotFoundError
from app.domain.sections import (
    MAX_SECTIONS,
    MIN_SECTION_S,
    SECTION_END_SLACK_S,
    SECTION_EPSILON_S,
)
from app.schemas.sections import SectionCreate, SectionOut, SectionUpdate
from app.services.sessions import SessionService

logger = logging.getLogger(__name__)


def section_not_found() -> NotFoundError:
    return NotFoundError("section_not_found", "Trecho não encontrado.")


class SectionService:
    def __init__(self, sessions: SessionService) -> None:
        self.sessions = sessions
        self.db = sessions.db

    def list(self, session_id: uuid.UUID) -> list[SectionOut]:
        self.sessions.get(session_id)
        rows = self.db.scalars(
            select(SectionModel)
            .where(SectionModel.session_id == session_id)
            .order_by(SectionModel.start_s, SectionModel.created_at)
        ).all()
        return [SectionOut.model_validate(row) for row in rows]

    def create(self, session_id: uuid.UUID, data: SectionCreate) -> SectionOut:
        session = self.sessions.get(session_id)
        count = self.db.scalar(
            select(func.count())
            .select_from(SectionModel)
            .where(SectionModel.session_id == session_id)
        )
        if (count or 0) >= MAX_SECTIONS:
            raise ConflictError(
                "section_limit", f"Cada música tem no máximo {MAX_SECTIONS} trechos."
            )
        _check_range(data.start_s, data.end_s, session.duration_s)
        row = SectionModel(
            session_id=session_id, name=data.name, start_s=data.start_s, end_s=data.end_s
        )
        self.db.add(row)
        self.db.commit()
        logger.info("Trecho %r criado na sessão %s", row.name, session.code)
        return SectionOut.model_validate(row)

    def update(
        self, session_id: uuid.UUID, section_id: uuid.UUID, data: SectionUpdate
    ) -> SectionOut:
        session = self.sessions.get(session_id)
        row = self._get_row(session_id, section_id)
        # Só confere A e B quando eles mudam: renomear não pode falhar por um trecho que ficou
        # além do fim depois de reprocessar a música.
        if data.start_s is not None or data.end_s is not None:
            start = row.start_s if data.start_s is None else data.start_s
            end = row.end_s if data.end_s is None else data.end_s
            _check_range(start, end, session.duration_s)
            row.start_s = start
            row.end_s = end
        if data.name is not None:
            row.name = data.name
        self.db.commit()
        return SectionOut.model_validate(row)

    def delete(self, session_id: uuid.UUID, section_id: uuid.UUID) -> None:
        self.sessions.get(session_id)
        row = self._get_row(session_id, section_id)
        self.db.delete(row)
        self.db.commit()
        logger.info("Trecho %r excluído", row.name)

    def _get_row(self, session_id: uuid.UUID, section_id: uuid.UUID) -> SectionModel:
        row = self.db.get(SectionModel, section_id)
        # Trecho de outra música também é "não encontrado".
        if row is None or row.session_id != session_id:
            raise section_not_found()
        return row


def _check_range(start: float, end: float, duration: float | None) -> None:
    if end - start < MIN_SECTION_S - SECTION_EPSILON_S:
        raise InvalidInputError(
            "section_too_short", "O B precisa ficar pelo menos 0,5 s depois do A."
        )
    if duration is not None and end > duration + SECTION_END_SLACK_S:
        raise InvalidInputError("section_out_of_range", "O trecho passa do fim da música.")
