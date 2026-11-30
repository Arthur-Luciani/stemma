"""Backfill da capa em LED (ADR 0021): `python -m app.cli covers`."""

import base64
import uuid
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import delete, update
from sqlalchemy.orm import Session

from app.cli import main
from app.config import Settings
from app.db.models import SessionModel
from app.domain.enums import SessionState
from app.domain.errors import AppError
from app.pipeline.audio import Ffmpeg
from app.services.cleanup import CleanupService
from app.services.covers import CoverBackfillReport, CoverBackfillService
from app.storage import Storage
from tests.audio_fixtures import FFMPEG, color_png, needs_ffmpeg
from tests.conftest import create_session, open_db
from tests.test_cleanup import cli_env

__all__ = ["cli_env"]


class FakeFetcher:
    """Faz o papel do yt-dlp: grava a thumb, não acha nenhuma ou falha, por URL."""

    def __init__(self) -> None:
        self.urls: list[str] = []
        self.dirs: list[Path] = []
        self.no_thumb: set[str] = set()
        self.errors: set[str] = set()

    def download_thumbnail(self, url: str, dest_dir: Path) -> Path | None:
        self.urls.append(url)
        self.dirs.append(dest_dir)
        if url in self.errors:
            raise AppError("video_unavailable", "Vídeo indisponível.")
        if url in self.no_thumb:
            return None
        return color_png(dest_dir / "cover.png", color="0xC81E28", size="160x160")


def make_service(db: Session, storage_root: Path, fetcher: FakeFetcher) -> CoverBackfillService:
    return CoverBackfillService(
        db,
        Storage(storage_root),
        fetcher,
        Ffmpeg(FFMPEG or "ffmpeg", timeout=30),
        sleep=lambda _s: None,
    )


def new_session(client: TestClient, db: Session, video: str, **values: object) -> uuid.UUID:
    session_id = uuid.UUID(
        str(create_session(client, source_url=f"https://www.youtube.com/watch?v={video}")["id"])
    )
    if values:
        db.execute(update(SessionModel).where(SessionModel.id == session_id).values(**values))
        db.commit()
    return session_id


def cover_of(db: Session, session_id: uuid.UUID) -> str | None:
    db.expire_all()
    row = db.get(SessionModel, session_id)
    assert row is not None
    return row.cover


@needs_ffmpeg
def test_gera_a_capa_so_das_sessoes_sem_capa(
    client: TestClient, db: Session, migrated: Settings
) -> None:
    pronta = new_session(client, db, "pronta", state=SessionState.READY)
    rascunho = new_session(client, db, "rascunho")
    com_capa = new_session(client, db, "comcapa", cover="AAAA")
    fetcher = FakeFetcher()

    report = make_service(db, migrated.storage_root, fetcher).run()

    assert len(report.generated) == 2
    assert "https://www.youtube.com/watch?v=comcapa" not in fetcher.urls
    for session_id in (pronta, rascunho):
        cover = cover_of(db, session_id)
        assert cover is not None
        assert len(base64.b64decode(cover)) == 16 * 16 * 3
        storage = Storage(migrated.storage_root)
        assert storage.resolve(Storage.cover_panel(session_id)).is_file()
        # O backfill não usa o `raw/` (é do job) e não deixa sobra.
        assert not storage.resolve(Storage.raw_dir(session_id)).exists()
    assert cover_of(db, com_capa) == "AAAA"


@needs_ffmpeg
def test_pula_sessao_com_job_andando(client: TestClient, db: Session, migrated: Settings) -> None:
    separando = new_session(client, db, "sep", state=SessionState.SEPARATING)
    fetcher = FakeFetcher()

    report = make_service(db, migrated.storage_root, fetcher).run()

    assert report.generated == []
    assert fetcher.urls == []
    assert cover_of(db, separando) is None


@needs_ffmpeg
def test_erro_numa_sessao_nao_para_as_outras(
    client: TestClient, db: Session, migrated: Settings
) -> None:
    sumiu = new_session(client, db, "sumiu")
    sem_thumb = new_session(client, db, "semthumb")
    boa = new_session(client, db, "boa")
    fetcher = FakeFetcher()
    fetcher.errors.add("https://www.youtube.com/watch?v=sumiu")
    fetcher.no_thumb.add("https://www.youtube.com/watch?v=semthumb")

    report = make_service(db, migrated.storage_root, fetcher).run()

    assert len(report.failed) == 1
    assert len(report.missing) == 1
    assert len(report.generated) == 1
    assert cover_of(db, sumiu) is None
    assert cover_of(db, sem_thumb) is None
    assert cover_of(db, boa) is not None


def test_dry_run_e_limite_nao_baixam_nada(
    client: TestClient, db: Session, migrated: Settings
) -> None:
    for video in ("a", "b", "c"):
        new_session(client, db, video)
    fetcher = FakeFetcher()
    service = make_service(db, migrated.storage_root, fetcher)

    report = service.run(dry_run=True, limit=2)

    assert len(report.pending) == 2
    assert fetcher.urls == []


def test_cli_dry_run(client: TestClient, migrated: Settings, cli_env: None) -> None:
    create_session(client)

    assert main(["covers", "--dry-run"]) == 0


def test_cleanup_nao_apaga_o_painel_da_capa(
    client: TestClient, db: Session, migrated: Settings
) -> None:
    session_id = new_session(client, db, "x", state=SessionState.READY, cover="AAAA")
    storage = Storage(migrated.storage_root)
    panel = storage.resolve(Storage.cover_panel(session_id))
    panel.parent.mkdir(parents=True, exist_ok=True)
    panel.write_text("{}")

    CleanupService(db, storage, exports_keep=5, backups_keep=5).run(min_age_s=0)

    assert panel.exists()


@needs_ffmpeg
def test_nao_mexe_no_raw_de_um_job_que_comecou_no_meio(
    client: TestClient, db: Session, migrated: Settings
) -> None:
    session_id = new_session(client, db, "corrida")
    storage = Storage(migrated.storage_root)
    # Um job começou depois da listagem e já baixou o áudio em `raw/`.
    source = storage.resolve(Storage.raw_dir(session_id)) / "source.webm"
    source.parent.mkdir(parents=True)
    source.write_bytes(b"audio")
    fetcher = FakeFetcher()

    make_service(db, migrated.storage_root, fetcher).run()

    assert source.exists()
    assert all(not d.exists() for d in fetcher.dirs)


@needs_ffmpeg
def test_sessao_excluida_no_meio_nao_para_o_backfill(
    client: TestClient, db: Session, migrated: Settings
) -> None:
    some = new_session(client, db, "some")
    fica = new_session(client, db, "fica")
    service = make_service(db, migrated.storage_root, FakeFetcher())
    sessions = service.pending()
    # O app exclui a sessão depois da listagem (outra conexão).
    with open_db(client) as other:
        other.execute(delete(SessionModel).where(SessionModel.id == some))
        other.commit()

    report = CoverBackfillReport()
    for session in sessions:
        service._one(session, report)

    assert len(report.generated) == 1
    assert len(report.missing) == 1  # a excluída não grava nada
    assert cover_of(db, fica) is not None
