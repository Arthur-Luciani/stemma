import uuid
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.domain.enums import JobKind, JobState, SessionState
from app.domain.errors import AppError
from app.main import create_app, default_job_handlers, preview_downloader
from app.pipeline.fake import (
    FakePreviewDownloader,
    FakeProcessHandler,
    fake_cover,
    fake_peaks,
    fake_stems_done,
)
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


@pytest.fixture
def fake_storage_client(migrated: Settings) -> Iterator[TestClient]:
    """Pipeline falso com `Storage`, como o `default_job_handlers` monta (peaks de origem)."""
    storage = Storage(migrated.storage_root)
    handlers = {
        JobKind.PROCESS: FakeProcessHandler(total_seconds=1.0, tick_s=0.02, storage=storage)
    }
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


def test_flag_liga_o_pipeline_falso_com_storage(settings: Settings) -> None:
    settings.stemma_fake_pipeline = True
    handler = default_job_handlers(settings, Storage(settings.storage_root))[JobKind.PROCESS]

    assert isinstance(handler, FakeProcessHandler)
    assert handler.storage is not None


def test_stems_done_do_falso_vai_de_0_a_4_nos_ultimos_8_por_cento() -> None:
    assert [fake_stems_done(p) for p in (0, 50, 90, 91.9)] == [0, 0, 0, 0]
    assert [fake_stems_done(p) for p in (92, 94, 96, 98, 100)] == [1, 2, 3, 4, 4]


def test_peaks_de_origem_do_falso_sao_estaveis_e_validos() -> None:
    first = fake_peaks("Roundabout", 200)

    assert first == fake_peaks("Roundabout", 200)
    assert first != fake_peaks("Close to the Edge", 200)
    assert len(first.peaks) == 1600
    assert first.duration_s == 200
    assert all(0 <= p <= 1 for p in first.peaks)


def test_falso_grava_peaks_de_origem_e_stems_done_e_limpa_o_raw(
    fake_storage_client: TestClient,
) -> None:
    storage: Storage = fake_storage_client.app.state.storage  # type: ignore[attr-defined]
    job = process_session(fake_storage_client)
    url = f"/api/sessions/{job['session_id']}/peaks/source.json"
    seen: list[int] = []

    def watch() -> bool:
        seen.append(job_row(fake_storage_client, job["id"]).stems_done)
        return job_state(fake_storage_client, job["id"]) is JobState.DONE

    # Durante a separação os peaks de origem existem e são servidos.
    wait_until(lambda: job_row(fake_storage_client, job["id"]).stage is SessionState.SEPARATING)
    served = fake_storage_client.get(url)
    assert served.status_code == 200
    assert len(served.json()["peaks"]) == 1600
    wait_until(watch, timeout=10)

    distinct = [n for i, n in enumerate(seen) if i == 0 or n != seen[i - 1]]
    assert distinct == sorted(set(distinct))
    assert job_row(fake_storage_client, job["id"]).stems_done == 4
    # Como o real, o raw some no fim.
    assert fake_storage_client.get(url).status_code == 404
    assert not storage.resolve(Storage.raw_dir(uuid.UUID(str(job["session_id"])))).exists()


def test_falha_do_falso_deixa_stems_done_em_zero(fake_storage_client: TestClient) -> None:
    job = process_session(fake_storage_client, title="Música [falha]")

    wait_until(lambda: job_state(fake_storage_client, job["id"]) is JobState.FAILED, timeout=10)

    assert job_row(fake_storage_client, job["id"]).stems_done == 0
