"""`cloud_restore` (ADR 0030, seção 8; #176): trocar de PC com a biblioteca da nuvem.

Duas fases, no mesmo kind, escolhidas pelo banco (nunca pela memória):

1. **Baixar** (sem a marca `cloud_restore_claim`): confere que a biblioteca está vazia, baixa o
   backup que o manifesto indica para `restore/stemma.db`, confere o MD5 e a revisão do banco,
   grava `restore/pending.json` e termina. Quem sai do processo é o gancho do `JobRunner`
   (`cloud_after_job`), depois do job gravado como feito: o WinSW sobe o serviço e o `lifespan`
   troca o banco (`services/restore_swap.py`).
2. **Assumir** (com a marca, gravada pela troca no startup): reescreve o `manifest.json` com o
   `install_id` desta instalação (o PC antigo, ao ver outro `install_id`, pausa) e põe na fila o
   `cloud_fetch` da biblioteca (capas e ondas de todas as músicas).

Falhas da fase 1 viram `cloud_restore_error` em `app_settings` (a tela explica) e o job termina
sem `pending.json`, então o processo não sai.
"""

import logging
from datetime import UTC, datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import delete, func, select, text

from app.db.models import AppSettingModel, CloudAccountModel, SessionModel
from app.db.types import utcnow
from app.domain.cloud import (
    KIND_MANIFEST,
    MANIFEST_NAME,
    PROP_APP,
    PROP_KIND,
    RESTORE_DB_NAME,
    SETTING_RESTORE_CLAIM,
    SETTING_RESTORE_ERROR,
)
from app.domain.enums import JobKind
from app.pipeline.cloud.drive import Md5MismatchError, manifest_bytes
from app.pipeline.cloud.errors import CloudNotFoundError
from app.pipeline.cloud.manifest import build_manifest
from app.pipeline.queue import JobContext
from app.services.app_settings import get_setting, set_setting
from app.services.cloud import enqueue_cloud_job, publish_cloud
from app.services.restore_swap import (
    CORRUPT_MESSAGE,
    NEEDS_UPDATE_MESSAGE,
    NOT_EMPTY_MESSAGE,
    PendingBackup,
    PendingRestore,
    RestoreError,
    clear_restore_dir,
    is_newer_revision,
    restore_dir,
    sqlite_revision,
    write_pending,
)

if TYPE_CHECKING:
    from app.pipeline.cloud.handlers import CloudJobs

logger = logging.getLogger(__name__)

NO_BACKUP_MESSAGE = "Não há um backup do Stemma neste Google Drive."


class RestoreSync:
    def __init__(self, jobs: "CloudJobs") -> None:
        self.jobs = jobs

    def run(self, ctx: JobContext, account: CloudAccountModel) -> None:
        with self.jobs.sessionmaker() as db:
            claim = get_setting(db, SETTING_RESTORE_CLAIM)
        if isinstance(claim, dict):
            self._claim(account, claim)
            return
        try:
            self._download(ctx, account)
        except RestoreError as exc:
            logger.warning("Restauro recusado (%s): %s", exc.code, exc.message)
            self._record_error(exc.code, exc.message)

    # --- fase 1: baixar o backup -----------------------------------------------------

    def _download(self, ctx: JobContext, account: CloudAccountModel) -> None:
        jobs = self.jobs
        with jobs.sessionmaker() as db:
            if (db.scalar(select(func.count()).select_from(SessionModel)) or 0) > 0:
                raise RestoreError("restore_library_not_empty", NOT_EMPTY_MESSAGE)
        root_id = jobs.find_root(account, create=False)
        if root_id is None:
            raise RestoreError("restore_no_backup", NO_BACKUP_MESSAGE)
        _, manifest = jobs.read_manifest(root_id)
        backup = _manifest_backup(manifest)
        if manifest is None or backup is None:
            raise RestoreError("restore_no_backup", NO_BACKUP_MESSAGE)
        revision = manifest.get("alembic_revision")
        if isinstance(revision, str) and is_newer_revision(revision):
            raise RestoreError("restore_needs_update", NEEDS_UPDATE_MESSAGE)

        root = jobs.storage.root
        clear_restore_dir(root)
        folder = restore_dir(root)
        folder.mkdir(parents=True, exist_ok=True)
        partial = folder / f"{RESTORE_DB_NAME}.partial"
        staged = folder / RESTORE_DB_NAME
        total = max(backup.size, 1)
        try:
            size = jobs.drive.download_file(
                backup.file_id,
                partial,
                expected_md5=backup.md5,
                progress=lambda written: ctx.progress(min(100.0, 100 * written / total)),
            )
        except CloudNotFoundError:
            raise RestoreError("restore_no_backup", NO_BACKUP_MESSAGE) from None
        except Md5MismatchError:
            raise RestoreError("restore_corrupt", CORRUPT_MESSAGE) from None
        partial.replace(staged)
        revision_found = sqlite_revision(staged)
        if revision_found is None:
            staged.unlink(missing_ok=True)
            raise RestoreError("restore_corrupt", CORRUPT_MESSAGE)
        if is_newer_revision(revision_found):
            staged.unlink(missing_ok=True)
            raise RestoreError("restore_needs_update", NEEDS_UPDATE_MESSAGE)
        ctx.check_cancelled()
        write_pending(
            root,
            PendingRestore(
                backup=PendingBackup(
                    file_id=backup.file_id, name=backup.name, md5=backup.md5, size=size
                ),
                alembic_revision=revision_found,
                backup_at=manifest.get("generated_at"),
                sessions=_count(manifest.get("sessions")),
                created_at=datetime.now(UTC).isoformat(),
            ),
        )
        ctx.progress(100.0)
        logger.info(
            "Restauro: backup %s baixado (%d bytes); o serviço vai reiniciar", backup.name, size
        )

    def _record_error(self, code: str, message: str) -> None:
        clear_restore_dir(self.jobs.storage.root)
        with self.jobs.sessionmaker() as db:
            set_setting(
                db,
                SETTING_RESTORE_ERROR,
                {"code": code, "message": message, "at": utcnow().isoformat()},
            )
            db.commit()
            publish_cloud(db, self.jobs.bus, self.jobs.kit)

    # --- fase 2: assumir o Drive -----------------------------------------------------

    def _claim(self, account: CloudAccountModel, claim: dict[str, Any]) -> None:
        """Reescreve o manifesto com o `install_id` daqui e põe as capas e ondas na fila."""
        jobs = self.jobs
        backup = _claim_backup(claim)
        root_id = jobs.find_root(account, create=True)
        assert root_id is not None
        manifest_id, _ = jobs.read_manifest(root_id)
        with jobs.sessionmaker() as db:
            revision = db.execute(text("SELECT version_num FROM alembic_version")).scalar()
            sessions = db.scalar(select(func.count()).select_from(SessionModel)) or 0
        if backup is not None:
            jobs.drive.upload_bytes(
                manifest_bytes(
                    build_manifest(
                        install_id=str(account.install_id),
                        revision=revision,
                        now=utcnow(),
                        file_id=backup.file_id,
                        name=backup.name,
                        md5=backup.md5,
                        size=backup.size,
                        sessions=sessions,
                    )
                ),
                name=MANIFEST_NAME,
                mime="application/json",
                parent=root_id,
                props={PROP_APP: "1", PROP_KIND: KIND_MANIFEST},
                file_id=manifest_id,
            )
        # A troca está completa: o Drive é desta instalação e as capas e ondas entram na fila,
        # na mesma transação que tira a marca (se cair aqui, o job refaz as duas coisas).
        with jobs.sessionmaker() as db:
            db.execute(delete(AppSettingModel).where(AppSettingModel.key == SETTING_RESTORE_CLAIM))
            enqueue_cloud_job(db, JobKind.CLOUD_FETCH)
            db.commit()
            publish_cloud(db, jobs.bus, jobs.kit)
        logger.info("Restauro: o Drive agora é desta instalação; baixando capas e ondas")


def _count(value: object) -> int:
    return value if isinstance(value, int) and not isinstance(value, bool) and value >= 0 else 0


def _manifest_backup(manifest: dict[str, Any] | None) -> PendingBackup | None:
    """O backup que o manifesto indica (id, nome, MD5 e tamanho), se estiver completo."""
    if manifest is None:
        return None
    return _claim_backup({"backup": manifest.get("backup")})


def _claim_backup(data: dict[str, Any]) -> PendingBackup | None:
    raw = data.get("backup")
    if not isinstance(raw, dict):
        return None
    file_id, name, md5, size = raw.get("file_id"), raw.get("name"), raw.get("md5"), raw.get("size")
    if (
        isinstance(file_id, str)
        and isinstance(name, str)
        and isinstance(md5, str)
        and isinstance(size, int)
        and not isinstance(size, bool)
    ):
        return PendingBackup(file_id=file_id, name=name, md5=md5, size=size)
    return None
