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
from collections.abc import Callable
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import and_, distinct, func, or_, select, union, update
from sqlalchemy.orm import Session, sessionmaker

from app.db.models import (
    CloudAccountModel,
    CloudFileModel,
    JobModel,
    MixPresetModel,
    MixStateModel,
    SectionModel,
    SessionModel,
    SetlistItemModel,
    SetlistModel,
)
from app.db.types import utcnow
from app.domain.cloud import (
    AUDIO_FILE_KINDS,
    BULK_FETCH_PRIORITY,
    CLOUD_ACCOUNT_ID,
    CLOUD_PRIORITIES,
    SETTING_BUDGET_SUSPENDED,
    SETTING_LOCAL_BUDGET,
    SETTING_RESTORE_CLAIM,
    SETTING_RESTORE_OFFER,
    CloudFileKind,
    CloudProvider,
    CloudState,
    LocalState,
    RemoteState,
)
from app.domain.enums import (
    ACTIVE_JOB_STATES,
    CLOUD_JOB_KINDS,
    JobKind,
    JobState,
    SessionState,
)
from app.domain.errors import AppError, ConflictError
from app.pipeline.cloud.kit import CloudKit
from app.pipeline.queue import JobRunner
from app.schemas.cloud import CloudFileIssueOut, CloudLibraryOut, CloudStatusOut
from app.services.app_settings import budget_suspended, get_setting, local_budget, set_setting
from app.services.events import EventBus, EventPublisher

logger = logging.getLogger(__name__)

# Problemas mostrados na tela de armazenamento (o total vem à parte).
ISSUES_LIMIT = 20
MISSING_MESSAGE = "Sumiu do Google Drive e não está mais no PC."
FILE_ERROR_MESSAGES = {
    "cloud_md5_mismatch": "A cópia no Google Drive não bateu com o arquivo do PC. "
    "O Stemma tenta de novo.",
    "cloud_drive_error": "O Google Drive recusou o envio. O Stemma tenta de novo.",
}
GENERIC_FILE_ERROR = "Não deu para enviar este arquivo. O Stemma tenta de novo."
QUOTA_MESSAGE = "Seu Drive está cheio. Libere espaço no Google Drive para continuar os envios."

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


def cloud_job_active(db: Session, kind: JobKind, session_id: uuid.UUID | None = None) -> bool:
    """Há job ativo do `kind` (da música `session_id`, se dada)."""
    statement = select(JobModel.id).where(
        JobModel.kind == kind, JobModel.state.in_(ACTIVE_JOB_STATES)
    )
    if session_id is not None:
        statement = statement.where(JobModel.session_id == session_id)
    return db.scalar(statement.limit(1)) is not None


def library_status(db: Session, account: CloudAccountModel) -> CloudLibraryOut:
    """Uso, fila e problemas das músicas na nuvem (#174). Só agregados e os primeiros erros."""
    files = CloudFileModel
    linked = files.session_id.is_not(None)
    verified = and_(linked, files.remote_state == RemoteState.VERIFIED)
    pending = and_(
        linked,
        files.local_state == LocalState.PRESENT,
        files.remote_state != RemoteState.VERIFIED,
    )
    cloud_bytes, cloud_files = db.execute(
        select(func.coalesce(func.sum(files.size_bytes), 0), func.count()).where(verified)
    ).one()
    pending_bytes, pending_files = db.execute(
        select(func.coalesce(func.sum(files.size_bytes), 0), func.count()).where(pending)
    ).one()
    waiting = union(
        select(files.session_id).where(pending),
        select(JobModel.session_id).where(
            JobModel.kind == JobKind.CLOUD_UPLOAD, JobModel.state.in_(ACTIVE_JOB_STATES)
        ),
    ).subquery()
    pending_sessions = db.scalar(
        select(func.count(distinct(waiting.c.session_id))).where(waiting.c.session_id.is_not(None))
    )
    trash_pending = db.scalar(
        select(func.count()).select_from(files).where(files.session_id.is_(None))
    )
    problem = and_(
        linked,
        or_(files.remote_state == RemoteState.MISSING, files.last_error_code.is_not(None)),
    )
    cloud_only_sessions, cloud_only_bytes = remote_only_totals(db)
    fetching = db.scalar(
        select(func.count())
        .select_from(JobModel)
        .where(
            JobModel.kind == JobKind.CLOUD_FETCH,
            JobModel.session_id.is_not(None),
            JobModel.state.in_(ACTIVE_JOB_STATES),
        )
    )
    issues_total = db.scalar(select(func.count()).select_from(files).where(problem)) or 0
    rows = db.execute(
        select(files, SessionModel)
        .join(SessionModel, SessionModel.id == files.session_id)
        .where(problem)
        .order_by(files.updated_at.desc(), files.id)
        .limit(ISSUES_LIMIT)
    ).all()
    return CloudLibraryOut(
        cloud_bytes=int(cloud_bytes or 0),
        cloud_files=int(cloud_files),
        pending_sessions=pending_sessions or 0,
        pending_files=int(pending_files),
        pending_bytes=int(pending_bytes or 0),
        trash_pending=trash_pending or 0,
        uploads_paused=account.uploads_paused_at is not None,
        drive_usage_bytes=account.drive_usage_bytes,
        drive_limit_bytes=account.drive_limit_bytes,
        last_reconcile_at=account.last_reconcile_at,
        budget_bytes=local_budget(db),
        budget_suspended=budget_suspended(db),
        cloud_only_sessions=cloud_only_sessions,
        cloud_only_bytes=cloud_only_bytes,
        fetching_sessions=fetching or 0,
        issues=[_issue(file, session) for file, session in rows],
        issues_total=issues_total,
    )


def _issue(file: CloudFileModel, session: SessionModel) -> CloudFileIssueOut:
    if file.remote_state is RemoteState.MISSING:
        message = MISSING_MESSAGE
    else:
        message = FILE_ERROR_MESSAGES.get(file.last_error_code or "", GENERIC_FILE_ERROR)
    return CloudFileIssueOut(
        session_id=session.id,
        session_code=session.code,
        artist=session.artist,
        title=session.title,
        kind=file.kind,
        name=file.name,
        remote_state=file.remote_state,
        error_code=file.last_error_code,
        message=message,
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
        library=library_status(db, account),
    )


def publish_cloud(db: Session, bus: EventBus, kit: CloudKit) -> None:
    """`cloud.updated` com o estado atual. Melhor esforço, depois do commit."""
    try:
        EventPublisher(db, bus).cloud_updated(cloud_status(db, kit))
    except Exception:
        logger.exception("Falha ao publicar cloud.updated")


def enqueue_cloud_job(
    db: Session,
    kind: JobKind,
    session_id: uuid.UUID | None = None,
    *,
    priority: int | None = None,
) -> bool:
    """Um job ativo por (kind, música): pôr na fila o que já está na fila não duplica (só sobe a
    prioridade, se a nova for maior). Sem commit."""
    priority = CLOUD_PRIORITIES[kind] if priority is None else priority
    existing = db.scalar(
        select(JobModel).where(
            JobModel.kind == kind,
            JobModel.state.in_(ACTIVE_JOB_STATES),
            JobModel.session_id.is_(None)
            if session_id is None
            else JobModel.session_id == session_id,
        )
    )
    if existing is not None:
        if existing.state is JobState.QUEUED and priority < existing.priority:
            existing.priority = priority
            db.flush()
        return False
    db.add(JobModel(kind=kind, session_id=session_id, priority=priority))
    db.flush()
    return True


def uploads_allowed(account: CloudAccountModel) -> bool:
    """Conta conectada e Drive com espaço: os envios de música podem entrar na fila."""
    return account.state is CloudState.CONNECTED and account.uploads_paused_at is None


def uploadable_sessions(db: Session) -> list[uuid.UUID]:
    """Músicas prontas e sem processamento ativo: as que podem ir para a nuvem agora."""
    busy = select(JobModel.session_id).where(
        JobModel.kind == JobKind.PROCESS, JobModel.state.in_(ACTIVE_JOB_STATES)
    )
    return list(
        db.scalars(
            select(SessionModel.id)
            .where(SessionModel.state == SessionState.READY, SessionModel.id.not_in(busy))
            .order_by(SessionModel.created_at)
        )
    )


def enqueue_session_upload(
    db: Session, session_id: uuid.UUID, *, priority: int | None = None
) -> bool:
    """`cloud_upload` da música, se a conta aceita envios agora. Sem commit."""
    if not uploads_allowed(get_account(db)):
        return False
    return enqueue_cloud_job(db, JobKind.CLOUD_UPLOAD, session_id, priority=priority)


def enqueue_library_upload(db: Session, *, priority: int) -> int:
    """A biblioteca inteira na fila (primeira sincronia): um job por música, em prioridade
    baixa. O job descobre o que falta; o que já está conferido não sobe de novo. Sem commit."""
    if not uploads_allowed(get_account(db)):
        return 0
    return sum(
        enqueue_cloud_job(db, JobKind.CLOUD_UPLOAD, session_id, priority=priority)
        for session_id in uploadable_sessions(db)
    )


def mark_stale(
    db: Session, session_id: uuid.UUID, kinds: tuple[CloudFileKind, ...] | None = None
) -> int:
    """Os arquivos da música (dos `kinds`, ou todos) mudaram no PC: a cópia remota fica `stale`
    e o próximo envio usa o mesmo id. Sem commit."""
    statement = (
        update(CloudFileModel)
        .where(
            CloudFileModel.session_id == session_id,
            CloudFileModel.remote_id.is_not(None),
            CloudFileModel.remote_state.in_(
                (RemoteState.VERIFIED, RemoteState.MISSING, RemoteState.UPLOADING)
            ),
        )
        .values(remote_state=RemoteState.STALE, last_error_code=None)
    )
    if kinds is not None:
        statement = statement.where(CloudFileModel.kind.in_(kinds))
    return db.execute(statement).rowcount or 0  # type: ignore[attr-defined]


def cancel_session_cloud_jobs(db: Session, session_id: uuid.UUID) -> list[uuid.UUID]:
    """Cancela os jobs de nuvem ativos da música (o envio em andamento, antes de excluir ou
    reprocessar). Sem commit; quem chama avisa o runner depois."""
    now = utcnow()
    return list(
        db.scalars(
            update(JobModel)
            .where(
                JobModel.session_id == session_id,
                JobModel.kind.in_(CLOUD_JOB_KINDS),
                JobModel.state.in_(ACTIVE_JOB_STATES),
            )
            .values(state=JobState.CANCELLED, finished_at=now, dismissed_at=now)
            .returning(JobModel.id)
        ).all()
    )


def has_orphans(db: Session) -> bool:
    """Arquivos de músicas excluídas esperando a lixeira do Drive."""
    return (
        db.scalar(select(CloudFileModel.id).where(CloudFileModel.session_id.is_(None)).limit(1))
        is not None
    )


def _remote_only_rows() -> tuple[Any, ...]:
    """Condição das linhas de original e stem que saíram do PC com cópia conferida no Drive.
    É o que `cloud_only` e o 409 do desconectar significam (e não o `storage` derivado, que um
    envio ativo ou um arquivo `missing` mascara)."""
    files = CloudFileModel
    return (
        files.session_id.is_not(None),
        files.kind.in_(AUDIO_FILE_KINDS),
        files.local_state == LocalState.ABSENT,
        files.remote_state == RemoteState.VERIFIED,
    )


def remote_only_sessions(db: Session) -> list[uuid.UUID]:
    """Músicas com original ou stem só na nuvem."""
    return list(
        db.scalars(select(CloudFileModel.session_id).where(*_remote_only_rows()).distinct())
    )


def remote_only_totals(db: Session) -> tuple[int, int]:
    """(músicas, bytes) do que está só na nuvem."""
    files = CloudFileModel
    sessions, size = db.execute(
        select(
            func.count(distinct(files.session_id)), func.coalesce(func.sum(files.size_bytes), 0)
        ).where(*_remote_only_rows())
    ).one()
    return int(sessions), int(size or 0)


def is_remote_only(db: Session, session_id: uuid.UUID) -> bool:
    """O original ou um stem da música só está na nuvem (não dá para exportar nem reprocessar
    daqui sem baixar antes)."""
    return (
        db.scalar(
            select(CloudFileModel.id)
            .where(CloudFileModel.session_id == session_id, *_remote_only_rows())
            .limit(1)
        )
        is not None
    )


def needs_fetch(db: Session, session_id: uuid.UUID) -> bool:
    """A música tem original ou stem fora do PC (com ou sem cópia remota conferida)."""
    return (
        db.scalar(
            select(CloudFileModel.id)
            .where(
                CloudFileModel.session_id == session_id,
                CloudFileModel.kind.in_(AUDIO_FILE_KINDS),
                CloudFileModel.local_state == LocalState.ABSENT,
            )
            .limit(1)
        )
        is not None
    )


def enqueue_fetch(db: Session, session_id: uuid.UUID, *, priority: int | None = None) -> bool:
    """`cloud_fetch` da música, se há conta conectada e algo fora do PC. Sem commit."""
    if get_account(db).state is not CloudState.CONNECTED or not needs_fetch(db, session_id):
        return False
    return enqueue_cloud_job(db, JobKind.CLOUD_FETCH, session_id, priority=priority)


def enqueue_fetch_many(db: Session, session_ids: list[uuid.UUID]) -> int:
    """Baixa várias de uma vez ("Trazer tudo", repertório `keep_local`), atrás do que alguém
    abriu agora. Sem commit."""
    return sum(enqueue_fetch(db, sid, priority=BULK_FETCH_PRIORITY) for sid in session_ids)


def enqueue_evict(db: Session) -> bool:
    """`cloud_evict`: confere o orçamento e libera o que passar. Só com conta conectada (sem
    conta, nada é liberado). Sem commit."""
    if get_account(db).state is not CloudState.CONNECTED:
        return False
    return enqueue_cloud_job(db, JobKind.CLOUD_EVICT)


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
        MixPresetModel.click,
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


def cloud_after_job(
    bus: EventBus,
    *,
    restore_ready: Callable[[], bool] | None = None,
    on_restore_ready: Callable[[], None] | None = None,
) -> Callable[[Session, JobKind, uuid.UUID | None, JobState], None]:
    """Gancho do `JobRunner`: o que vem depois de cada job.

    - fim do `process` (#174): a música vai para a nuvem;
    - fim de um envio ou de um download (#175): o orçamento é conferido, porque o que acabou de
      ser conferido no Drive pode ser liberado e o que chegou pode ter estourado o orçamento;
    - fim do `cloud_restore` com o `pending.json` gravado (#176): o job já está como feito no
      banco (o runner grava antes de chamar o gancho), então o processo pode sair para o WinSW
      subir o serviço e o `lifespan` trocar o banco. Sem isso, o job voltaria à fila."""

    def hook(db: Session, kind: JobKind, session_id: uuid.UUID | None, state: JobState) -> None:
        if state is not JobState.DONE:
            return
        if kind is JobKind.PROCESS and session_id is not None:
            if enqueue_session_upload(
                db, session_id, priority=CLOUD_PRIORITIES[JobKind.CLOUD_UPLOAD]
            ):
                db.commit()
                EventPublisher(db, bus).session_updated(session_id)
        elif kind in (JobKind.CLOUD_UPLOAD, JobKind.CLOUD_FETCH) and enqueue_evict(db):
            db.commit()
        elif (
            kind is JobKind.CLOUD_RESTORE
            and on_restore_ready is not None
            and restore_ready is not None
            and restore_ready()
        ):
            on_restore_ready()

    return hook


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
        apaga localmente do mesmo jeito e avisa (ADR 0030, seção 3).

        Recusa (409 `cloud_has_remote_only`) enquanto houver música só na nuvem (regra 7): sem a
        conta, ela ficaria sem como voltar. "Trazer tudo para o PC" resolve."""
        if get_account(self.db).state is not CloudState.DISCONNECTED and remote_only_sessions(
            self.db
        ):
            raise ConflictError(
                "cloud_has_remote_only",
                "Algumas músicas estão só no Google Drive. Traga tudo para o PC antes de "
                "desconectar.",
            )
        cancelled = cancel_cloud_jobs(self.db)
        self.db.commit()
        for job_id in cancelled:
            self.runner.cancel(job_id)
        # A conta fica desconectada ANTES de revogar: um job que ainda roda e leva o "token
        # recusado" do Google não acha mais a conta conectada e não grava o "conectar de novo"
        # (`only_if=CONNECTED`). Um UPDATE direto grava todas as colunas, mesmo as que o ORM
        # acharia iguais ao que leu.
        self.db.execute(
            update(CloudAccountModel)
            .where(CloudAccountModel.id == CLOUD_ACCOUNT_ID)
            .values(
                state=CloudState.DISCONNECTED,
                account_email=None,
                account_name=None,
                root_folder_id=None,
                device_code=None,
                user_code=None,
                verification_url=None,
                code_expires_at=None,
                code_interval_s=None,
                connected_at=None,
                last_backup_at=None,
                last_backup_fingerprint=None,
                last_backup_name=None,
                last_backup_size=None,
                last_reconcile_at=None,
                last_error_code=None,
                last_error_message=None,
            )
        )
        set_setting(self.db, SETTING_BUDGET_SUSPENDED, False)
        self.db.commit()
        revoked = self.kit.auth.revoke_and_clear() if self.kit.auth is not None else True
        if not revoked:
            account = get_account(self.db)
            account.last_error_code = "cloud_revoke_failed"
            account.last_error_message = REVOKE_FAILED_MESSAGE
            self.db.commit()
        logger.info("Nuvem: desconectada (revogação %s)", "ok" if revoked else "falhou")
        return self._publish()

    def set_budget(self, budget_bytes: int) -> CloudStatusOut:
        """Novo orçamento do disco local. Também volta a usar o orçamento (se "Trazer tudo" o
        suspendeu) e põe o `cloud_evict` na fila para conferir já."""
        set_setting(self.db, SETTING_LOCAL_BUDGET, budget_bytes)
        set_setting(self.db, SETTING_BUDGET_SUSPENDED, False)
        enqueue_evict(self.db)
        self.db.commit()
        self.runner.wake()
        return self._publish()

    def bring_all(self) -> CloudStatusOut:
        """ "Trazer tudo para o PC": baixa o que só está na nuvem e suspende o orçamento, para o
        `cloud_evict` não liberar de novo o que acabou de chegar."""
        account = get_account(self.db)
        if account.state is not CloudState.CONNECTED:
            raise ConflictError("cloud_not_connected", "Conecte uma conta antes de trazer tudo.")
        set_setting(self.db, SETTING_BUDGET_SUSPENDED, True)
        cancelled = cancel_cloud_jobs(self.db, JobKind.CLOUD_EVICT)
        enqueue_fetch_many(self.db, remote_only_sessions(self.db))
        self.db.commit()
        for job_id in cancelled:
            self.runner.cancel(job_id)
        self.runner.wake()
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

    def sync_now(self) -> CloudStatusOut:
        """ "Tentar de novo": tira a pausa do Drive cheio, vence a espera dos jobs que aguardam a
        internet e reconcilia (que põe na fila o que falta enviar)."""
        account = get_account(self.db)
        if account.state is not CloudState.CONNECTED:
            raise ConflictError("cloud_not_connected", "Conecte uma conta antes de sincronizar.")
        if account.uploads_paused_at is not None:
            account.uploads_paused_at = None
            if account.last_error_code == "cloud_quota_exceeded":
                account.last_error_code = None
                account.last_error_message = None
        self.db.execute(
            update(JobModel)
            .where(JobModel.kind.in_(CLOUD_JOB_KINDS), JobModel.state == JobState.QUEUED)
            .values(next_attempt_at=None)
        )
        enqueue_cloud_job(self.db, JobKind.CLOUD_RECONCILE)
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
            # Com um backup de outro PC à espera de restauro (ou a troca por terminar), a
            # biblioteca daqui não pode sobrescrever o manifesto (#176).
            holding = (
                get_setting(db, SETTING_RESTORE_OFFER) is not None
                or get_setting(db, SETTING_RESTORE_CLAIM) is not None
            )
            if due and not holding and enqueue_cloud_job(db, JobKind.CLOUD_BACKUP):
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
