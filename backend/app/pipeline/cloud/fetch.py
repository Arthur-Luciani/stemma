"""`cloud_fetch` (ADR 0030, #175): traz de volta para o PC o original e os stems de uma música que
só está na nuvem. Prioridade alta: alguém abriu a música e espera para tocar.

- cada arquivo vai para `<destino>.partial`, tem o MD5 conferido na passagem e só então é
  renomeado (`os.replace`); falha ou cancelamento não deixam arquivo pela metade;
- o progresso (0–100, em bytes) chega ao mixer pelo `session.updated` (`fetch_progress`);
- o orçamento pode estourar por um tempo: tocar vence o orçamento (regra 6), e o `cloud_evict`
  que o fim do job põe na fila corrige depois;
- sem música (`session_id` nulo) é o `cloud_fetch` da **biblioteca** (#176, depois de restaurar
  num PC novo): traz capas e ondas de todas as músicas, para a Biblioteca aparecer completa, e
  deixa originais e stems para quando alguém abrir a música ou o orçamento permitir. O download
  de uma música também traz as capas e ondas que faltarem dela;
- se algum stem não tem mais cópia no Drive mas o original está (ou veio agora), a música é
  reprocessada a partir dele (`process`, ADR 0010). Sem nada para reprocessar, o job falha com
  `cloud_missing` e a tela de armazenamento acusa.
"""

import logging
import uuid
from dataclasses import dataclass
from typing import TYPE_CHECKING

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.db.models import CloudAccountModel, CloudFileModel, SessionModel
from app.db.types import utcnow
from app.domain.cloud import (
    AUDIO_FILE_KINDS,
    LIGHT_FILE_KINDS,
    CloudFileKind,
    LocalState,
    RemoteState,
)
from app.domain.enums import SessionState
from app.domain.errors import AppError
from app.pipeline.cloud.drive import Md5MismatchError
from app.pipeline.cloud.errors import CloudNotFoundError
from app.pipeline.queue import JobContext, RetryLaterError
from app.services.cloud import publish_cloud
from app.services.events import EventPublisher
from app.services.process_queue import queue_process
from app.services.update_guard import running_update

if TYPE_CHECKING:
    from app.pipeline.cloud.handlers import CloudJobs

logger = logging.getLogger(__name__)

MISSING_MESSAGE = (
    "Esta música não está mais no Google Drive nem no PC. Escolha outro vídeo ou exclua a música."
)


@dataclass(frozen=True)
class FetchItem:
    row_id: int
    kind: CloudFileKind
    rel_path: str
    remote_id: str
    md5: str
    size: int


def _item(row: CloudFileModel) -> FetchItem | None:
    """O arquivo a baixar, se a linha tem cópia conferida no Drive."""
    if (
        row.remote_state is RemoteState.VERIFIED
        and row.remote_id is not None
        and row.remote_md5 is not None
    ):
        return FetchItem(
            row.id, row.kind, row.rel_path, row.remote_id, row.remote_md5, row.size_bytes or 0
        )
    return None


class FetchSync:
    def __init__(self, jobs: "CloudJobs") -> None:
        self.jobs = jobs

    def run(self, ctx: JobContext, account: CloudAccountModel) -> None:
        session_id = ctx.session_id
        if session_id is None:
            self._run_library(ctx)
            return
        absent, fetchable = self._plan(session_id)
        total = sum(item.size for item in fetchable) or 1
        done = 0
        for item in fetchable:
            ctx.check_cancelled()
            base = done
            if self._fetch_file(ctx, item, base, total):
                done += item.size
        self._finish(session_id, absent)

    # --- biblioteca (capas e ondas, #176) --------------------------------------------

    def _run_library(self, ctx: JobContext) -> None:
        """Capas e ondas de todas as músicas que ainda não estão no PC. Um arquivo que o Drive
        recusa (MD5) fica com o erro na linha e não para os outros; se o job cair, o próximo
        recomeça do que falta (o plano sai das linhas `absent`)."""
        plan = self._library_plan()
        total = sum(item.size for _, item in plan) or 1
        done = 0
        touched: dict[uuid.UUID, int] = {}
        for session_id, item in plan:
            ctx.check_cancelled()
            try:
                fetched = self._fetch_file(ctx, item, done, total)
            except Md5MismatchError:
                fetched = False
            done += item.size
            touched[session_id] = touched.get(session_id, 0) + int(fetched)
        with self.jobs.sessionmaker() as db:
            publisher = EventPublisher(db, self.jobs.bus)
            for session_id, count in touched.items():
                if count:
                    publisher.session_updated(session_id)
            publish_cloud(db, self.jobs.bus, self.jobs.kit)
        logger.info("Nuvem: capas e ondas de %d música(s) conferidas", len(touched))

    def _library_plan(self) -> list[tuple[uuid.UUID, FetchItem]]:
        with self.jobs.sessionmaker() as db:
            rows = db.scalars(
                select(CloudFileModel)
                .where(
                    CloudFileModel.session_id.is_not(None),
                    CloudFileModel.kind.in_(LIGHT_FILE_KINDS),
                    CloudFileModel.local_state == LocalState.ABSENT,
                )
                .order_by(CloudFileModel.session_id, CloudFileModel.kind, CloudFileModel.name)
            )
            return [
                (row.session_id, item) for row in rows if (item := _item(row)) and row.session_id
            ]

    # --- plano -----------------------------------------------------------------------

    def _plan(self, session_id: uuid.UUID) -> tuple[list[CloudFileModel], list[FetchItem]]:
        """O que está fora do PC (original, stems, e capas e ondas que faltem) e, desses, o que
        tem cópia conferida."""
        with self.jobs.sessionmaker() as db:
            rows = list(
                db.scalars(
                    select(CloudFileModel).where(
                        CloudFileModel.session_id == session_id,
                        CloudFileModel.kind.in_(AUDIO_FILE_KINDS | LIGHT_FILE_KINDS),
                        CloudFileModel.local_state == LocalState.ABSENT,
                    )
                )
            )
            fetchable = [item for row in rows if (item := _item(row)) is not None]
            for row in rows:
                db.expunge(row)
        return rows, fetchable

    # --- um arquivo ------------------------------------------------------------------

    def _fetch_file(self, ctx: JobContext, item: FetchItem, base: int, total: int) -> bool:
        """Baixa um arquivo. Falso: ele sumiu do Drive (a linha vira `missing`)."""
        jobs = self.jobs
        dest = jobs.storage.resolve(item.rel_path)
        partial = dest.with_name(dest.name + ".partial")
        dest.parent.mkdir(parents=True, exist_ok=True)

        def progress(written: int) -> None:
            ctx.progress(100 * (base + written) / total)

        try:
            size = jobs.drive.download_file(
                item.remote_id, partial, expected_md5=item.md5, progress=progress
            )
        except CloudNotFoundError:
            self._save(
                item.row_id,
                remote_id=None,
                remote_md5=None,
                remote_state=RemoteState.MISSING,
                last_error_code="cloud_missing",
            )
            logger.warning("Nuvem: %s sumiu do Drive", item.rel_path)
            return False
        except Md5MismatchError:
            self._save(item.row_id, last_error_code="cloud_md5_mismatch")
            raise
        except BaseException:
            partial.unlink(missing_ok=True)
            raise
        try:
            ctx.check_cancelled()
            partial.replace(dest)
        except BaseException:
            partial.unlink(missing_ok=True)
            raise
        now = utcnow()
        self._save(
            item.row_id,
            local_state=LocalState.PRESENT,
            size_bytes=size,
            md5=item.md5,
            verified_at=now,
            last_error_code=None,
        )
        return True

    def _save(self, row_id: int, **values: object) -> None:
        with self.jobs.sessionmaker() as db:
            db.execute(update(CloudFileModel).where(CloudFileModel.id == row_id).values(**values))
            db.commit()

    # --- fim -------------------------------------------------------------------------

    def _finish(self, session_id: uuid.UUID, requested: list[CloudFileModel]) -> None:
        """Depois dos downloads: o que continua fora do PC e não tem cópia no Drive (stems) é
        refeito a partir do original; sem original, o job falha."""
        jobs = self.jobs
        with jobs.sessionmaker() as db:
            lost = list(
                db.scalars(
                    select(CloudFileModel).where(
                        CloudFileModel.session_id == session_id,
                        CloudFileModel.kind.in_(AUDIO_FILE_KINDS),
                        CloudFileModel.local_state == LocalState.ABSENT,
                    )
                )
            )
            if lost:
                source_here = any(
                    row.kind is CloudFileKind.SOURCE
                    for row in db.scalars(
                        select(CloudFileModel).where(
                            CloudFileModel.session_id == session_id,
                            CloudFileModel.kind == CloudFileKind.SOURCE,
                            CloudFileModel.local_state == LocalState.PRESENT,
                        )
                    )
                )
                if any(row.kind is CloudFileKind.STEM for row in lost):
                    if not source_here:
                        db.rollback()
                        raise AppError("cloud_missing", MISSING_MESSAGE)
                    self._reprocess(db, session_id)
                # Só o original sumiu do Drive: os stems tocam; a tela de armazenamento acusa.
        with jobs.sessionmaker() as db:
            EventPublisher(db, jobs.bus).session_updated(session_id)
            publish_cloud(db, jobs.bus, jobs.kit)
        logger.info("Nuvem: música %s baixada (%d arquivo(s) pedidos)", session_id, len(requested))

    def _reprocess(self, db: Session, session_id: uuid.UUID) -> None:
        """Stems sem cópia no Drive e o original no PC: reprocessa a partir do original."""
        if running_update(db, utcnow()) is not None:
            raise RetryLaterError("update_running", "O Stemma está atualizando.")
        session = db.get(SessionModel, session_id)
        if session is None or session.state is not SessionState.READY:
            return
        queued = queue_process(db, session_id, from_states=(SessionState.READY,))
        if queued is not None:
            logger.info("Nuvem: %s sem stems no Drive; reprocessando do original", session_id)
