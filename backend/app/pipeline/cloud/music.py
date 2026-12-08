"""Arquivos das músicas no Drive (ADR 0030, #174): envio por música, lixeira dos excluídos e a
reconciliação de `cloud_files` com o que o Drive tem.

Regras que valem aqui:
- o banco é a verdade: cada passo grava a linha de `cloud_files` antes do seguinte (a URI da
  sessão *resumable* inclusive), então um restart retoma de onde parou;
- nunca apaga na nuvem sozinho: só o `cloud_trash` (músicas excluídas) manda algo para a
  lixeira do Drive. A reconciliação acusa (`missing`) e reenvia; não apaga;
- a gravação do `remote_id` não depende do job seguir vivo: se a música foi excluída no meio do
  envio, o arquivo que chegou ao Drive fica registrado na linha órfã e vai para a lixeira.
"""

import contextlib
import logging
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path, PurePosixPath
from typing import TYPE_CHECKING, Any

from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from app.db.models import CloudAccountModel, CloudFileModel, JobModel, SessionModel
from app.db.types import utcnow
from app.domain.cloud import (
    AUDIO_FILE_KINDS,
    KIND_MUSIC_FOLDER,
    KIND_SESSION_FOLDER,
    KIND_STEMS_FOLDER,
    MUSIC_FOLDER_NAME,
    PROP_APP,
    PROP_KIND,
    PROP_NAME,
    PROP_SESSION,
    STEMS_FOLDER_NAME,
    SYNC_UPLOAD_PRIORITY,
    CloudFileKind,
    CloudState,
    LocalState,
    RemoteState,
)
from app.domain.enums import ACTIVE_JOB_STATES, STEMS, JobKind, SessionState
from app.domain.errors import AppError
from app.pipeline.cloud.drive import DriveFile, Md5MismatchError, file_md5, query
from app.pipeline.cloud.errors import CloudNotFoundError, CloudQuotaError
from app.pipeline.queue import JobContext
from app.services.cloud import (
    QUOTA_MESSAGE,
    enqueue_cloud_job,
    enqueue_session_upload,
    has_orphans,
    publish_cloud,
    uploadable_sessions,
    uploads_allowed,
)
from app.services.events import EventPublisher
from app.storage import SESSIONS_DIR, Storage

if TYPE_CHECKING:
    from app.pipeline.cloud.handlers import CloudJobs

logger = logging.getLogger(__name__)

# Kinds de arquivo de música (o backup do banco tem o caminho próprio).
MUSIC_FILE_KINDS = (
    CloudFileKind.SOURCE,
    CloudFileKind.STEM,
    CloudFileKind.PEAKS,
    CloudFileKind.COVER,
)
_MIME = {
    "webm": "audio/webm",
    "m4a": "audio/mp4",
    "mp4": "audio/mp4",
    "mp3": "audio/mpeg",
    "opus": "audio/ogg",
    "ogg": "audio/ogg",
    "wav": "audio/wav",
    "flac": "audio/flac",
    "json": "application/json",
}
_EPOCH = datetime(1970, 1, 1, tzinfo=UTC)


@dataclass(frozen=True)
class LocalFile:
    """Um arquivo da música no PC, como vai para o Drive."""

    kind: CloudFileKind
    name: str
    rel_path: str

    @property
    def key(self) -> tuple[CloudFileKind, str]:
        return self.kind, self.name

    @property
    def remote_name(self) -> str:
        return PurePosixPath(self.rel_path).name

    @property
    def in_stems_folder(self) -> bool:
        return self.kind in (CloudFileKind.STEM, CloudFileKind.PEAKS)

    @property
    def mime(self) -> str:
        ext = PurePosixPath(self.rel_path).suffix.lstrip(".").lower()
        return _MIME.get(ext, "application/octet-stream")


def session_files(storage: Storage, session: SessionModel) -> list[LocalFile]:
    """O que a música tem no PC para mandar: original (#153), stems, peaks e capas. Só o que
    existe no disco: as músicas de antes da #153 não têm original e sobem sem ele."""
    sid = session.id
    candidates: list[LocalFile] = []
    if session.source_audio:
        candidates.append(LocalFile(CloudFileKind.SOURCE, "", session.source_audio))
    stems = session.stems or {}
    for stem in STEMS:
        rel = stems.get(stem.value)
        if rel:
            candidates.append(LocalFile(CloudFileKind.STEM, stem.value, rel))
            candidates.append(
                LocalFile(CloudFileKind.PEAKS, stem.value, Storage.stem_peaks(sid, stem.value))
            )
    for rel in (Storage.cover_panel(sid), Storage.cover_auto(sid), Storage.cover_upload(sid)):
        candidates.append(LocalFile(CloudFileKind.COVER, PurePosixPath(rel).stem, rel))
    found: list[LocalFile] = []
    for item in candidates:
        try:
            if storage.resolve(item.rel_path).is_file():
                found.append(item)
        except AppError:
            logger.warning("Nuvem: caminho fora da pasta de dados ignorado: %s", item.rel_path)
    return found


def session_id_from_path(rel_path: str) -> uuid.UUID | None:
    """`sessions/<uuid>/…` → o uuid (as linhas órfãs perderam o `session_id`)."""
    parts = PurePosixPath(rel_path).parts
    if len(parts) < 2 or parts[0] != SESSIONS_DIR:
        return None
    try:
        return uuid.UUID(parts[1])
    except ValueError:
        return None


def _remote_key(file: DriveFile) -> tuple[str | None, str | None, str]:
    props = file.app_properties
    return props.get(PROP_SESSION), props.get(PROP_KIND), props.get(PROP_NAME, "")


def _mtime(path: Path) -> datetime:
    return datetime.fromtimestamp(path.stat().st_mtime, UTC)


def refresh_local(row: CloudFileModel, path: Path) -> bool:
    """Confere o arquivo do PC com a linha: recalcula o MD5 só se o tamanho mudou, se o
    arquivo é mais novo que a conferência ou se nunca foi calculado. A cópia conferida que não
    bate mais com o PC vira `stale`. Devolve se a linha mudou."""
    size = path.stat().st_size
    changed = False
    newer = _mtime(path) > (row.verified_at or _EPOCH)
    if row.md5 is None or row.size_bytes != size or newer:
        md5 = file_md5(path)
        if md5 != row.md5 or size != row.size_bytes:
            row.md5, row.size_bytes = md5, size
            changed = True
    if row.local_state is not LocalState.PRESENT:
        row.local_state = LocalState.PRESENT
        changed = True
    if row.remote_state is RemoteState.VERIFIED and row.md5 != row.remote_md5:
        row.remote_state = RemoteState.STALE
        changed = True
    if row.remote_state is RemoteState.MISSING:
        row.remote_state = RemoteState.STALE if row.remote_id else RemoteState.NONE
        row.last_error_code = None
        changed = True
    return changed


class MusicSync:
    """Os três trabalhos de música da lane `cloud`, sobre as dependências do `CloudJobs`."""

    def __init__(self, jobs: "CloudJobs") -> None:
        self.jobs = jobs

    # --- utilidades ------------------------------------------------------------------

    def _save_file(self, row_id: int, **values: Any) -> None:
        """Grava numa linha de `cloud_files` em transação própria (vale mesmo com o job
        cancelado: a linha pode ter virado órfã no meio do envio)."""
        with self.jobs.sessionmaker() as db:
            db.execute(update(CloudFileModel).where(CloudFileModel.id == row_id).values(**values))
            db.commit()

    def _publish(self, *session_ids: uuid.UUID) -> None:
        with self.jobs.sessionmaker() as db:
            events = EventPublisher(db, self.jobs.bus)
            for session_id in session_ids:
                events.session_updated(session_id)
            publish_cloud(db, self.jobs.bus, self.jobs.kit)

    def _pause_for_quota(self) -> None:
        self.jobs.update_account(
            {
                "uploads_paused_at": utcnow(),
                "last_error_code": "cloud_quota_exceeded",
                "last_error_message": QUOTA_MESSAGE,
            },
            only_if=CloudState.CONNECTED,
        )
        logger.warning("Nuvem: Drive cheio; envios pausados")

    def _folder(self, parent: str, props: dict[str, str], name: str, *, create: bool) -> str | None:
        found = self.jobs.drive.list_files(query(props=props, parent=parent, folder=True))
        if found:
            return found[0].id
        if not create:
            return None
        return self.jobs.drive.create_folder(name, parent, {PROP_APP: "1", **props}).id

    def _session_folders(
        self, account: CloudAccountModel, session_id: uuid.UUID
    ) -> tuple[str, str]:
        """`Stemma/musicas/{session_id}/` e a `stems/` dentro dela (criadas se faltarem)."""
        root = self.jobs.find_root(account, create=True)
        assert root is not None
        music = self._folder(root, {PROP_KIND: KIND_MUSIC_FOLDER}, MUSIC_FOLDER_NAME, create=True)
        assert music is not None
        sid = str(session_id)
        folder = self._folder(
            music, {PROP_KIND: KIND_SESSION_FOLDER, PROP_SESSION: sid}, sid, create=True
        )
        assert folder is not None
        stems = self._folder(
            folder,
            {PROP_KIND: KIND_STEMS_FOLDER, PROP_SESSION: sid},
            STEMS_FOLDER_NAME,
            create=True,
        )
        assert stems is not None
        return folder, stems

    # --- cloud_upload ----------------------------------------------------------------

    def upload(self, ctx: JobContext, account: CloudAccountModel) -> None:
        """Envia o que falta da música: confere cada arquivo do PC com `cloud_files`, manda os
        novos, os `stale` (no mesmo id) e os que sumiram do Drive, e confere o MD5 de cada um."""
        session_id = ctx.session_id
        if session_id is None or account.uploads_paused_at is not None:
            return
        plan = self._plan_upload(session_id)
        if plan is None:
            return
        rows, total = plan
        if rows:
            folder, stems_folder = self._session_folders(account, session_id)
            sent = 0
            for row_id, local in rows:
                ctx.check_cancelled()
                size = self._upload_file(
                    ctx,
                    row_id,
                    local,
                    session_id,
                    parent=stems_folder if local.in_stems_folder else folder,
                    sent=sent,
                    total=total,
                )
                if size is None:
                    return  # Drive cheio: o resto espera
                sent += size
            logger.info("Nuvem: %s com %d arquivo(s) enviado(s)", ctx.label, len(rows))
        self._publish(session_id)

    def _plan_upload(self, session_id: uuid.UUID) -> tuple[list[tuple[int, LocalFile]], int] | None:
        """Atualiza as linhas de `cloud_files` da música com o que está no PC e devolve o que
        enviar (id da linha e arquivo) e o total de bytes. `None`: a música não está pronta."""
        storage = self.jobs.storage
        with self.jobs.sessionmaker() as db:
            session = db.get(SessionModel, session_id)
            busy = db.scalar(
                select(JobModel.id).where(
                    JobModel.session_id == session_id,
                    JobModel.kind == JobKind.PROCESS,
                    JobModel.state.in_(ACTIVE_JOB_STATES),
                )
            )
            if session is None or session.state is not SessionState.READY or busy is not None:
                return None
            local = session_files(storage, session)
            rows = {
                (row.kind, row.name): row
                for row in db.scalars(
                    select(CloudFileModel).where(CloudFileModel.session_id == session_id)
                )
            }
            pending: list[tuple[CloudFileModel, LocalFile]] = []
            for item in local:
                row = rows.pop(item.key, None)
                if row is None:
                    row = CloudFileModel(
                        session_id=session_id,
                        kind=item.kind,
                        name=item.name,
                        rel_path=item.rel_path,
                        local_state=LocalState.PRESENT,
                        remote_state=RemoteState.NONE,
                    )
                    db.add(row)
                if row.rel_path != item.rel_path:
                    # Ex.: reprocessar trocou a extensão do stem; o id remoto continua o mesmo.
                    row.rel_path = item.rel_path
                    row.md5 = None
                refresh_local(row, storage.resolve(item.rel_path))
                if row.remote_state is not RemoteState.VERIFIED:
                    pending.append((row, item))
            for row in rows.values():
                self._vanished(db, row)
            db.commit()
            planned = [(row.id, item) for row, item in pending]
            total = sum(row.size_bytes or 0 for row, _ in pending)
        return planned, total

    @staticmethod
    def _vanished(db: Session, row: CloudFileModel) -> None:
        """A linha aponta para um arquivo que saiu do PC. Original ou stem com cópia conferida
        fica só na nuvem (`absent`); o resto sai do banco (a cópia remota, se houver, fica no
        Drive: só excluir a música manda algo para a lixeira)."""
        if row.kind in AUDIO_FILE_KINDS and row.remote_state is RemoteState.VERIFIED:
            row.local_state = LocalState.ABSENT
        elif row.local_state is LocalState.PRESENT:
            db.delete(row)

    def _upload_file(
        self,
        ctx: JobContext,
        row_id: int,
        local: LocalFile,
        session_id: uuid.UUID,
        *,
        parent: str,
        sent: int,
        total: int,
    ) -> int | None:
        """Um arquivo. Devolve os bytes enviados, ou `None` se o Drive encheu."""
        with self.jobs.sessionmaker() as db:
            row = db.get(CloudFileModel, row_id)
            if row is None or row.md5 is None:
                return 0
            remote_id, upload_uri, md5 = row.remote_id, row.upload_uri, row.md5
            size = row.size_bytes or 0
            row.remote_state = RemoteState.UPLOADING
            db.commit()
        path = self.jobs.storage.resolve(local.rel_path)
        props = {
            PROP_APP: "1",
            PROP_SESSION: str(session_id),
            PROP_KIND: local.kind.value,
            PROP_NAME: local.name,
        }

        def checkpoint(done: int, _total: int) -> None:
            self._save_file(row_id, upload_offset=done)
            ctx.progress(100 * (sent + done) / max(total, 1))

        def send(file_id: str | None, resume: str | None) -> DriveFile:
            return self.jobs.drive.upload_file(
                path,
                name=local.remote_name,
                mime=local.mime,
                parent=parent,
                props=props,
                md5=md5,
                file_id=file_id,
                checkpoint=checkpoint,
                resume_uri=resume,
                on_session=lambda uri: self._save_file(row_id, upload_uri=uri, upload_offset=0),
            )

        try:
            try:
                result = send(remote_id, upload_uri)
            except CloudNotFoundError:
                # O arquivo remoto conhecido sumiu (apagado pelo navegador): sobe outro.
                self._save_file(row_id, remote_id=None, remote_md5=None, upload_uri=None)
                remote_id = None
                result = send(None, None)
        except CloudQuotaError:
            self._save_file(
                row_id,
                remote_state=RemoteState.STALE if remote_id else RemoteState.NONE,
                upload_uri=None,
                upload_offset=0,
            )
            self._pause_for_quota()
            return None
        except Md5MismatchError as exc:
            if remote_id is None:
                # Cópia nova e errada: vai para a lixeira, e o próximo envio cria outra.
                self.jobs.drive.trash(exc.file_id)
            self._save_file(
                row_id,
                remote_id=remote_id,
                remote_state=RemoteState.STALE if remote_id else RemoteState.NONE,
                upload_uri=None,
                upload_offset=0,
                last_error_code=exc.code,
            )
            logger.warning("Nuvem: MD5 divergente em %s (%s)", local.rel_path, ctx.label)
            return size
        now = utcnow()
        self._save_file(
            row_id,
            remote_id=result.id,
            remote_md5=result.md5,
            remote_state=RemoteState.VERIFIED,
            upload_uri=None,
            upload_offset=0,
            uploaded_at=now,
            verified_at=now,
            last_error_code=None,
        )
        self._publish_progress()
        return size

    def _publish_progress(self) -> None:
        """A fila da tela de armazenamento anda a cada arquivo conferido."""
        with self.jobs.sessionmaker() as db:
            publish_cloud(db, self.jobs.bus, self.jobs.kit)

    # --- cloud_trash -----------------------------------------------------------------

    def trash(self, account: CloudAccountModel) -> None:
        """Manda para a lixeira do Drive os arquivos das músicas excluídas (linhas órfãs) e a
        pasta delas. A linha só sai do banco depois que o Drive confirmou."""
        with self.jobs.sessionmaker() as db:
            orphans = [
                (row.id, row.remote_id, row.rel_path)
                for row in db.scalars(
                    select(CloudFileModel).where(CloudFileModel.session_id.is_(None))
                )
            ]
        if not orphans:
            return
        drive = self.jobs.drive
        session_ids: set[uuid.UUID] = set()
        for row_id, remote_id, rel_path in orphans:
            sid = session_id_from_path(rel_path)
            if sid is not None:
                session_ids.add(sid)
            if remote_id is not None:
                with contextlib.suppress(CloudNotFoundError):  # já não estava lá
                    drive.trash(remote_id)
            with self.jobs.sessionmaker() as db:
                db.execute(delete(CloudFileModel).where(CloudFileModel.id == row_id))
                db.commit()
        for sid in session_ids:
            for folder in drive.list_files(
                query(props={PROP_KIND: KIND_SESSION_FOLDER, PROP_SESSION: str(sid)}, folder=True)
            ):
                drive.trash(folder.id)
        logger.info(
            "Nuvem: %d arquivo(s) de %d música(s) excluída(s) na lixeira do Drive",
            len(orphans),
            len(session_ids),
        )
        self._publish()

    # --- reconciliação ---------------------------------------------------------------

    def reconcile(self, account: CloudAccountModel, root_id: str | None) -> None:
        """Confere `cloud_files` com o Drive (listado por `appProperties`) e com o PC:

        - sumiu do Drive e está no PC → reenviar; sumiu e não está no PC → `missing` (acusa);
        - MD5 do PC diferente do remoto (arquivo mudou ou corrompeu) → `stale`, reenviar;
        - enviado sem o id gravado (queda entre o fim do envio e o banco) → adota pelo MD5;
        - música pronta com arquivo sem linha (nova, primeira sincronia) → envio na fila;
        - órfãos esperando → `cloud_trash`. Nada é apagado aqui."""
        remote = self._remote_files(root_id)
        by_id = {f.id: f for f in remote}
        by_key = {_remote_key(f): f for f in remote}
        storage = self.jobs.storage
        changed: set[uuid.UUID] = set()
        to_upload: set[uuid.UUID] = set()
        with self.jobs.sessionmaker() as db:
            ready = set(uploadable_sessions(db))
            used = set(
                db.scalars(
                    select(CloudFileModel.remote_id).where(CloudFileModel.remote_id.is_not(None))
                )
            )
            rows = db.scalars(
                select(CloudFileModel).where(
                    CloudFileModel.session_id.is_not(None),
                    CloudFileModel.kind.in_(MUSIC_FILE_KINDS),
                )
            ).all()
            tracked: dict[uuid.UUID, set[tuple[CloudFileKind, str]]] = {}
            for row in rows:
                sid = row.session_id
                assert sid is not None
                tracked.setdefault(sid, set()).add((row.kind, row.name))
                if sid not in ready:
                    continue  # processando: os arquivos estão mudando
                if self._reconcile_row(row, by_id, by_key, used, storage):
                    changed.add(sid)
                if (
                    row.remote_state is not RemoteState.VERIFIED
                    and row.local_state is LocalState.PRESENT
                ):
                    to_upload.add(sid)
            for sid in ready - to_upload:
                session = db.get(SessionModel, sid)
                if session is None:
                    continue
                keys = {item.key for item in session_files(storage, session)}
                if not keys <= tracked.get(sid, set()):
                    to_upload.add(sid)
            db.commit()
            queued = 0
            if uploads_allowed(account):
                queued = sum(
                    enqueue_session_upload(db, sid, priority=SYNC_UPLOAD_PRIORITY)
                    for sid in sorted(to_upload, key=str)
                )
            if has_orphans(db):
                enqueue_cloud_job(db, JobKind.CLOUD_TRASH)
            db.commit()
        if changed or queued:
            self._publish(*changed, *to_upload)
        logger.info(
            "Nuvem: reconciliação com %d arquivo(s) no Drive; %d música(s) para enviar",
            len(remote),
            len(to_upload),
        )

    def _remote_files(self, root_id: str | None) -> list[DriveFile]:
        if root_id is None:
            return []
        kinds = {kind.value for kind in MUSIC_FILE_KINDS}
        return [
            f
            for f in self.jobs.drive.list_files(query(props={PROP_APP: "1"}), page_size=1000)
            if f.app_properties.get(PROP_KIND) in kinds and f.app_properties.get(PROP_SESSION)
        ]

    @staticmethod
    def _reconcile_row(
        row: CloudFileModel,
        by_id: dict[str, DriveFile],
        by_key: dict[tuple[str | None, str | None, str], DriveFile],
        used: set[str | None],
        storage: Storage,
    ) -> bool:
        """Uma linha contra o Drive e o PC. Devolve se mudou."""
        changed = False
        try:
            path = storage.resolve(row.rel_path)
        except AppError:
            return False
        here = row.local_state is LocalState.PRESENT and path.is_file()
        if here:
            changed |= refresh_local(row, path)
        if row.remote_id is None:
            candidate = by_key.get((str(row.session_id), row.kind.value, row.name))
            if (
                candidate is not None
                and candidate.id not in used
                and candidate.md5 is not None
                and candidate.md5 == row.md5
            ):
                row.remote_id, row.remote_md5 = candidate.id, candidate.md5
                row.remote_state, row.verified_at = RemoteState.VERIFIED, utcnow()
                row.upload_uri, row.last_error_code = None, None
                used.add(candidate.id)
                return True
            return changed
        remote = by_id.get(row.remote_id)
        if remote is None:
            # Apagado pelo navegador (ou na lixeira): reenvia do PC, ou acusa a perda.
            row.remote_id, row.remote_md5, row.upload_uri = None, None, None
            if here:
                row.remote_state, row.last_error_code = RemoteState.NONE, None
            else:
                row.remote_state, row.last_error_code = RemoteState.MISSING, "cloud_missing"
                row.local_state = LocalState.ABSENT
                logger.warning("Nuvem: %s sumiu do Drive e não está no PC", row.rel_path)
            return True
        if remote.md5 != row.remote_md5:
            row.remote_md5 = remote.md5
            changed = True
        if row.remote_state is RemoteState.VERIFIED and row.md5 != row.remote_md5:
            row.remote_state = RemoteState.STALE
            changed = True
        return changed
