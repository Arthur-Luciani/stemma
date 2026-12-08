"""`cloud_evict` (ADR 0030, #175): quando o uso do PC passa do orçamento, libera o original e os
stems das músicas menos usadas até caber. É o único trabalho do app que **apaga arquivo local com
base na nuvem**, então cada passo existe para não perder nada:

1. Sem conta conectada, com atualização do app rodando, com o orçamento suspenso ou com o uso
   dentro do orçamento, nada acontece (e a conta e o Drive nem são consultados abaixo do
   orçamento: o job entra na fila a cada envio conferido).
2. Candidatas: prontas, não fixadas, fora de repertório `keep_local`, sem job ativo e sem uso
   nos últimos `CLOUD_EVICT_GRACE_S` (o "tocando"), da menos usada para a mais usada.
3. Por música, **no momento**: todo arquivo (original, stems, peaks e capas) `verified` com
   MD5 e tamanho do PC iguais aos do Drive, perguntados ao Drive agora (`files.get`), que não
   pode estar na lixeira. Divergiu, sumiu ou o tamanho mudou → a música vira `stale`/`none`,
   reenvia e **não é liberada**.
4. A liberação é atômica: o `UPDATE` que reclama a música repete as regras de segurança no
   banco (é ele que pega o lock de escrita), os arquivos vão para `.trash/evict/<uuid>` **antes**
   do commit e só são apagados depois. Qualquer falha devolve os arquivos ao lugar.
Peaks, capas e metadados nunca saem.
"""

import logging
import shutil
import uuid
from datetime import datetime, timedelta
from pathlib import Path
from typing import TYPE_CHECKING, Any

from sqlalchemy import and_, exists, func, select, update
from sqlalchemy.orm import Session

from app.db.models import (
    CloudAccountModel,
    CloudFileModel,
    JobModel,
    SessionModel,
    SetlistItemModel,
    SetlistModel,
)
from app.db.types import utcnow
from app.domain.cloud import (
    AUDIO_FILE_KINDS,
    CLOUD_ACCOUNT_ID,
    EVICT_TRASH_DIR,
    CloudState,
    LocalState,
    RemoteState,
)
from app.domain.enums import ACTIVE_JOB_STATES, SessionState
from app.domain.errors import AppError
from app.pipeline.cloud.drive import DriveFile
from app.pipeline.cloud.errors import CloudNotFoundError
from app.pipeline.cloud.music import refresh_local, session_files
from app.pipeline.queue import JobContext
from app.services.app_settings import budget_suspended, local_budget
from app.services.cloud import enqueue_session_upload, publish_cloud
from app.services.events import EventPublisher
from app.services.local_usage import local_usage
from app.services.update_guard import running_update

if TYPE_CHECKING:
    from app.pipeline.cloud.handlers import CloudJobs

logger = logging.getLogger(__name__)


def last_used_expr() -> Any:
    """Quando a música foi usada pela última vez; nunca aberta vale o processamento (ou a
    criação), para uma música recém-processada não ser a primeira a sair."""
    return func.coalesce(
        SessionModel.last_used_at, SessionModel.processed_at, SessionModel.created_at
    )


def evictable_conditions(cutoff: datetime) -> list[Any]:
    """As regras de segurança 3 e 8 da ADR 0030 em SQL: valem na escolha das candidatas **e** no
    `UPDATE` que reclama a música na hora de liberar."""
    kept_by_setlist = (
        exists()
        .where(
            SetlistItemModel.session_id == SessionModel.id,
            SetlistItemModel.setlist_id == SetlistModel.id,
            SetlistModel.keep_local.is_(True),
        )
        .correlate(SessionModel)
    )
    busy = (
        exists()
        .where(JobModel.session_id == SessionModel.id, JobModel.state.in_(ACTIVE_JOB_STATES))
        .correlate(SessionModel)
    )
    return [
        SessionModel.state == SessionState.READY,
        SessionModel.pinned.is_(False),
        ~kept_by_setlist,
        ~busy,
        last_used_expr() < cutoff,
    ]


class EvictSync:
    def __init__(self, jobs: "CloudJobs") -> None:
        self.jobs = jobs

    # --- job -------------------------------------------------------------------------

    def run(self, ctx: JobContext, account: CloudAccountModel) -> None:
        jobs = self.jobs
        if account.state is not CloudState.CONNECTED:
            return
        with jobs.sessionmaker() as db:
            if running_update(db, utcnow()) is not None:
                logger.info("Nuvem: atualização em andamento; nada é liberado do PC")
                return
            if budget_suspended(db):
                return
            budget = local_budget(db)
        over = local_usage(jobs.storage).total - budget
        if over <= 0:
            return  # dentro do orçamento: nem fala com o Drive
        cutoff = utcnow() - timedelta(seconds=jobs.evict_grace_s)
        freed = 0
        evicted: list[uuid.UUID] = []
        for session_id in self._candidates(cutoff):
            if freed >= over:
                break
            ctx.check_cancelled()
            size = self._evict_session(session_id, cutoff)
            if size:
                freed += size
                evicted.append(session_id)
        if evicted:
            logger.info(
                "Nuvem: %d música(s) liberada(s) do PC (%d bytes; orçamento %d)",
                len(evicted),
                freed,
                budget,
            )
            with jobs.sessionmaker() as db:
                events = EventPublisher(db, jobs.bus)
                for session_id in evicted:
                    events.session_updated(session_id)
                publish_cloud(db, jobs.bus, jobs.kit)

    def _candidates(self, cutoff: datetime) -> list[uuid.UUID]:
        with self.jobs.sessionmaker() as db:
            return list(
                db.scalars(
                    select(SessionModel.id)
                    .where(*evictable_conditions(cutoff))
                    .order_by(last_used_expr(), SessionModel.created_at, SessionModel.id)
                )
            )

    # --- uma música ------------------------------------------------------------------

    def _evict_session(self, session_id: uuid.UUID, cutoff: datetime) -> int:
        """Libera uma música. Devolve os bytes liberados (0 = não liberou)."""
        plan = self._verify(session_id)
        if plan is None:
            return 0
        return self._release(session_id, plan, cutoff)

    def _verify(self, session_id: uuid.UUID) -> list[tuple[int, str]] | None:
        """Confere a música com o PC e com o Drive, agora. Devolve (id da linha, caminho) do que
        pode sair, ou `None` se algo não está conferido (e então manda reenviar)."""
        jobs = self.jobs
        storage = jobs.storage
        with jobs.sessionmaker() as db:
            session = db.get(SessionModel, session_id)
            if session is None:
                return None
            rows = list(
                db.scalars(select(CloudFileModel).where(CloudFileModel.session_id == session_id))
            )
            by_key = {(row.kind, row.name): row for row in rows}
            audio_on_disk = [
                f for f in session_files(storage, session) if f.kind in AUDIO_FILE_KINDS
            ]
            # Todo arquivo de áudio que está no disco precisa de linha: sem linha, nunca foi
            # enviado, e apagá-lo perderia a música.
            if not audio_on_disk or any(f.key not in by_key for f in audio_on_disk):
                logger.info("Nuvem: %s tem áudio ainda sem cópia; não é liberada", session_id)
                return None
            changed = False
            for row in rows:
                if row.local_state is LocalState.PRESENT:
                    path = self._local_path(row)
                    if path is None:
                        return None  # a linha diz "no PC" e o arquivo não está lá
                    changed |= refresh_local(row, path)
                if row.remote_state is not RemoteState.VERIFIED or row.remote_id is None:
                    db.commit()
                    self._reupload(session_id)
                    return None
            if changed:
                db.commit()
            targets = [
                (row.id, row.rel_path, row.remote_id, row.md5, row.size_bytes)
                for row in rows
                if row.kind in AUDIO_FILE_KINDS and row.local_state is LocalState.PRESENT
            ]
        if not targets:
            return None
        # Perguntas ao Drive fora da transação do banco.
        for row_id, _rel, remote_id, md5, size in targets:
            if not self._remote_matches(row_id, session_id, remote_id, md5, size):
                return None
        return [(row_id, rel) for row_id, rel, *_ in targets]

    def _local_path(self, row: CloudFileModel) -> Path | None:
        try:
            path = self.jobs.storage.resolve(row.rel_path)
        except AppError:
            return None
        return path if path.is_file() else None

    def _remote_matches(
        self,
        row_id: int,
        session_id: uuid.UUID,
        remote_id: str | None,
        md5: str | None,
        size: int | None,
    ) -> bool:
        """A cópia do Drive existe, não está na lixeira e tem o mesmo MD5 e tamanho do PC. Se
        não, a linha deixa de ser `verified` e o envio é posto na fila."""
        assert remote_id is not None
        try:
            remote: DriveFile | None = self.jobs.drive.get(remote_id)
        except CloudNotFoundError:
            remote = None
        if remote is not None and not remote.trashed and remote.md5 == md5 and remote.size == size:
            return True
        values: dict[str, object]
        if remote is None or remote.trashed:
            values = {
                "remote_id": None,
                "remote_md5": None,
                "remote_state": RemoteState.NONE,
                "last_error_code": None,
            }
        else:
            values = {
                "remote_md5": remote.md5,
                "remote_state": RemoteState.STALE,
                "last_error_code": None,
            }
        logger.warning("Nuvem: a cópia do Drive de %s não confere; não é liberada", row_id)
        self._save(row_id, values)
        self._reupload(session_id)
        return False

    def _save(self, row_id: int, values: dict[str, object]) -> None:
        with self.jobs.sessionmaker() as db:
            db.execute(update(CloudFileModel).where(CloudFileModel.id == row_id).values(**values))
            db.commit()

    def _reupload(self, session_id: uuid.UUID) -> None:
        with self.jobs.sessionmaker() as db:
            if enqueue_session_upload(db, session_id):
                db.commit()

    # --- a liberação -----------------------------------------------------------------

    def _release(self, session_id: uuid.UUID, plan: list[tuple[int, str]], cutoff: datetime) -> int:
        """Reclama a música no banco (as regras de novo, atômicas), move os arquivos para a
        lixeira do evict, commita e só então apaga. Devolve os bytes liberados."""
        storage = self.jobs.storage
        trash = storage.resolve(f"{EVICT_TRASH_DIR}/{uuid.uuid4()}")
        moved: list[tuple[Path, Path]] = []
        freed = 0
        with self.jobs.sessionmaker() as db:
            try:
                if not self._claim(db, session_id, cutoff):
                    db.rollback()
                    logger.info("Nuvem: %s deixou de ser candidata; não é liberada", session_id)
                    return 0
                for _row_id, rel in plan:
                    source = storage.resolve(rel)
                    target = trash / rel
                    target.parent.mkdir(parents=True, exist_ok=True)
                    size = source.stat().st_size
                    source.replace(target)
                    moved.append((source, target))
                    freed += size
                released = db.execute(
                    update(CloudFileModel)
                    .where(
                        CloudFileModel.id.in_([row_id for row_id, _ in plan]),
                        CloudFileModel.local_state == LocalState.PRESENT,
                        CloudFileModel.remote_state == RemoteState.VERIFIED,
                    )
                    .values(local_state=LocalState.ABSENT)
                ).rowcount  # type: ignore[attr-defined]
                if released != len(plan):
                    raise _NotReleasableError
                db.commit()
            except (OSError, _NotReleasableError):
                db.rollback()
                _restore(moved)
                logger.warning("Nuvem: não deu para liberar %s; os arquivos ficaram", session_id)
                shutil.rmtree(trash, ignore_errors=True)
                return 0
            except BaseException:
                db.rollback()
                _restore(moved)
                shutil.rmtree(trash, ignore_errors=True)
                raise
        shutil.rmtree(trash, ignore_errors=True)
        if trash.exists():
            logger.warning("Sobrou lixo da liberação em %s", trash)
        return freed

    def _claim(self, db: Session, session_id: uuid.UUID, cutoff: datetime) -> bool:
        """O `UPDATE` que reclama a música: repete as regras de segurança no banco (e pega o lock
        de escrita do SQLite, então nada muda entre a conferência e o commit) e confere que a
        conta ainda está conectada e que não há atualização rodando."""
        account_ok = db.scalar(
            select(CloudAccountModel.id).where(
                CloudAccountModel.id == CLOUD_ACCOUNT_ID,
                CloudAccountModel.state == CloudState.CONNECTED,
            )
        )
        claimed = db.scalar(
            update(SessionModel)
            .where(SessionModel.id == session_id, and_(*evictable_conditions(cutoff)))
            # `updated_at` não muda: liberar do PC não é mudança de biblioteca.
            .values(updated_at=SessionModel.updated_at)
            .returning(SessionModel.id)
        )
        if claimed is None or account_ok is None:
            return False
        return running_update(db, utcnow()) is None


class _NotReleasableError(Exception):
    """Alguma linha deixou de estar conferida entre a conferência e a liberação."""


def _restore(moved: list[tuple[Path, Path]]) -> None:
    for source, target in reversed(moved):
        try:
            source.parent.mkdir(parents=True, exist_ok=True)
            target.replace(source)
        except OSError:
            logger.exception("Não deu para devolver %s ao lugar; confira %s", source, target)


__all__ = ["EvictSync", "evictable_conditions"]
