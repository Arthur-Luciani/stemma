"""Repertórios (setlists): músicas em ordem para um ensaio ou show (ADR 0029)."""

import logging
import uuid

from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.engine import TEXT_COLLATION
from app.db.models import SessionModel, SetlistItemModel, SetlistModel
from app.db.types import utcnow
from app.domain.errors import ConflictError, InvalidInputError, setlist_not_found
from app.domain.setlists import MAX_SETLIST_ITEMS
from app.domain.text import search_tokens
from app.schemas.sessions import SessionOut
from app.schemas.setlists import SetlistDetailOut, SetlistListOut, SetlistOut, SetlistSave

logger = logging.getLogger(__name__)


def _name_taken() -> ConflictError:
    return ConflictError("setlist_name_taken", "Já existe um repertório com esse nome.")


def _too_many() -> InvalidInputError:
    return InvalidInputError(
        "setlist_full", f"Um repertório tem no máximo {MAX_SETLIST_ITEMS} músicas."
    )


class SetlistService:
    def __init__(self, db: Session) -> None:
        self.db = db

    # --- leitura -----------------------------------------------------------

    def list_all(
        self, *, q: str | None = None, session_id: uuid.UUID | None = None
    ) -> SetlistListOut:
        """Repertórios em ordem alfabética, com a contagem. `q` busca no nome (sem acento nem
        caixa); com `session_id`, diz em quais a música está."""
        counts = (
            select(SetlistItemModel.setlist_id, func.count().label("n"))
            .group_by(SetlistItemModel.setlist_id)
            .subquery()
        )
        rows = self.db.execute(
            select(SetlistModel, func.coalesce(counts.c.n, 0))
            .outerjoin(counts, counts.c.setlist_id == SetlistModel.id)
            .order_by(SetlistModel.name.collate(TEXT_COLLATION), SetlistModel.created_at)
        ).all()
        tokens = search_tokens(q).split()
        if tokens:
            rows = [r for r in rows if all(t in search_tokens(r[0].name) for t in tokens)]
        containing: set[uuid.UUID] = set()
        if session_id is not None:
            containing = set(
                self.db.scalars(
                    select(SetlistItemModel.setlist_id).where(
                        SetlistItemModel.session_id == session_id
                    )
                )
            )
        items = [
            SetlistOut(
                id=setlist.id,
                name=setlist.name,
                count=count,
                contains=(setlist.id in containing) if session_id is not None else None,
            )
            for setlist, count in rows
        ]
        total = self.db.scalar(select(func.count()).select_from(SessionModel)) or 0
        return SetlistListOut(items=items, library_total=total)

    def get(self, setlist_id: uuid.UUID) -> SetlistDetailOut:
        setlist = self._get_row(setlist_id)
        sessions = self.db.scalars(
            select(SessionModel)
            .join(SetlistItemModel, SetlistItemModel.session_id == SessionModel.id)
            .where(SetlistItemModel.setlist_id == setlist_id)
            .order_by(SetlistItemModel.position)
        ).all()
        return SetlistDetailOut(
            id=setlist.id,
            name=setlist.name,
            sessions=[SessionOut.model_validate(s) for s in sessions],
        )

    # --- escrita -----------------------------------------------------------

    def create(self, data: SetlistSave) -> SetlistOut:
        self._ensure_name_free(data.name)
        self._ensure_sessions_exist(data.session_ids)
        setlist = SetlistModel(name=data.name)
        self.db.add(setlist)
        self.db.flush()
        self._replace_items(setlist.id, data.session_ids)
        self.db.commit()
        logger.info("Repertório %r criado com %d músicas", data.name, len(data.session_ids))
        return SetlistOut(id=setlist.id, name=setlist.name, count=len(data.session_ids))

    def save(self, setlist_id: uuid.UUID, data: SetlistSave) -> SetlistOut:
        """Troca nome e músicas de uma vez, na ordem dada (o Salvar do editor)."""
        setlist = self._get_row(setlist_id)
        self._ensure_name_free(data.name, except_id=setlist_id)
        self._ensure_sessions_exist(data.session_ids)
        setlist.name = data.name
        setlist.updated_at = utcnow()
        self._replace_items(setlist_id, data.session_ids)
        self.db.commit()
        return SetlistOut(id=setlist.id, name=setlist.name, count=len(data.session_ids))

    def delete(self, setlist_id: uuid.UUID) -> None:
        setlist = self._get_row(setlist_id)
        self.db.delete(setlist)
        self.db.commit()
        logger.info("Repertório %r excluído", setlist.name)

    def add_session(self, setlist_id: uuid.UUID, session_id: uuid.UUID) -> SetlistOut:
        """Põe a música no fim do repertório (se já está, nada muda)."""
        setlist = self._get_row(setlist_id)
        self._ensure_sessions_exist([session_id])
        exists = self.db.get(SetlistItemModel, (setlist_id, session_id))
        if exists is None:
            count = self._count(setlist_id)
            if count >= MAX_SETLIST_ITEMS:
                raise _too_many()
            last = self.db.scalar(
                select(func.max(SetlistItemModel.position)).where(
                    SetlistItemModel.setlist_id == setlist_id
                )
            )
            self.db.add(
                SetlistItemModel(
                    setlist_id=setlist_id,
                    session_id=session_id,
                    position=0 if last is None else last + 1,
                )
            )
            setlist.updated_at = utcnow()
            try:
                self.db.commit()
            except IntegrityError:
                # Outro pedido pôs a mesma música entre a checagem e o commit: já está lá.
                self.db.rollback()
                setlist = self._get_row(setlist_id)
        return self._out(setlist)

    def remove_session(self, setlist_id: uuid.UUID, session_id: uuid.UUID) -> SetlistOut:
        """Tira a música do repertório (se não está, nada muda)."""
        setlist = self._get_row(setlist_id)
        self.db.execute(
            delete(SetlistItemModel).where(
                SetlistItemModel.setlist_id == setlist_id,
                SetlistItemModel.session_id == session_id,
            )
        )
        setlist.updated_at = utcnow()
        self.db.commit()
        return self._out(setlist)

    # --- auxiliares --------------------------------------------------------

    def _get_row(self, setlist_id: uuid.UUID) -> SetlistModel:
        setlist = self.db.get(SetlistModel, setlist_id)
        if setlist is None:
            raise setlist_not_found()
        return setlist

    def _count(self, setlist_id: uuid.UUID) -> int:
        return (
            self.db.scalar(
                select(func.count())
                .select_from(SetlistItemModel)
                .where(SetlistItemModel.setlist_id == setlist_id)
            )
            or 0
        )

    def _out(self, setlist: SetlistModel) -> SetlistOut:
        return SetlistOut(id=setlist.id, name=setlist.name, count=self._count(setlist.id))

    def _ensure_name_free(self, name: str, except_id: uuid.UUID | None = None) -> None:
        key = name.casefold()
        for other_id, other in self.db.execute(select(SetlistModel.id, SetlistModel.name)):
            if other_id != except_id and other.casefold() == key:
                raise _name_taken()

    def _ensure_sessions_exist(self, session_ids: list[uuid.UUID]) -> None:
        if not session_ids:
            return
        found = set(
            self.db.scalars(select(SessionModel.id).where(SessionModel.id.in_(session_ids)))
        )
        if len(found) != len(set(session_ids)):
            raise InvalidInputError(
                "setlist_session_missing",
                "Uma das músicas não existe mais. Recarregue o repertório.",
            )

    def _replace_items(self, setlist_id: uuid.UUID, session_ids: list[uuid.UUID]) -> None:
        self.db.execute(delete(SetlistItemModel).where(SetlistItemModel.setlist_id == setlist_id))
        self.db.add_all(
            SetlistItemModel(setlist_id=setlist_id, session_id=sid, position=i)
            for i, sid in enumerate(session_ids)
        )
