from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.domain.enums import JobKind, JobState, SessionState
from app.domain.errors import AppError
from app.main import create_app, default_job_handlers, preview_downloader
from app.pipeline.fake import FakePreviewDownloader, FakeProcessHandler, fake_cover
from app.pipeline.handlers import ExportHandler, ProcessHandler
from app.pipeline.proc import CancelToken
from app.pipeline.queue import JobCancelledError
from app.storage import Storage
from tests.audio_fixtures import FFMPEG, needs_ffmpeg
from tests.conftest import job_row, job_state, process_session, session_row
from tests.fakes import wait_until


@pytest.fixture
def fake_client(migrated: Settings) -> Iterator[TestClient]:
    handlers = {JobKind.PROCESS: FakeProcessHandler(total_seconds=0.3, tick_s=0.02)}
    with TestClient(create_app(migrated, job_handlers=handlers)) as client:
        yield client


def test_flag_liga_o_pipeline_falso(settings: Settings) -> None:
    storage = Storage(settings.storage_root)
    assert isinstance(default_job_handlers(settings, storage)[JobKind.PROCESS], ProcessHandler)
    settings.stemma_fake_pipeline = True
    handlers = default_job_handlers(settings, storage)
    assert isinstance(handlers[JobKind.PROCESS], FakeProcessHandler)
    # O export é real mesmo com o pipeline falso (só precisa do ffmpeg).
    assert isinstance(handlers[JobKind.EXPORT], ExportHandler)


def test_pipeline_falso_passa_pelas_etapas_ate_pronta(fake_client: TestClient) -> None:
    job = process_session(fake_client)

    wait_until(lambda: job_state(fake_client, job["id"]) is JobState.DONE)

    row = job_row(fake_client, job["id"])
    session = session_row(fake_client, job["session_id"])
    assert row.stage_durations is not None
    assert set(row.stage_durations) == {"downloading", "separating"}
    assert (session.state, session.progress) == (SessionState.READY, 100)
    # Capa inventada, sempre a mesma para o mesmo título (ADR 0021).
    assert session.cover == fake_cover(session.title)


def test_pipeline_falso_falha_com_marcador_no_titulo(fake_client: TestClient) -> None:
    job = process_session(fake_client, title="Teste [falha]")

    wait_until(lambda: job_state(fake_client, job["id"]) is JobState.FAILED)

    session = session_row(fake_client, job["session_id"])
    assert (session.state, session.error_code) == (SessionState.FAILED, "fake_failure")
    assert job_row(fake_client, job["id"]).stage is SessionState.SEPARATING


@needs_ffmpeg
def test_previa_falsa_gera_um_tom(tmp_path: Path) -> None:
    downloader = FakePreviewDownloader(FFMPEG or "ffmpeg", wait_s=0.05)

    path = downloader.download_preview(
        "https://youtu.be/abc", tmp_path, seconds=5, timeout=30, ctx=CancelToken()
    )

    assert path == tmp_path / "preview.m4a"
    assert path.stat().st_size > 0


def test_previa_falsa_cancela_e_falha(tmp_path: Path) -> None:
    downloader = FakePreviewDownloader("ffmpeg", wait_s=5)
    token = CancelToken()
    token.cancel()
    with pytest.raises(JobCancelledError):
        downloader.download_preview(
            "https://youtu.be/a", tmp_path, seconds=5, timeout=30, ctx=token
        )

    downloader.wait_s = 0
    with pytest.raises(AppError) as exc:
        downloader.download_preview(
            "https://youtu.be/falha", tmp_path, seconds=5, timeout=30, ctx=CancelToken()
        )
    assert exc.value.code == "preview_failed"


def test_app_no_modo_falso_usa_a_previa_falsa(settings: Settings) -> None:
    fake = settings.model_copy(update={"stemma_fake_pipeline": True})
    assert isinstance(preview_downloader(fake), FakePreviewDownloader)
