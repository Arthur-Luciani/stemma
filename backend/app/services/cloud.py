"""Armazenamento na nuvem (ADR 0030) visto pela API: estado da conta, conectar, desconectar e
backup agora; e o agendador do backup automático.

A conta é a linha única de `cloud_accounts`; o trabalho de rede longo (esperar a autorização,
enviar o backup) roda nos jobs da lane `cloud` (`pipeline/cloud/handlers.py`).
"""

import hashlib
import json
import logging
import threading
import uuid
from datetime import datetime, timedelta

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session, sessionmaker

from app.db.models import (
    CloudAccountModel,
    JobModel,
    MixPresetModel,
    MixStateModel,
    SectionModel,
    SessionModel,
    SetlistItemModel,
    SetlistModel,
)
from app.db.types import utcnow
from app.domain.cloud import CLOUD_ACCOUNT_ID, CLOUD_PRIORITIES, CloudProvider, CloudState
from app.domain.enums import ACTIVE_JOB_STATES, CLOUD_JOB_KINDS, JobKind, JobState
from app.domain.errors import AppError, ConflictError
from app.pipeline.cloud.kit import CloudKit
from app.pipeline.queue import JobRunner
from app.schemas.cloud import CloudStatusOut
from app.services.events import EventBus, EventPublisher

logger = logging.getLogger(__name__)

REVOKE_FAILED_MESSAGE = (
    "Desconectado neste PC, mas não deu para avisar o Google (sem internet). Se quiser, remova "
    "o acesso do Stemma em myaccount.google.com/permissions."
)


# --- conta e status ------------------------------------------------------------------


def get_account(db: Session) -> CloudAccountModel:
    """A linha única (criada pela migration; recriada se faltar)."""
    account = db.get(CloudAccountModel, CLOUD_ACCOUNT_ID, populate_existing=True)
    if account is None:
        account = CloudAccountModel(
            id=CLOUD_ACCOUNT_ID,
            provider=CloudProvider.GOOGLE_DRIVE,
            state=CloudState.DISCONNECTED,
            install_id=uuid.uuid4(),
        )
        db.add(account)
        db.flush()
    return account


def cloud_job_active(db: Session, kind: JobKind) -> bool:
    return (
        db.scalar(
            select(JobModel.id)
            .where(JobModel.kind == kind, JobModel.state.in_(ACTIVE_JOB_STATES))
            .limit(1)
        )
        is not None
    )


def cloud_status(db: Session, kit: CloudKit) -> CloudStatusOut:
    account = get_account(db)
    connecting = account.state is CloudState.CONNECTING
    return CloudStatusOut(
        available=kit.available,
        provider=account.provider,
        state=account.state,
        account_email=account.account_email,
        account_name=account.account_name,
        user_code=account.user_code if connecting else None,
        verification_url=account.verification_url if connecting else None,
        code_expires_at=account.code_expires_at if connecting else None,
        connected_at=account.connected_at,
        last_backup_at=account.last_backup_at,
        last_backup_size=account.last_backup_size,
        backup_active=cloud_job_active(db, JobKind.CLOUD_BACKUP),
        backups_keep=kit.backups_keep,
        last_error_code=account.last_error_code,
        last_error_message=account.last_error_message,
    )


def publish_cloud(db: Session, bus: EventBus, kit: CloudKit) -> None:
    """`cloud.updated` com o estado atual. Melhor esforço, depois do commit."""
    try:
        EventPublisher(db, bus).cloud_updated(cloud_status(db, kit))
    except Exception:
        logger.exception("Falha ao publicar cloud.updated")


def enqueue_cloud_job(db: Session, kind: JobKind) -> bool:
    """Um job ativo por kind: pôr na fila o que já está na fila não duplica. Sem commit."""
    if cloud_job_active(db, kind):
        return False
    db.add(JobModel(kind=kind, session_id=None, priority=CLOUD_PRIORITIES[kind]))
    db.flush()
    return True


def cancel_cloud_jobs(db: Session, *kinds: JobKind) -> list[uuid.UUID]:
    """Cancela os jobs de nuvem ativos (todos, sem `kinds`). Sem commit."""
    now = utcnow()
    return list(
        db.scalars(
            update(JobModel)
            .where(
                JobModel.kind.in_(kinds or CLOUD_JOB_KINDS),
                JobModel.state.in_(ACTIVE_JOB_STATES),
            )
            .values(state=JobState.CANCELLED, finished_at=now, dismissed_at=now)
            .returning(JobModel.id)
        ).all()
    )


def library_fingerprint(db: Session) -> str:
    """Muda quando muda algo que o backup guarda (músicas, mix, trechos, presets, repertórios),
    inclusive exclusões. Barato: agregados e as tabelas pequenas por inteiro."""
    parts: list[list[object]] = []
    for model in (SessionModel, MixStateModel, SectionModel, SetlistModel):
        parts.append(
            list(
                db.execute(
                    select(func.count(), func.max(model.updated_at)).select_from(model)
                ).one()
            )
        )
    items = select(
        SetlistItemModel.setlist_id, SetlistItemModel.session_id, SetlistItemModel.position
    ).order_by(SetlistItemModel.setlist_id, SetlistItemModel.session_id)
    presets = select(
        MixPresetModel.id,
        MixPresetModel.name,
        MixPresetModel.position,
        MixPresetModel.mixing_slot,
        MixPresetModel.stems,
    ).order_by(MixPresetModel.id)
    for statement in (items, presets):
        parts.append([list(row) for row in db.execute(statement).all()])
    raw = json.dumps(parts, default=str, sort_keys=True)
    return hashlib.sha256(raw.encode()).hexdigest()


def backup_due(
    *,
    fingerprint: str,
    last_fingerprint: str | None,
    changed_at: datetime,
    last_backup_at: datetime | None,
    now: datetime,
    quiet_s: float,
    min_interval_s: float,
    max_age_s: float,
) -> bool:
    """Backup automático (ADR 0030): `quiet_s` depois da última mudança, no máximo um a cada
    `min_interval_s`, e um a cada `max_age_s` em todo caso."""
    if last_backup_at is None:
        return True
    age = (now - last_backup_at).total_seconds()
    if age >= max_age_s:
        return True
    if fingerprint == last_fingerprint:
        return False
    return (now - changed_at).total_seconds() >= quiet_s and age >= min_interval_s


# --- service da API ------------------------------------------------------------------


class CloudService:
    def __init__(
        self, db: Session, events: EventPublisher, runner: JobRunner, kit: CloudKit
    ) -> None:
        self.db = db
        self.events = events
        self.runner = runner
        self.kit = kit

    def status(self) -> CloudStatusOut:
        return cloud_status(self.db, self.kit)

    def connect(self) -> CloudStatusOut:
        """Pede o código do fluxo de dispositivo e põe na fila o job que espera a autorização.
        Também é o "Conectar de novo"."""
        if not self.kit.available:
            raise _unavailable()
        account = get_account(self.db)
        if account.state is CloudState.CONNECTED:
            raise ConflictError("cloud_already_connected", "A conta já está conectada.")
        if (
            account.state is CloudState.CONNECTING
            and account.code_expires_at is not None
            and account.code_expires_at > utcnow() + timedelta(seconds=30)
            and cloud_job_active(self.db, JobKind.CLOUD_CONNECT)
        ):
            return self.status()
        cancelled = cancel_cloud_jobs(self.db)
        self.db.commit()
        for job_id in cancelled:
            self.runner.cancel(job_id)
        code = self.kit.oauth.request_device_code()
        account = get_account(self.db)
        account.state = CloudState.CONNECTING
        account.device_code = code.device_code
        account.user_code = code.user_code
        account.verification_url = code.verification_url
        account.code_expires_at = code.expires_at
        account.code_interval_s = max(round(code.interval_s), 1)
        account.last_error_code = None
        account.last_error_message = None
        enqueue_cloud_job(self.db, JobKind.CLOUD_CONNECT)
        self.db.commit()
        self.runner.wake()
        logger.info("Nuvem: esperando a autorização no Google")
        return self._publish()

    def disconnect(self) -> CloudStatusOut:
        """Cancela os jobs de nuvem, revoga o token no Google e apaga o blob. Sem internet,
        apaga localmente do mesmo jeito e avisa (ADR 0030, seção 3)."""
        cancelled = cancel_cloud_jobs(self.db)
        self.db.commit()
        for job_id in cancelled:
            self.runner.cancel(job_id)
        revoked = self.kit.auth.revoke_and_clear() if self.kit.auth is not None else True
        account = get_account(self.db)
        account.state = CloudState.DISCONNECTED
        account.account_email = None
        account.account_name = None
        account.root_folder_id = None
        account.device_code = None
        account.user_code = None
        account.verification_url = None
        account.code_expires_at = None
        account.code_interval_s = None
        account.connected_at = None
        account.last_backup_at = None
        account.last_backup_fingerprint = None
        account.last_backup_name = None
        account.last_backup_size = None
        account.last_reconcile_at = None
        account.last_error_code = None if revoked else "cloud_revoke_failed"
        account.last_error_message = None if revoked else REVOKE_FAILED_MESSAGE
        self.db.commit()
        logger.info("Nuvem: desconectada (revogação %s)", "ok" if revoked else "falhou")
        return self._publish()

    def backup_now(self) -> CloudStatusOut:
        account = get_account(self.db)
        if account.state is not CloudState.CONNECTED:
            raise ConflictError("cloud_not_connected", "Conecte uma conta antes do backup.")
        # "Agora" vale também para o que esperava a internet voltar.
        self.db.execute(
            update(JobModel)
            .where(
                JobModel.kind == JobKind.CLOUD_BACKUP,
                JobModel.state == JobState.QUEUED,
            )
            .values(next_attempt_at=None)
        )
        enqueue_cloud_job(self.db, JobKind.CLOUD_BACKUP)
        self.db.commit()
        self.runner.wake()
        return self._publish()

    def _publish(self) -> CloudStatusOut:
        status = self.status()
        self.events.cloud_updated(status)
        return status


def _unavailable() -> AppError:
    return ConflictError(
        "cloud_unavailable", "O armazenamento na nuvem está indisponível nesta instalação."
    )


# --- agendador -----------------------------------------------------------------------


class CloudScheduler:
    """Confere a cada `interval_s` se é hora de backup ou de reconciliação e põe o job na fila.

    O "quando mudou" fica na memória (é o relógio do agendador, não estado de job); o que já foi
    feito (último backup e a impressão digital dele) está no banco."""

    def __init__(
        self,
        sessionmaker: sessionmaker[Session],
        bus: EventBus,
        runner: JobRunner,
        kit: CloudKit,
        *,
        interval_s: float,
        quiet_s: float,
        min_interval_s: float,
        max_age_s: float,
        reconcile_interval_s: float,
    ) -> None:
        self._sessionmaker = sessionmaker
        self._bus = bus
        self._runner = runner
        self._kit = kit
        self._interval_s = interval_s
        self._quiet_s = quiet_s
        self._min_interval_s = min_interval_s
        self._max_age_s = max_age_s
        self._reconcile_interval_s = reconcile_interval_s
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._seen: str | None = None
        self._changed_at: datetime | None = None
        self._reconciled_since_start = False

    def start(self) -> None:
        if not self._kit.available:
            return
        self._stop.clear()
        self._thread = threading.Thread(target=self._loop, name="stemma-cloud-timer", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread is not None:
            self._thread.join(5)
            self._thread = None

    def _loop(self) -> None:
        while not self._stop.is_set():
            try:
                self.tick()
            except Exception:
                logger.exception("Falha no agendador da nuvem")
            self._stop.wait(self._interval_s)

    def tick(self, now: datetime | None = None) -> list[JobKind]:
        """Uma conferência. Devolve os kinds postos na fila."""
        now = now or utcnow()
        created: list[JobKind] = []
        with self._sessionmaker() as db:
            account = get_account(db)
            if account.state is not CloudState.CONNECTED or not self._kit.available:
                self._seen = None
                self._reconciled_since_start = False
                return created
            fingerprint = library_fingerprint(db)
            if fingerprint != self._seen or self._changed_at is None:
                self._seen = fingerprint
                self._changed_at = now
            due = backup_due(
                fingerprint=fingerprint,
                last_fingerprint=account.last_backup_fingerprint,
                changed_at=self._changed_at,
                last_backup_at=account.last_backup_at,
                now=now,
                quiet_s=self._quiet_s,
                min_interval_s=self._min_interval_s,
                max_age_s=self._max_age_s,
            )
            if due and enqueue_cloud_job(db, JobKind.CLOUD_BACKUP):
                created.append(JobKind.CLOUD_BACKUP)
            reconcile = not self._reconciled_since_start or (
                account.last_reconcile_at is None
                or (now - account.last_reconcile_at).total_seconds() >= self._reconcile_interval_s
            )
            if reconcile and enqueue_cloud_job(db, JobKind.CLOUD_RECONCILE):
                created.append(JobKind.CLOUD_RECONCILE)
            self._reconciled_since_start = True
            db.commit()
            if created:
                self._runner.wake()
                publish_cloud(db, self._bus, self._kit)
        return created
