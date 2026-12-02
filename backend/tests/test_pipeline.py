"""Job de processamento real (handlers de verdade + ffmpeg), com download e Demucs falsos."""

import base64
import json
import uuid
from pathlib import Path

from fastapi.testclient import TestClient

from app.db.models import SessionModel
from app.domain.covers import auto_seed
from app.domain.enums import CoverSource, JobState, SessionState
from app.domain.errors import AppError
from app.pipeline.album import AlbumRelease, AlbumSearch
from app.storage import Storage
from tests.audio_fixtures import color_png, needs_ffmpeg
from tests.conftest import job_row, job_state, open_db, process_session, session_row
from tests.fakes import wait_until
from tests.pipeline_fakes import SECONDS, PipelineFakes, fakes, pipeline_client, ready_session

__all__ = ["fakes", "pipeline_client"]

pytestmark = needs_ffmpeg


def storage_of(client: TestClient) -> Storage:
    storage: Storage = client.app.state.storage  # type: ignore[attr-defined]
    return storage


def test_processa_ate_pronta_com_stems_peaks_e_metricas(
    pipeline_client: TestClient, fakes: PipelineFakes
) -> None:
    session = ready_session(pipeline_client, duration_s=None)
    session_id = uuid.UUID(str(session["id"]))
    storage = storage_of(pipeline_client)

    assert session["state"] == "ready"
    assert session["stems"] == ["vocals", "drums", "bass", "other"]
    metrics = session["metrics"]
    assert isinstance(metrics, dict)
    assert metrics["lufs"] is not None
    assert metrics["true_peak_db"] is not None
    # Duração real, medida na decodificação (a sessão veio sem duração).
    assert session["duration_s"] == SECONDS
    assert fakes.downloader.urls == ["https://www.youtube.com/watch?v=abc123"]

    row = session_row(pipeline_client, session_id)
    assert row.stems == {
        stem: f"sessions/{session_id}/stems/{stem}.mp3"
        for stem in ("vocals", "drums", "bass", "other")
    }
    peaks = json.loads(storage.resolve(Storage.stem_peaks(session_id, "bass")).read_text())
    assert peaks["duration_s"] == SECONDS
    assert len(peaks["peaks"]) == 1600
    # Sobras do processamento são apagadas.
    assert not storage.resolve(Storage.raw_dir(session_id)).exists()
    assert not storage.resolve(Storage.work_dir(session_id)).exists()


def test_etapas_e_progresso_no_job(pipeline_client: TestClient) -> None:
    session = ready_session(pipeline_client)
    job = next(
        j
        for j in pipeline_client.get("/api/jobs").json()["items"]
        if j["session_id"] == session["id"]
    )
    row = job_row(pipeline_client, job["id"])

    assert row.stage is SessionState.SEPARATING
    assert set(row.stage_durations or {}) == {"downloading", "separating"}


def test_reprocessar_troca_os_stems(pipeline_client: TestClient, fakes: PipelineFakes) -> None:
    session = ready_session(pipeline_client)
    session_id = uuid.UUID(str(session["id"]))
    storage = storage_of(pipeline_client)
    stale = storage.resolve(Storage.stems_dir(session_id)) / "sobra.mp3"
    stale.write_bytes(b"x")
    fakes.separator.hold.clear()
    fakes.separator.started.clear()

    job = pipeline_client.post(f"/api/sessions/{session_id}/reprocess").json()
    assert fakes.separator.started.wait(10)

    # Durante o reprocessamento, os stems antigos já saíram.
    assert not stale.exists()
    assert pipeline_client.get(f"/api/sessions/{session_id}").json()["stems"] == []
    fakes.separator.hold.set()
    wait_until(lambda: job_state(pipeline_client, job["id"]) is JobState.DONE, timeout=20)
    assert pipeline_client.get(f"/api/sessions/{session_id}").json()["stems"] == [
        "vocals",
        "drums",
        "bass",
        "other",
    ]


def test_falha_no_download_marca_a_sessao(
    pipeline_client: TestClient, fakes: PipelineFakes
) -> None:
    fakes.downloader.error = AppError(
        "youtube_login_required", "YouTube pediu login. Atualize os cookies."
    )

    job = process_session(pipeline_client)
    wait_until(lambda: job_state(pipeline_client, job["id"]) is JobState.FAILED, timeout=10)

    session = session_row(pipeline_client, job["session_id"])
    assert session.state is SessionState.FAILED
    assert session.error_code == "youtube_login_required"
    assert session.error_message == "YouTube pediu login. Atualize os cookies."
    assert not storage_of(pipeline_client).resolve(Storage.raw_dir(session.id)).exists()


def test_cancelar_na_separacao(pipeline_client: TestClient, fakes: PipelineFakes) -> None:
    fakes.separator.hold.clear()
    job = process_session(pipeline_client)
    assert fakes.separator.started.wait(10)

    assert pipeline_client.delete(f"/api/jobs/{job['id']}").status_code == 204

    wait_until(lambda: job_state(pipeline_client, job["id"]) is JobState.CANCELLED)
    session = session_row(pipeline_client, job["session_id"])
    assert session.error_code == "cancelled"
    storage = storage_of(pipeline_client)
    # O `finally` do handler apaga as sobras logo depois do cancelamento.
    wait_until(lambda: not storage.resolve(Storage.raw_dir(session.id)).exists())
    assert not storage.resolve(Storage.stems_dir(session.id)).exists()


# --- capa em LED (ADR 0021) ---------------------------------------------------------


def test_capa_existe_antes_da_separacao(pipeline_client: TestClient, fakes: PipelineFakes) -> None:
    fakes.separator.hold.clear()
    job = process_session(pipeline_client)
    assert fakes.separator.started.wait(10)

    session = pipeline_client.get(f"/api/sessions/{job['session_id']}").json()
    fakes.separator.hold.set()

    # Já separando, a capa está pronta para acender (16x16 RGB = 768 bytes).
    assert session["state"] == "separating"
    assert len(base64.b64decode(session["cover"])) == 16 * 16 * 3
    panel = storage_of(pipeline_client).resolve(Storage.cover_panel(uuid.UUID(job["session_id"])))
    assert json.loads(panel.read_text())["cols"] == 60  # thumb 320x180 é larga
    wait_until(lambda: job_state(pipeline_client, job["id"]) is JobState.DONE, timeout=20)


def test_sem_thumb_nem_album_a_capa_e_gerada_da_musica(
    pipeline_client: TestClient, fakes: PipelineFakes
) -> None:
    fakes.downloader.thumbnail = None
    fakes.separator.hold.clear()
    job = process_session(pipeline_client)
    assert fakes.separator.started.wait(10)
    # Antes da separação terminar: sem capa (o app mostra o ícone dele).
    assert pipeline_client.get(f"/api/sessions/{job['session_id']}").json()["cover"] is None
    fakes.separator.hold.set()
    wait_until(lambda: job_state(pipeline_client, job["id"]) is JobState.DONE, timeout=20)

    session = pipeline_client.get(f"/api/sessions/{job['session_id']}").json()
    assert session["state"] == "ready"
    assert session["cover_source"] == "generated"
    assert session["cover_seed"] == auto_seed(uuid.UUID(job["session_id"]))
    assert len(base64.b64decode(session["cover"])) == 16 * 16 * 3


def test_thumb_ilegivel_nao_falha_o_job(pipeline_client: TestClient, fakes: PipelineFakes) -> None:
    fakes.downloader.thumbnail = b"nao e imagem"

    session = ready_session(pipeline_client)

    assert session["state"] == "ready"
    assert session["cover_source"] == "generated"


# --- capa do álbum (ADR 0025) -------------------------------------------------------


def _album_found(fakes: PipelineFakes, tmp_path: Path) -> None:
    fakes.album.result = AlbumSearch("rg", (AlbumRelease("rel-1", "1986 · GB"),))
    fakes.album.image = color_png(
        tmp_path / "album.png", color="0xD0602F", size="250x250"
    ).read_bytes()


def test_capa_do_album_troca_a_thumb(
    pipeline_client: TestClient, fakes: PipelineFakes, tmp_path: Path
) -> None:
    _album_found(fakes, tmp_path)

    session = ready_session(pipeline_client, artist="Genesis", title="Invisible Touch")

    assert fakes.album.searches == [("Genesis", "Invisible Touch")]
    assert session["cover_source"] == "album"
    icon = base64.b64decode(session["cover"])
    # A cor da capa do álbum (laranja), não a da thumb (azul).
    assert all(abs(a - b) <= 6 for a, b in zip(icon[:3], (0xD0, 0x60, 0x2F), strict=True))
    row = session_row(pipeline_client, session["id"])
    assert row.cover_album == {
        "release_group": "rg",
        "releases": [{"id": "rel-1", "label": "1986 · GB"}],
    }
    storage = storage_of(pipeline_client)
    panel = json.loads(storage.resolve(Storage.cover_panel(row.id)).read_text())
    assert panel["cols"] == 48  # quadrada
    assert storage.resolve(Storage.cover_auto(row.id)).is_file()


def test_sem_album_fica_a_thumb_e_a_busca_fica_salva(
    pipeline_client: TestClient, fakes: PipelineFakes
) -> None:
    session = ready_session(pipeline_client)

    assert session["cover_source"] == "thumb"
    row = session_row(pipeline_client, session["id"])
    assert row.cover_album == {"release_group": None, "releases": []}


def test_falha_na_busca_nao_falha_o_job_nem_salva(
    pipeline_client: TestClient, fakes: PipelineFakes
) -> None:
    fakes.album.result = None  # rede fora, timeout, 503 duas vezes

    session = ready_session(pipeline_client)

    assert session["state"] == "ready"
    assert session["cover_source"] == "thumb"
    assert session_row(pipeline_client, session["id"]).cover_album is None


def test_capa_do_album_chega_durante_a_separacao(
    pipeline_client: TestClient, fakes: PipelineFakes, tmp_path: Path
) -> None:
    _album_found(fakes, tmp_path)
    fakes.album.release.clear()
    fakes.separator.hold.clear()
    job = process_session(pipeline_client)
    assert fakes.separator.started.wait(10)
    url = f"/api/sessions/{job['session_id']}"
    assert pipeline_client.get(url).json()["cover_source"] == "thumb"

    fakes.album.release.set()
    fakes.separator.hold.set()

    wait_until(lambda: job_state(pipeline_client, job["id"]) is JobState.DONE, timeout=20)
    assert pipeline_client.get(url).json()["cover_source"] == "album"


def test_reprocessar_nao_busca_de_novo_e_mantem_o_album(
    pipeline_client: TestClient, fakes: PipelineFakes, tmp_path: Path
) -> None:
    _album_found(fakes, tmp_path)
    session = ready_session(pipeline_client)

    job = pipeline_client.post(f"/api/sessions/{session['id']}/reprocess").json()
    wait_until(lambda: job_state(pipeline_client, job["id"]) is JobState.DONE, timeout=20)

    assert len(fakes.album.searches) == 1
    again = pipeline_client.get(f"/api/sessions/{session['id']}").json()
    assert again["cover_source"] == "album"
    assert again["cover"] == session["cover"]


def test_capa_manual_nao_e_trocada_pelo_job(
    pipeline_client: TestClient, fakes: PipelineFakes, tmp_path: Path
) -> None:
    session = ready_session(pipeline_client)
    with open_db(pipeline_client) as db:
        row = db.get(SessionModel, uuid.UUID(str(session["id"])))
        assert row is not None
        row.cover_manual = True
        row.cover_source = CoverSource.UPLOAD
        row.cover_album = None
        db.commit()
    _album_found(fakes, tmp_path)

    job = pipeline_client.post(f"/api/sessions/{session['id']}/reprocess").json()
    wait_until(lambda: job_state(pipeline_client, job["id"]) is JobState.DONE, timeout=20)

    again = pipeline_client.get(f"/api/sessions/{session['id']}").json()
    assert again["cover_source"] == "upload"
    assert again["cover"] == session["cover"]
    # A busca roda e fica salva, para o Trocar capa oferecer o álbum.
    assert session_row(pipeline_client, session["id"]).cover_album is not None
