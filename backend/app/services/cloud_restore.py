"""Restaurar a biblioteca do Google Drive num PC novo, visto pela API (ADR 0030, seção 8; #176).

O estado sai só do banco: a oferta é a que a reconciliação guardou (`cloud_restore_offer`), o
download é o job `cloud_restore` e o fim da troca é a marca `cloud_restore_claim` e o
`cloud_fetch` da biblioteca. Nada aqui chama o Drive; o job confere tudo de novo."""

import logging
from datetime import datetime
from pathlib import Path
from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.db.models import AppSettingModel, CloudFileModel, JobModel, SessionModel
from app.domain.cloud import (
    CLOUD_PRIORITIES,
    LIGHT_FILE_KINDS,
    RESTORE_PENDING_NAME,
    SETTING_RESTORE_CLAIM,
    SETTING_RESTORE_ERROR,
    SETTING_RESTORE_OFFER,
    CloudState,
    LocalState,
    RestoreState,
)
from app.domain.enums import ACTIVE_JOB_STATES, JobKind
from app.domain.errors import ConflictError
from app.pipeline.cloud.kit import CloudKit
from app.pipeline.queue import JobRunner
from app.schemas.cloud import CloudRestoreOut
from app.services.app_settings import get_setting
from app.services.cloud import enqueue_cloud_job, get_account, publish_cloud
from app.services.events import EventBus
from app.services.restore_swap import (
    NEEDS_UPDATE_MESSAGE,
    NOT_EMPTY_MESSAGE,
    clear_restore_dir,
    restore_dir,
)

logger = logging.getLogger(__name__)

NO_OFFER_MESSAGE = "Não há um backup do Stemma neste Google Drive para restaurar."


def _active_job(db: Session, kind: JobKind, *, with_session: bool) -> JobModel | None:
    statement = select(JobModel).where(JobModel.kind == kind, JobModel.state.in_(ACTIVE_JOB_STATES))
    if not with_session:
        statement = statement.where(JobModel.session_id.is_(None))
    return db.scalar(statement.limit(1))


def library_is_empty(db: Session) -> bool:
    return (db.scalar(select(func.count()).select_from(SessionModel)) or 0) == 0


def _parse_when(value: object) -> datetime | None:
    if not isinstance(value, str):
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


def restore_pending(storage_root: Path) -> bool:
    """O backup já foi baixado e o pedido de troca espera o serviço reiniciar."""
    return (restore_dir(storage_root) / RESTORE_PENDING_NAME).is_file()


def restore_status(db: Session, storage_root: Path) -> CloudRestoreOut:
    account = get_account(db)
    offer = get_setting(db, SETTING_RESTORE_OFFER)
    offer = offer if isinstance(offer, dict) else {}
    error = get_setting(db, SETTING_RESTORE_ERROR)
    error = error if isinstance(error, dict) else {}
    claim = get_setting(db, SETTING_RESTORE_CLAIM) is not None
    backup_at = _parse_when(offer.get("backup_at"))
    sessions = offer.get("sessions") if isinstance(offer.get("sessions"), int) else None
    progress = 0.0
    done = total = 0

    download = _active_job(db, JobKind.CLOUD_RESTORE, with_session=False)
    library_fetch = _active_job(db, JobKind.CLOUD_FETCH, with_session=False)
    state = RestoreState.NONE
    if claim or library_fetch is not None:
        state = RestoreState.FINISHING
        light = (CloudFileModel.session_id.is_not(None), CloudFileModel.kind.in_(LIGHT_FILE_KINDS))
        total = db.scalar(select(func.count()).select_from(CloudFileModel).where(*light)) or 0
        done = (
            db.scalar(
                select(func.count())
                .select_from(CloudFileModel)
                .where(*light, CloudFileModel.local_state == LocalState.PRESENT)
            )
            or 0
        )
        if claim:
            # Vinda do backup: a oferta já foi consumida; o total de músicas é o do banco novo.
            sessions = db.scalar(select(func.count()).select_from(SessionModel))
    elif download is not None or restore_pending(storage_root):
        # Do fim do download até o processo sair (e o WinSW subir de novo), o pedido de troca já
        # existe: ainda é restaurando, nunca de volta à oferta.
        state = RestoreState.DOWNLOADING
        progress = 100.0 if download is None else float(download.progress)
    elif error:
        state = RestoreState.FAILED
    elif account.state is CloudState.CONNECTED and offer and library_is_empty(db):
        state = RestoreState.NEEDS_UPDATE if offer.get("needs_update") else RestoreState.OFFER
    return CloudRestoreOut(
        state=state,
        backup_at=backup_at,
        sessions=sessions,
        progress=progress,
        files_done=done,
        files_total=total,
        error_code=_text(error.get("code")) if state is RestoreState.FAILED else None,
        error_message=_text(error.get("message")) if state is RestoreState.FAILED else None,
    )


def _text(value: Any) -> str | None:
    return value if isinstance(value, str) else None


class CloudRestoreService:
    def __init__(
        self,
        db: Session,
        bus: EventBus,
        runner: JobRunner,
        kit: CloudKit,
        storage_root: Path,
    ) -> None:
        self.db = db
        self.bus = bus
        self.runner = runner
        self.kit = kit
        self.storage_root = storage_root

    def status(self) -> CloudRestoreOut:
        return restore_status(self.db, self.storage_root)

    def start(self) -> CloudRestoreOut:
        """Põe o `cloud_restore` na fila. Recusa (409) sem conta, com músicas na biblioteca (o
        job e o startup conferem de novo), sem backup à vista ou de uma versão mais nova."""
        account = get_account(self.db)
        if account.state is not CloudState.CONNECTED:
            raise ConflictError("cloud_not_connected", "Conecte uma conta antes de restaurar.")
        if not library_is_empty(self.db):
            raise ConflictError("restore_library_not_empty", NOT_EMPTY_MESSAGE)
        if _active_job(
            self.db, JobKind.CLOUD_RESTORE, with_session=False
        ) is not None or restore_pending(self.storage_root):
            return self.status()
        offer = get_setting(self.db, SETTING_RESTORE_OFFER)
        if not isinstance(offer, dict):
            # A conferência do Drive pode ainda não ter rodado: pede e explica.
            enqueue_cloud_job(self.db, JobKind.CLOUD_RECONCILE)
            self.db.commit()
            self.runner.wake()
            raise ConflictError("restore_no_backup", NO_OFFER_MESSAGE)
        if offer.get("needs_update"):
            raise ConflictError("restore_needs_update", NEEDS_UPDATE_MESSAGE)
        self.db.execute(delete(AppSettingModel).where(AppSettingModel.key == SETTING_RESTORE_ERROR))
        clear_restore_dir(self.storage_root)
        enqueue_cloud_job(
            self.db, JobKind.CLOUD_RESTORE, priority=CLOUD_PRIORITIES[JobKind.CLOUD_RESTORE]
        )
        self.db.commit()
        self.runner.wake()
        logger.info("Restauro: pedido de restaurar a biblioteca da nuvem")
        return self._publish()

    def dismiss_error(self) -> CloudRestoreOut:
        """Some com o aviso da última tentativa que não deu certo."""
        self.db.execute(delete(AppSettingModel).where(AppSettingModel.key == SETTING_RESTORE_ERROR))
        self.db.commit()
        return self._publish()

    def _publish(self) -> CloudRestoreOut:
        publish_cloud(self.db, self.bus, self.kit)
        return self.status()
