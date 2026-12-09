"""Jobs da lane `cloud` (ADR 0030): conectar, backup do banco, reconciliação e, das músicas
(#174), envio e lixeira (`music.py`).

Cada job relê a conta no começo e não faz nada se ela não estiver no estado esperado (ex.:
desconectada no meio da fila). Os erros do Google viram:
- transitórios → `RetryLaterError` (a fila espera em backoff, sem gastar tentativa);
- token recusado → conta `needs_reauth` ("Conectar de novo"), job encerrado;
- os demais → `last_error` da conta e o job falha (fora do dock, como todos os de nuvem).
"""

import json
import logging
from collections.abc import Callable
from pathlib import Path
from typing import Any

from sqlalchemy import delete, func, select, text, update
from sqlalchemy.orm import Session, sessionmaker

from app.db.models import AppSettingModel, CloudAccountModel, SessionModel
from app.db.types import utcnow
from app.domain.cloud import (
    BACKUP_PREFIX,
    BACKUPS_FOLDER_NAME,
    CLOUD_ACCOUNT_ID,
    KIND_BACKUPS_FOLDER,
    KIND_DB_BACKUP,
    KIND_MANIFEST,
    MANIFEST_NAME,
    PROP_APP,
    PROP_KIND,
    PROP_ROOT,
    ROOT_FOLDER_NAME,
    SETTING_RESTORE_CLAIM,
    SETTING_RESTORE_OFFER,
    SYNC_UPLOAD_PRIORITY,
    CloudState,
)
from app.domain.enums import JobKind
from app.domain.errors import AppError
from app.pipeline.cloud.drive import (
    DriveClient,
    DriveFile,
    Md5MismatchError,
    file_md5,
    manifest_bytes,
    query,
)
from app.pipeline.cloud.errors import (
    CloudAuthError,
    CloudError,
    CloudNotFoundError,
    CloudTransientError,
)
from app.pipeline.cloud.evict import EvictSync
from app.pipeline.cloud.fetch import FetchSync
from app.pipeline.cloud.kit import CloudKit
from app.pipeline.cloud.manifest import build_manifest
from app.pipeline.cloud.music import MusicSync
from app.pipeline.cloud.oauth import DeviceCode, DeviceFlowError
from app.pipeline.cloud.restore import RestoreSync
from app.pipeline.queue import JobContext, JobHandler, RetryLaterError
from app.services.app_settings import get_setting, set_setting
from app.services.backup import backup_database
from app.services.cloud import (
    enqueue_cloud_job,
    enqueue_library_upload,
    get_account,
    library_fingerprint,
    publish_cloud,
)
from app.services.events import EventBus
from app.services.restore_swap import is_newer_revision
from app.storage import BACKUPS_DIR, Storage

logger = logging.getLogger(__name__)

PAUSED_MESSAGE = (
    "Esta biblioteca na nuvem passou para outro PC. Para usar o Drive aqui, desconecte e "
    "conecte de novo."
)
OFFLINE_MESSAGE = "Sem conexão com o Google Drive. O backup espera e tenta de novo sozinho."
CLOUD_BACKUPS_DIR = f"{BACKUPS_DIR}/cloud"
SQLITE_MIME = "application/vnd.sqlite3"


class CloudJobs:
    """Dependências comuns dos três handlers."""

    def __init__(
        self,
        sessionmaker: sessionmaker[Session],
        bus: EventBus,
        kit: CloudKit,
        storage: Storage,
        database_url: str,
        *,
        evict_grace_s: float = 30 * 60,
    ) -> None:
        self.sessionmaker = sessionmaker
        self.bus = bus
        self.kit = kit
        self.storage = storage
        self.database_url = database_url
        # Música usada há menos que isto não é liberada do PC (ADR 0030, regra 3).
        self.evict_grace_s = evict_grace_s
        self.music = MusicSync(self)
        self.evict = EvictSync(self)
        self.fetch = FetchSync(self)
        self.restore = RestoreSync(self)

    @property
    def drive(self) -> DriveClient:
        if self.kit.drive is None:
            raise AppError("cloud_unavailable", "Nuvem indisponível nesta instalação.")
        return self.kit.drive

    def handlers(self) -> dict[JobKind, JobHandler]:
        return {
            JobKind.CLOUD_CONNECT: CloudConnectHandler(self),
            JobKind.CLOUD_BACKUP: CloudBackupHandler(self),
            JobKind.CLOUD_RECONCILE: CloudReconcileHandler(self),
            JobKind.CLOUD_UPLOAD: CloudUploadHandler(self),
            JobKind.CLOUD_TRASH: CloudTrashHandler(self),
            JobKind.CLOUD_FETCH: CloudFetchHandler(self),
            JobKind.CLOUD_EVICT: CloudEvictHandler(self),
            JobKind.CLOUD_RESTORE: CloudRestoreHandler(self),
        }

    # --- conta -------------------------------------------------------------------

    def account(self) -> CloudAccountModel:
        with self.sessionmaker() as db:
            account = get_account(db)
            db.expunge(account)
            return account

    def update_account(self, values: dict[str, Any], *, only_if: CloudState | None = None) -> bool:
        """Grava na conta e publica `cloud.updated`. `only_if`: só se a conta ainda estiver
        nesse estado (ex.: a pessoa desconectou enquanto o job rodava)."""
        with self.sessionmaker() as db:
            statement = update(CloudAccountModel).where(CloudAccountModel.id == CLOUD_ACCOUNT_ID)
            if only_if is not None:
                statement = statement.where(CloudAccountModel.state == only_if)
            done = db.scalar(statement.values(**values).returning(CloudAccountModel.id))
            db.commit()
            publish_cloud(db, self.bus, self.kit)
            return done is not None

    def record_error(self, exc: AppError) -> None:
        self.update_account({"last_error_code": exc.code, "last_error_message": exc.message})

    def guarded(self, ctx: JobContext, body: Callable[[CloudAccountModel], None]) -> None:
        """Roda `body` com a conta conectada, traduzindo os erros do Google para a fila."""
        account = self.account()
        if account.state is not CloudState.CONNECTED:
            logger.info("Nuvem: %s ignorado (conta %s)", ctx.kind, account.state)
            return
        try:
            body(account)
        except CloudTransientError as exc:
            self.update_account(
                {"last_error_code": exc.code, "last_error_message": OFFLINE_MESSAGE},
                only_if=CloudState.CONNECTED,
            )
            raise RetryLaterError(exc.code, exc.message) from None
        except CloudAuthError as exc:
            if self.kit.auth is not None:
                self.kit.auth.forget()
            self.update_account(
                {
                    "state": CloudState.NEEDS_REAUTH,
                    "last_error_code": exc.code,
                    "last_error_message": exc.message,
                },
                only_if=CloudState.CONNECTED,
            )
            logger.warning("Nuvem: o Google recusou o token; conta precisa conectar de novo")
        except AppError as exc:
            self.update_account(
                {"last_error_code": exc.code, "last_error_message": exc.message},
                only_if=CloudState.CONNECTED,
            )
            raise

    # --- layout no Drive ---------------------------------------------------------

    def find_root(self, account: CloudAccountModel, *, create: bool) -> str | None:
        """A pasta `Stemma/` (por appProperties). Grava o id na conta."""
        drive = self.drive
        if account.root_folder_id:
            try:
                if not drive.get(account.root_folder_id).trashed:
                    return account.root_folder_id
            except CloudNotFoundError:
                pass
        found = drive.list_files(query(props={PROP_ROOT: "1"}, folder=True))
        root: DriveFile | None = found[0] if found else None
        if root is None and create:
            root = drive.create_folder(ROOT_FOLDER_NAME, None, {PROP_ROOT: "1", PROP_APP: "1"})
        root_id = root.id if root else None
        if root_id != account.root_folder_id:
            self.update_account({"root_folder_id": root_id}, only_if=CloudState.CONNECTED)
            account.root_folder_id = root_id
        return root_id

    def find_backups_folder(self, root_id: str, *, create: bool) -> str | None:
        found = self.drive.list_files(
            query(props={PROP_KIND: KIND_BACKUPS_FOLDER}, parent=root_id, folder=True)
        )
        if found:
            return found[0].id
        if not create:
            return None
        folder = self.drive.create_folder(
            BACKUPS_FOLDER_NAME, root_id, {PROP_APP: "1", PROP_KIND: KIND_BACKUPS_FOLDER}
        )
        return folder.id

    def read_manifest(self, root_id: str) -> tuple[str | None, dict[str, Any] | None]:
        found = self.drive.list_files(query(props={PROP_KIND: KIND_MANIFEST}, parent=root_id))
        if not found:
            return None, None
        try:
            data = json.loads(self.drive.download(found[0].id))
        except ValueError:
            data = None
        return found[0].id, data if isinstance(data, dict) else None

    def check_install(self, account: CloudAccountModel, manifest: dict[str, Any] | None) -> bool:
        """Uma instalação por Drive (ADR 0030, regra 5): outro `install_id` pausa esta.

        Duas exceções, para o PC novo (#176): com a biblioteca vazia, o Drive de outro PC é uma
        **oferta de restauro**, não um motivo para pausar (e não se faz backup por cima dele); e
        entre a troca do banco e a reescrita do manifesto, o `install_id` do manifesto ainda é o
        do PC antigo. Nos dois casos devolve falso (nada de backup nem de sincronia) sem pausar."""
        if manifest is None:
            self._set_offer(None)
            return True
        other = manifest.get("install_id")
        if other is None or str(other) == str(account.install_id):
            self._set_offer(None)
            return True
        with self.sessionmaker() as db:
            claiming = get_setting(db, SETTING_RESTORE_CLAIM) is not None
            empty = (db.scalar(select(func.count()).select_from(SessionModel)) or 0) == 0
        if claiming:
            return False
        if empty:
            self._set_offer(_offer(manifest))
            return False
        self._set_offer(None)
        self.update_account(
            {
                "state": CloudState.PAUSED,
                "last_error_code": "cloud_other_install",
                "last_error_message": PAUSED_MESSAGE,
            },
            only_if=CloudState.CONNECTED,
        )
        logger.warning("Nuvem: o manifesto é de outra instalação; sincronia pausada")
        return False

    def _set_offer(self, offer: dict[str, Any] | None) -> None:
        """Guarda (ou tira) o backup que o Drive oferece para restaurar neste PC."""
        with self.sessionmaker() as db:
            current = get_setting(db, SETTING_RESTORE_OFFER)
            if current == offer:
                return
            if offer is None:
                db.execute(
                    delete(AppSettingModel).where(AppSettingModel.key == SETTING_RESTORE_OFFER)
                )
            else:
                set_setting(db, SETTING_RESTORE_OFFER, offer)
            db.commit()
            publish_cloud(db, self.bus, self.kit)

    def prune_backups(self, backups_id: str) -> int:
        """Manda para a lixeira do Drive os backups além de `CLOUD_BACKUPS_KEEP` (os mais
        antigos; o nome tem a data). É um dos dois únicos caminhos que apagam na nuvem."""
        backups = self.drive.list_files(
            query(props={PROP_KIND: KIND_DB_BACKUP}, parent=backups_id), order_by="name desc"
        )
        backups.sort(key=lambda f: f.name, reverse=True)
        extra = backups[self.kit.backups_keep :]
        for item in extra:
            self.drive.trash(item.id)
            logger.info("Nuvem: backup antigo %s na lixeira do Drive", item.name)
        return len(extra)


class CloudConnectHandler:
    """Espera a pessoa autorizar no google.com/device (fluxo de dispositivo)."""

    def __init__(self, jobs: CloudJobs) -> None:
        self.jobs = jobs

    def run(self, ctx: JobContext) -> None:
        jobs = self.jobs
        account = jobs.account()
        if (
            account.state is not CloudState.CONNECTING
            or account.device_code is None
            or account.code_expires_at is None
            or jobs.kit.auth is None
        ):
            return
        code = DeviceCode(
            device_code=account.device_code,
            user_code=account.user_code or "",
            verification_url=account.verification_url or "",
            expires_at=account.code_expires_at,
            interval_s=float(account.code_interval_s or 5),
        )
        try:
            grant = jobs.kit.oauth.wait_for_token(code, sleep=ctx.sleep)
        except (DeviceFlowError, CloudError) as exc:
            jobs.update_account(
                {
                    **_cleared_code(),
                    "state": CloudState.DISCONNECTED,
                    "last_error_code": exc.code,
                    "last_error_message": exc.message,
                },
                only_if=CloudState.CONNECTING,
            )
            logger.info("Nuvem: conexão não concluída (%s)", exc.code)
            return
        jobs.kit.auth.store(grant)
        try:
            who = jobs.drive.about()
            email, name = who.email, who.name
        except CloudError:
            # A conta funciona mesmo sem o nome; a reconciliação tenta de novo.
            email = name = None
        connected = jobs.update_account(
            {
                **_cleared_code(),
                "state": CloudState.CONNECTED,
                "account_email": email,
                "account_name": name,
                "root_folder_id": None,
                "connected_at": utcnow(),
                "last_error_code": None,
                "last_error_message": None,
            },
            only_if=CloudState.CONNECTING,
        )
        if not connected:
            # Desconectaram enquanto a pessoa autorizava: o token novo não fica.
            jobs.kit.auth.revoke_and_clear()
            return
        with jobs.sessionmaker() as db:
            # Primeira sincronia (#174): a biblioteca inteira na fila, em prioridade baixa; a
            # reconciliação adota o que já estiver no Drive (mesma conta conectada de novo).
            enqueue_cloud_job(db, JobKind.CLOUD_RECONCILE)
            queued = enqueue_library_upload(db, priority=SYNC_UPLOAD_PRIORITY)
            db.commit()
        logger.info("Nuvem: conta conectada; %d música(s) na fila de envio", queued)


class CloudBackupHandler:
    """Backup do banco (ADR 0030, seção 7): cópia consistente, envio em pedaços, conferência do
    MD5, manifesto e só então a lixeira dos backups além do limite."""

    def __init__(self, jobs: CloudJobs) -> None:
        self.jobs = jobs

    def run(self, ctx: JobContext) -> None:
        self.jobs.guarded(ctx, lambda account: self._backup(ctx, account))

    def _backup(self, ctx: JobContext, account: CloudAccountModel) -> None:
        jobs = self.jobs
        drive = jobs.drive
        root_id = jobs.find_root(account, create=True)
        assert root_id is not None
        manifest_id, manifest = jobs.read_manifest(root_id)
        if not jobs.check_install(account, manifest):
            return
        backups_id = jobs.find_backups_folder(root_id, create=True)
        assert backups_id is not None

        with jobs.sessionmaker() as db:
            fingerprint = library_fingerprint(db)
            sessions = db.scalar(select(func.count()).select_from(SessionModel)) or 0
            revision = db.execute(text("SELECT version_num FROM alembic_version")).scalar()
        now = utcnow()
        name = f"{BACKUP_PREFIX}{now:%Y%m%d-%H%M%S}.db"
        local = jobs.storage.root / CLOUD_BACKUPS_DIR / name
        local.unlink(missing_ok=True)
        try:
            backup_database(jobs.database_url, local)
            md5 = file_md5(local)
            size = local.stat().st_size
            ctx.check_cancelled()
            try:
                uploaded = drive.upload_file(
                    local,
                    name=name,
                    mime=SQLITE_MIME,
                    parent=backups_id,
                    props={PROP_APP: "1", PROP_KIND: KIND_DB_BACKUP},
                    md5=md5,
                    checkpoint=lambda done, total: ctx.progress(100 * done / max(total, 1)),
                )
            except Md5MismatchError as exc:
                drive.trash(exc.file_id)
                raise
            drive.upload_bytes(
                manifest_bytes(
                    build_manifest(
                        install_id=str(account.install_id),
                        revision=revision,
                        now=now,
                        file_id=uploaded.id,
                        name=name,
                        md5=md5,
                        size=size,
                        sessions=sessions,
                    )
                ),
                name=MANIFEST_NAME,
                mime="application/json",
                parent=root_id,
                props={PROP_APP: "1", PROP_KIND: KIND_MANIFEST},
                file_id=manifest_id,
            )
            jobs.prune_backups(backups_id)
        finally:
            _remove_quietly(local)
        jobs.update_account(
            {
                "last_backup_at": now,
                "last_backup_fingerprint": fingerprint,
                "last_backup_name": name,
                "last_backup_size": size,
                "last_error_code": None,
                "last_error_message": None,
            },
            only_if=CloudState.CONNECTED,
        )
        logger.info("Nuvem: backup %s enviado (%d bytes)", name, size)


class CloudReconcileHandler:
    """Dono do Drive (install_id), nome e cota da conta, a lixeira dos backups além do limite e
    os arquivos das músicas (#174: reenvia o que falta ou diverge, acusa o que sumiu). A
    reconciliação acusa; não apaga música."""

    def __init__(self, jobs: CloudJobs) -> None:
        self.jobs = jobs

    def run(self, ctx: JobContext) -> None:
        self.jobs.guarded(ctx, lambda account: self._reconcile(account))

    def _reconcile(self, account: CloudAccountModel) -> None:
        jobs = self.jobs
        who = jobs.drive.about()
        values: dict[str, Any] = {
            "account_email": who.email or account.account_email,
            "account_name": who.name or account.account_name,
            "drive_usage_bytes": who.usage_bytes,
            "drive_limit_bytes": who.limit_bytes,
        }
        root_id = jobs.find_root(account, create=False)
        if root_id is not None:
            _, manifest = jobs.read_manifest(root_id)
            if not jobs.check_install(account, manifest):
                # Pausou (o update é ignorado) ou é só uma oferta de restauro (#176): a
                # conferência conta, senão o agendador a repetiria a cada minuto.
                values["last_reconcile_at"] = utcnow()
                jobs.update_account(values, only_if=CloudState.CONNECTED)
                return
            backups_id = jobs.find_backups_folder(root_id, create=False)
            if backups_id is not None:
                jobs.prune_backups(backups_id)
        if account.uploads_paused_at is not None and _has_room(who.usage_bytes, who.limit_bytes):
            # O Drive tem espaço de novo: os envios voltam (a reconciliação põe na fila).
            values["uploads_paused_at"] = None
            account.uploads_paused_at = None
            if account.last_error_code == "cloud_quota_exceeded":
                values["last_error_code"] = None
                values["last_error_message"] = None
            logger.info("Nuvem: o Drive tem espaço de novo; envios retomados")
        jobs.update_account(values, only_if=CloudState.CONNECTED)
        jobs.music.reconcile(account, root_id)
        jobs.update_account({"last_reconcile_at": utcnow()}, only_if=CloudState.CONNECTED)


class CloudUploadHandler:
    """Envio dos arquivos de uma música (#174)."""

    def __init__(self, jobs: CloudJobs) -> None:
        self.jobs = jobs

    def run(self, ctx: JobContext) -> None:
        self.jobs.guarded(ctx, lambda account: self.jobs.music.upload(ctx, account))


class CloudTrashHandler:
    """Lixeira do Drive para os arquivos das músicas excluídas (#174)."""

    def __init__(self, jobs: CloudJobs) -> None:
        self.jobs = jobs

    def run(self, ctx: JobContext) -> None:
        self.jobs.guarded(ctx, self.jobs.music.trash)


class CloudFetchHandler:
    """Download do original e dos stems de uma música só na nuvem (#175)."""

    def __init__(self, jobs: CloudJobs) -> None:
        self.jobs = jobs

    def run(self, ctx: JobContext) -> None:
        self.jobs.guarded(ctx, lambda account: self.jobs.fetch.run(ctx, account))


class CloudRestoreHandler:
    """Restaurar num PC novo (#176): baixa o backup e, depois da troca do banco, assume o Drive."""

    def __init__(self, jobs: CloudJobs) -> None:
        self.jobs = jobs

    def run(self, ctx: JobContext) -> None:
        self.jobs.guarded(ctx, lambda account: self.jobs.restore.run(ctx, account))


class CloudEvictHandler:
    """Libera do PC as músicas menos usadas quando o uso passa do orçamento (#175)."""

    def __init__(self, jobs: CloudJobs) -> None:
        self.jobs = jobs

    def run(self, ctx: JobContext) -> None:
        self.jobs.guarded(ctx, lambda account: self.jobs.evict.run(ctx, account))


def _offer(manifest: dict[str, Any]) -> dict[str, Any]:
    """O que a tela mostra do backup do Drive: a data, quantas músicas e se este app dá conta."""
    sessions = manifest.get("sessions")
    revision = manifest.get("alembic_revision")
    return {
        "backup_at": manifest.get("generated_at"),
        "sessions": sessions if isinstance(sessions, int) and not isinstance(sessions, bool) else 0,
        "needs_update": isinstance(revision, str) and is_newer_revision(revision),
    }


def _has_room(usage: int | None, limit: int | None) -> bool:
    """Sem limite, ou com pelo menos 1 MiB livre (abaixo disso o próximo envio enche de novo)."""
    if limit is None:
        return True
    return usage is not None and limit - usage >= 1024 * 1024


def _cleared_code() -> dict[str, Any]:
    return {
        "device_code": None,
        "user_code": None,
        "verification_url": None,
        "code_expires_at": None,
        "code_interval_s": None,
    }


def _remove_quietly(path: Path) -> None:
    try:
        path.unlink(missing_ok=True)
    except OSError:
        logger.warning("Não deu para apagar a cópia local do backup %s", path.name)
