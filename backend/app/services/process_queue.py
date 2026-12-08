"""Pôr uma música na fila de processamento: a parte de banco, compartilhada pela API (`JobService`)
e pela lane `cloud` (o `cloud_fetch` que reprocessa a partir do original, #175)."""

import uuid

from sqlalchemy import update
from sqlalchemy.orm import Session

from app.db.models import JobModel, SessionEventModel, SessionModel
from app.db.types import utcnow
from app.domain.enums import DISMISSABLE_JOB_STATES, JobKind, JobState, SessionState


def queue_process(
    db: Session, session_id: uuid.UUID, *, from_states: tuple[SessionState, ...]
) -> tuple[JobModel, list[uuid.UUID]] | None:
    """Move a sessão para `queued` e cria o job `process`, num commit só. Condicional no estado:
    duas chamadas simultâneas não criam dois jobs. Devolve o job e os jobs encerrados que saíram
    do dock; `None` se a sessão não estava em `from_states` (nada muda)."""
    moved = db.scalar(
        update(SessionModel)
        .where(SessionModel.id == session_id, SessionModel.state.in_(from_states))
        .values(state=SessionState.QUEUED, progress=0.0, error_code=None, error_message=None)
        .returning(SessionModel.id)
    )
    if moved is None:
        db.rollback()
        return None
    # Jobs encerrados anteriores desta sessão saem do dock.
    dismissed = list(
        db.scalars(
            update(JobModel)
            .where(
                JobModel.session_id == session_id,
                JobModel.state.in_(DISMISSABLE_JOB_STATES),
                JobModel.dismissed_at.is_(None),
            )
            .values(dismissed_at=utcnow())
            .returning(JobModel.id)
        ).all()
    )
    job = JobModel(kind=JobKind.PROCESS, session_id=session_id, state=JobState.QUEUED)
    db.add(job)
    db.flush()
    db.add(SessionEventModel(session_id=session_id, type="queued", payload={"job_id": str(job.id)}))
    db.commit()
    return job, dismissed
