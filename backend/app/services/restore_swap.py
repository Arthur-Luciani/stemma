"""Troca do banco no startup (ADR 0030, seção 8, passo 4; #176).

O job `cloud_restore` baixou o backup para `restore/stemma.db` e gravou `restore/pending.json`;
o processo saiu e o WinSW o subiu de novo. Aqui, antes de o engine ser usado, o `lifespan`
aplica o pedido:

1. consome o `pending.json` (renomeia: falhe como falhar, ele não vale duas vezes);
2. confere a cópia (tamanho e MD5), a revisão do próprio banco (o que o manifesto diz não basta)
   e que o banco atual continua sem músicas;
3. monta o banco novo **numa cópia de trabalho**: `alembic upgrade head`, originais e stems
   `absent`, conexão com o Google e `install_id` desta instalação, jobs do PC antigo cancelados,
   e a marca para assumir o Drive (a reescrita do manifesto fica com o job `cloud_restore`);
4. guarda o banco atual em `backups/` e só então copia a cópia de trabalho por cima do banco vivo
   (API de backup do SQLite, transacional: ou troca tudo ou nada).

Qualquer falha antes do passo 4 deixa o banco atual intacto e grava o motivo em `app_settings`,
que a tela de restauração mostra. Nada aqui chama a rede.
"""

import logging
import sqlite3
import uuid
from contextlib import closing
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from pydantic import BaseModel, ValidationError
from sqlalchemy import Engine, delete, func, select, update
from sqlalchemy.orm import Session

from app.config import BACKEND_DIR, Settings
from app.db.engine import make_engine
from app.db.models import (
    AppSettingModel,
    CloudFileModel,
    ExportModel,
    JobModel,
    SessionModel,
)
from app.db.types import utcnow
from app.domain.cloud import (
    AUDIO_FILE_KINDS,
    CLOUD_ACCOUNT_ID,
    RESTORE_DB_NAME,
    RESTORE_DIR,
    RESTORE_PENDING_NAME,
    SETTING_BUDGET_SUSPENDED,
    SETTING_RESTORE_CLAIM,
    SETTING_RESTORE_ERROR,
    SETTING_RESTORE_OFFER,
    CloudState,
    LocalState,
    RemoteState,
)
from app.domain.enums import (
    ACTIVE_JOB_STATES,
    ACTIVE_SESSION_STATES,
    JobKind,
    JobState,
    SessionState,
)
from app.domain.errors import AppError
from app.pipeline.cloud.drive import file_md5
from app.services.app_settings import set_setting
from app.services.backup import backup_database, restore_database, sqlite_path
from app.storage import BACKUPS_DIR

logger = logging.getLogger(__name__)

NEEDS_UPDATE_MESSAGE = (
    "Este backup é de uma versão mais nova do Stemma. Atualize o Stemma antes de restaurar."
)
NOT_EMPTY_MESSAGE = (
    "Já existem músicas nesta biblioteca, então nada foi trocado. Só dá para restaurar numa "
    "biblioteca vazia."
)
CORRUPT_MESSAGE = "A cópia baixada da nuvem não ficou íntegra. Tente restaurar de novo."
NOT_CONNECTED_MESSAGE = (
    "A conta do Google Drive não estava mais conectada. Conecte de novo e restaure."
)
INVALID_MESSAGE = "O pedido de restauração estava incompleto. Tente restaurar de novo."
FAILED_MESSAGE = "Não deu para trocar a biblioteca. Nada foi alterado; tente restaurar de novo."
NOT_UPLOADED_MESSAGE = (
    "O áudio desta música não estava no Google Drive quando o backup foi feito. Processe de novo."
)
INTERRUPTED_MESSAGE = (
    "Esta música estava sendo processada quando o backup foi feito. Processe de novo."
)


class RestoreError(AppError):
    """O restauro não pôde seguir; o banco atual não foi mexido (ou foi devolvido)."""

    status = 409


class PendingBackup(BaseModel):
    file_id: str
    name: str
    md5: str
    size: int


class PendingRestore(BaseModel):
    """`restore/pending.json`: o que o job `cloud_restore` verificou antes de sair."""

    backup: PendingBackup
    # Do manifesto (informativos; a revisão que vale é a do próprio banco baixado).
    alembic_revision: str | None = None
    backup_at: str | None = None
    sessions: int = 0
    created_at: str


@dataclass(frozen=True)
class SwapResult:
    applied: bool
    code: str | None = None
    sessions: int = 0


def restore_dir(root: Path) -> Path:
    return root / RESTORE_DIR


def alembic_config(database_url: str) -> Config:
    config = Config(BACKEND_DIR / "alembic.ini")
    config.attributes["database_url"] = database_url
    config.attributes["skip_logging_config"] = True
    return config


def known_revisions() -> frozenset[str]:
    """Revisões que esta versão do app conhece. Uma que não está aqui veio de um app mais novo."""
    script = ScriptDirectory.from_config(alembic_config("sqlite://"))
    return frozenset(rev.revision for rev in script.walk_revisions())


def is_newer_revision(revision: str | None) -> bool:
    """O backup é de uma versão do banco que este app não conhece."""
    return revision is not None and revision not in known_revisions()


def sqlite_revision(path: Path) -> str | None:
    """`alembic_version` de um arquivo SQLite (nulo se não for um banco do Stemma)."""
    if not path.is_file():
        return None
    try:
        with closing(sqlite3.connect(path)) as conn:
            row = conn.execute("SELECT version_num FROM alembic_version").fetchone()
    except sqlite3.Error:
        return None
    return str(row[0]) if row else None


def write_pending(root: Path, pending: PendingRestore) -> Path:
    """Grava o pedido de troca (atômico: o startup nunca lê um arquivo pela metade)."""
    folder = restore_dir(root)
    folder.mkdir(parents=True, exist_ok=True)
    target = folder / RESTORE_PENDING_NAME
    partial = target.with_name(target.name + ".partial")
    partial.write_text(pending.model_dump_json(indent=2), encoding="utf-8")
    partial.replace(target)
    return target


def clear_restore_dir(root: Path) -> None:
    """Apaga o que sobrou de um restauro anterior (banco baixado, cópia de trabalho, pedido)."""
    folder = restore_dir(root)
    if not folder.is_dir():
        return
    for item in folder.iterdir():
        if item.is_file():
            try:
                item.unlink()
            except OSError:
                logger.warning("Não deu para apagar %s", item)


def apply_pending_restore(settings: Settings, engine: Engine) -> SwapResult | None:
    """Aplica o `restore/pending.json`, se houver. `None` = não havia pedido. Nunca levanta:
    a falha vira `SwapResult(applied=False)` e fica registrada para a tela."""
    folder = restore_dir(settings.storage_root)
    pending_path = folder / RESTORE_PENDING_NAME
    if not pending_path.is_file():
        return None
    consumed = folder / "applying.json"
    try:
        pending_path.replace(consumed)
    except OSError:
        logger.exception("Restauro: não deu para consumir o pedido")
        return SwapResult(applied=False, code="restore_failed")
    work = folder / "stemma.work.db"
    try:
        sessions = _apply(settings, engine, consumed, work)
    except RestoreError as exc:
        logger.warning("Restauro recusado (%s): %s", exc.code, exc.message)
        return _failed(settings, engine, folder, exc.code, exc.message)
    except Exception:
        logger.exception("Restauro: falha ao trocar o banco")
        return _failed(settings, engine, folder, "restore_failed", FAILED_MESSAGE)
    finally:
        _remove(work)
    clear_restore_dir(settings.storage_root)
    logger.info("Restauro: biblioteca trocada (%d música(s))", sessions)
    return SwapResult(applied=True, sessions=sessions)


def _failed(
    settings: Settings, engine: Engine, folder: Path, code: str, message: str
) -> SwapResult:
    for name in (RESTORE_DB_NAME, "applying.json"):
        _remove(folder / name)
    try:
        engine.dispose()
        with Session(engine) as db:
            set_setting(
                db,
                SETTING_RESTORE_ERROR,
                {"code": code, "message": message, "at": utcnow().isoformat()},
            )
            db.commit()
    except Exception:
        logger.exception("Restauro: não deu para registrar o motivo da falha")
    return SwapResult(applied=False, code=code)


def _apply(settings: Settings, engine: Engine, consumed: Path, work: Path) -> int:
    folder = consumed.parent
    try:
        pending = PendingRestore.model_validate_json(consumed.read_text(encoding="utf-8"))
    except (OSError, ValueError, ValidationError):
        raise RestoreError("restore_invalid", INVALID_MESSAGE) from None

    staged = folder / RESTORE_DB_NAME
    if not staged.is_file() or staged.stat().st_size != pending.backup.size:
        raise RestoreError("restore_corrupt", CORRUPT_MESSAGE)
    if file_md5(staged) != pending.backup.md5:
        raise RestoreError("restore_corrupt", CORRUPT_MESSAGE)
    revision = sqlite_revision(staged)
    if revision is None:
        raise RestoreError("restore_corrupt", CORRUPT_MESSAGE)
    if is_newer_revision(revision):
        raise RestoreError("restore_needs_update", NEEDS_UPDATE_MESSAGE)

    live = sqlite_path(settings.database_url)
    account = _live_account(live)
    if account is None or account.get("state") != CloudState.CONNECTED.value:
        raise RestoreError("restore_not_connected", NOT_CONNECTED_MESSAGE)

    _remove(work)
    work_url = f"sqlite:///{work.as_posix()}"
    backup_database(f"sqlite:///{staged.as_posix()}", work)
    command.upgrade(alembic_config(work_url), "head")
    sessions = _prepare_work_copy(work_url, work, account, pending)

    # Último confere antes de mexer no banco vivo: nada pode ter entrado nesse meio-tempo.
    if _live_sessions(live) > 0:
        raise RestoreError("restore_library_not_empty", NOT_EMPTY_MESSAGE)
    safety = settings.storage_root / BACKUPS_DIR / f"pre-restauro-{utcnow():%Y%m%d-%H%M%S}.db"
    backup_database(settings.database_url, safety)
    engine.dispose()
    restore_database(settings.database_url, work)
    engine.dispose()
    return sessions


def _live_sessions(live: Path) -> int:
    with closing(sqlite3.connect(live)) as conn:
        return int(conn.execute("SELECT COUNT(*) FROM sessions").fetchone()[0])


def _live_account(live: Path) -> dict[str, Any] | None:
    """A linha de `cloud_accounts` desta instalação (a conexão atual), crua, como está no SQLite.
    Recusa se já há músicas (o restauro só vale para biblioteca vazia)."""
    with closing(sqlite3.connect(live)) as conn:
        conn.row_factory = sqlite3.Row
        if int(conn.execute("SELECT COUNT(*) FROM sessions").fetchone()[0]) > 0:
            raise RestoreError("restore_library_not_empty", NOT_EMPTY_MESSAGE)
        row = conn.execute(
            "SELECT * FROM cloud_accounts WHERE id = ?", (CLOUD_ACCOUNT_ID,)
        ).fetchone()
        return dict(row) if row is not None else None


def _prepare_work_copy(
    work_url: str, work: Path, account: dict[str, Any], pending: PendingRestore
) -> int:
    """O banco restaurado, já na revisão atual, vira o banco desta instalação."""
    engine = make_engine(work_url)
    try:
        with Session(engine) as db:
            sessions = _fix_library(db, pending)
            db.commit()
    finally:
        engine.dispose()
    _copy_account(work, account)
    with closing(sqlite3.connect(work)) as conn:
        verdict = conn.execute("PRAGMA integrity_check").fetchone()
    if not verdict or verdict[0] != "ok":
        raise RestoreError("restore_corrupt", CORRUPT_MESSAGE)
    return sessions


def _fix_library(db: Session, pending: PendingRestore) -> int:
    """O que o backup guarda do PC antigo e não vale neste (ADR 0030, seção 8, passo 4)."""
    now = utcnow()
    # Originais e stems não vieram: ficam na nuvem, e baixam ao abrir ou dentro do orçamento.
    # O que nunca chegou a ser conferido no Drive não tem de onde voltar: a tela acusa.
    audio = (CloudFileModel.kind.in_(AUDIO_FILE_KINDS), CloudFileModel.session_id.is_not(None))
    lost = (CloudFileModel.remote_state != RemoteState.VERIFIED) | CloudFileModel.remote_id.is_(
        None
    )
    db.execute(
        update(CloudFileModel)
        .where(*audio, lost)
        .values(
            remote_state=RemoteState.MISSING,
            remote_id=None,
            remote_md5=None,
            last_error_code="cloud_missing",
        )
    )
    db.execute(update(CloudFileModel).where(*audio).values(local_state=LocalState.ABSENT))
    # Capas e ondas voltam primeiro (cloud_fetch da biblioteca); sem cópia no Drive, saem da lista.
    light = (CloudFileModel.kind.not_in(AUDIO_FILE_KINDS), CloudFileModel.session_id.is_not(None))
    db.execute(delete(CloudFileModel).where(*light, lost))
    db.execute(update(CloudFileModel).where(*light).values(local_state=LocalState.ABSENT))
    db.execute(update(CloudFileModel).values(upload_uri=None, upload_offset=0))
    # Música pronta que nunca chegou ao Drive (sem linha de áudio): não há de onde voltar. Em vez
    # de parecer local sem áudio, volta como "falhou" e se processa de novo a partir do vídeo.
    with_audio = select(CloudFileModel.session_id).where(
        CloudFileModel.kind.in_(AUDIO_FILE_KINDS), CloudFileModel.session_id.is_not(None)
    )
    db.execute(
        update(SessionModel)
        .where(SessionModel.state == SessionState.READY, SessionModel.id.not_in(with_audio))
        .values(
            state=SessionState.FAILED,
            error_code="restore_missing_audio",
            error_message=NOT_UPLOADED_MESSAGE,
        )
    )
    # Os jobs são do PC antigo: arquivos que não existem aqui. Quem estava processando falha.
    db.execute(
        update(SessionModel)
        .where(SessionModel.state.in_(ACTIVE_SESSION_STATES))
        .values(
            state=SessionState.FAILED,
            error_code="restore_interrupted",
            error_message=INTERRUPTED_MESSAGE,
        )
    )
    db.execute(
        update(JobModel)
        .where(JobModel.state.in_(ACTIVE_JOB_STATES))
        .values(state=JobState.CANCELLED, finished_at=now, dismissed_at=now)
    )
    # Os exports não vão para a nuvem: os arquivos ficaram no PC antigo.
    db.execute(delete(ExportModel))
    for key in (SETTING_RESTORE_OFFER, SETTING_RESTORE_ERROR):
        _drop_setting(db, key)
    set_setting(db, SETTING_BUDGET_SUSPENDED, False)
    set_setting(
        db,
        SETTING_RESTORE_CLAIM,
        {
            "backup": pending.backup.model_dump(),
            "backup_at": pending.backup_at,
            "sessions": pending.sessions,
            "at": now.isoformat(),
        },
    )
    # Assumir o Drive (manifesto) e trazer capas e ondas: um job só, prioridade máxima.
    db.add(JobModel(kind=JobKind.CLOUD_RESTORE, session_id=None, priority=0))
    db.flush()
    return int(db.scalar(select(func.count()).select_from(SessionModel)) or 0)


def _drop_setting(db: Session, key: str) -> None:
    db.execute(delete(AppSettingModel).where(AppSettingModel.key == key))


def _copy_account(work: Path, account: dict[str, Any]) -> None:
    """A conexão desta instalação (não a do backup) e um `install_id` novo."""
    with closing(sqlite3.connect(work)) as conn:
        columns = {row[1] for row in conn.execute("PRAGMA table_info(cloud_accounts)")}
        values = {
            name: value
            for name, value in account.items()
            if name in columns and name not in ("id", "install_id")
        }
        # O backup e a impressão digital eram do banco antigo: o primeiro backup daqui refaz.
        for name in ("last_backup_at", "last_backup_fingerprint", "last_backup_name"):
            if name in values:
                values[name] = None
        if "last_backup_size" in values:
            values["last_backup_size"] = None
        if "uploads_paused_at" in values:
            values["uploads_paused_at"] = None
        values["install_id"] = uuid.uuid4().hex
        assignments = ", ".join(f"{name} = ?" for name in values)
        done = conn.execute(
            f"UPDATE cloud_accounts SET {assignments} WHERE id = ?",
            (*values.values(), CLOUD_ACCOUNT_ID),
        ).rowcount
        if not done:
            raise RestoreError("restore_corrupt", CORRUPT_MESSAGE)
        conn.commit()


def _remove(path: Path) -> None:
    try:
        path.unlink(missing_ok=True)
    except OSError:
        logger.warning("Não deu para apagar %s", path)
