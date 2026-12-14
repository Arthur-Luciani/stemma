"""Job de processamento real (handlers de verdade + ffmpeg), com download e separador falsos."""

import base64
import json
import shutil
import time
import uuid
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.db.models import SessionModel
from app.domain.covers import auto_seed
from app.domain.enums import STEMS, CoverSource, JobState, SessionState
from app.domain.errors import AppError
from app.pipeline.album import SEARCH_VERSION, AlbumRelease, AlbumSearch
from app.pipeline.audio import Ffmpeg, Peaks
from app.storage import Storage
from tests.audio_fixtures import color_png, needs_ffmpeg, probe
from tests.conftest import job_row, job_state, open_db, process_session, session_row
from tests.fakes import wait_until
from tests.pipeline_fakes import (
    SECONDS,
    PipelineFakes,
    fakes,
    make_legacy_mp3,
    pipeline_client,
    ready_session,
)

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
        stem: f"sessions/{session_id}/stems/{stem}.webm"
        for stem in ("vocals", "drums", "bass", "other")
    }
    # Opus em WebM direto do WAV (#167), sem MP3 no meio.
    for rel in row.stems.values():
        assert probe(storage.resolve(rel)) == ("opus", "matroska,webm")
    assert not list(storage.resolve(Storage.stems_dir(session_id)).glob("*.mp3"))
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


def test_reprocessar_musica_antiga_em_mp3_gera_opus(pipeline_client: TestClient) -> None:
    """Separar de novo (a partir do original guardado, #153) é o único caminho de uma música
    antiga para o Opus (#167): os MP3 saem e o banco passa a apontar para os WebM."""
    session = ready_session(pipeline_client)
    session_id = uuid.UUID(str(session["id"]))
    storage = storage_of(pipeline_client)
    make_legacy_mp3(pipeline_client, session_id)

    job = pipeline_client.post(f"/api/sessions/{session_id}/reprocess").json()
    wait_until(lambda: job_state(pipeline_client, job["id"]) is JobState.DONE, timeout=20)

    row = session_row(pipeline_client, session_id)
    assert row.stems is not None
    assert all(rel.endswith(".webm") for rel in row.stems.values())
    assert not list(storage.resolve(Storage.stems_dir(session_id)).glob("*.mp3"))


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
        "version": 0,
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
    assert row.cover_album == {"release_group": None, "releases": [], "version": SEARCH_VERSION}


def test_reprocessar_rebusca_nao_achou_de_buscador_antigo(
    pipeline_client: TestClient, fakes: PipelineFakes
) -> None:
    session = ready_session(pipeline_client)
    with open_db(pipeline_client) as db:
        row = db.get(SessionModel, uuid.UUID(str(session["id"])))
        assert row is not None
        row.cover_album = {"release_group": None, "releases": []}  # sem versão: de antes
        db.commit()
    before = len(fakes.album.searches)

    job = pipeline_client.post(f"/api/sessions/{session['id']}/reprocess").json()
    wait_until(lambda: job_state(pipeline_client, job["id"]) is JobState.DONE, timeout=20)

    assert len(fakes.album.searches) == before + 1
    stored = session_row(pipeline_client, session["id"]).cover_album
    assert stored is not None and stored["version"] == SEARCH_VERSION


def test_falha_na_busca_nao_falha_o_job_nem_salva(
    pipeline_client: TestClient, fakes: PipelineFakes
) -> None:
    fakes.album.result = None  # rede fora, timeout, 503 duas vezes

    session = ready_session(pipeline_client)

    assert session["state"] == "ready"
    assert session["cover_source"] == "thumb"
    assert session_row(pipeline_client, session["id"]).cover_album is None


def _job_out(client: TestClient, job_id: object) -> dict[str, Any]:
    items = client.get("/api/jobs").json()["items"]
    return next(j for j in items if j["id"] == job_id)  # type: ignore[no-any-return]


def _job_progress(client: TestClient, job_id: object) -> tuple[SessionState | None, float]:
    row = job_row(client, job_id)
    return row.stage, row.progress


def test_album_que_responde_antes_vale_na_separacao(
    pipeline_client: TestClient, fakes: PipelineFakes, tmp_path: Path
) -> None:
    _album_found(fakes, tmp_path)
    fakes.separator.hold.clear()
    job = process_session(pipeline_client)
    assert fakes.separator.started.wait(10)
    url = f"/api/sessions/{job['session_id']}"

    # Já separando, a capa definitiva está aplicada.
    assert pipeline_client.get(url).json()["cover_source"] == "album"
    fakes.separator.hold.set()

    wait_until(lambda: job_state(pipeline_client, job["id"]) is JobState.DONE, timeout=20)
    assert pipeline_client.get(url).json()["cover_source"] == "album"


def test_album_que_responde_depois_do_download_e_aplicado_antes_de_separar(
    pipeline_client: TestClient, fakes: PipelineFakes, tmp_path: Path
) -> None:
    _album_found(fakes, tmp_path)
    fakes.album.release.clear()
    fakes.separator.hold.clear()
    job = process_session(pipeline_client)
    url = f"/api/sessions/{job['session_id']}"
    # O download termina e o job espera a busca, ainda na etapa de download e sem capa.
    wait_until(lambda: _job_progress(pipeline_client, job["id"]) == (SessionState.DOWNLOADING, 100))
    assert not fakes.separator.started.is_set()
    assert pipeline_client.get(url).json()["cover"] is None

    fakes.album.release.set()

    assert fakes.separator.started.wait(10)
    session = pipeline_client.get(url).json()
    assert (session["state"], session["cover_source"]) == ("separating", "album")
    fakes.separator.hold.set()
    wait_until(lambda: job_state(pipeline_client, job["id"]) is JobState.DONE, timeout=20)
    assert pipeline_client.get(url).json()["cover_source"] == "album"


def test_album_que_nao_responde_a_tempo_deixa_a_thumb_e_nao_troca_depois(
    pipeline_client: TestClient, fakes: PipelineFakes, tmp_path: Path
) -> None:
    _album_found(fakes, tmp_path)
    fakes.album.release.clear()  # a busca não responde dentro do orçamento
    fakes.separator.hold.clear()
    job = process_session(pipeline_client)
    url = f"/api/sessions/{job['session_id']}"
    assert fakes.separator.started.wait(10)
    assert pipeline_client.get(url).json()["cover_source"] == "thumb"

    # A resposta chega no meio da separação: a capa não troca mais.
    fakes.album.release.set()
    time.sleep(0.5)
    assert pipeline_client.get(url).json()["cover_source"] == "thumb"
    fakes.separator.hold.set()

    wait_until(lambda: job_state(pipeline_client, job["id"]) is JobState.DONE, timeout=20)
    session = pipeline_client.get(url).json()
    assert session["cover_source"] == "thumb"
    assert session_row(pipeline_client, session["id"]).cover_album is None


def test_busca_do_album_comeca_antes_do_download_terminar(
    pipeline_client: TestClient, fakes: PipelineFakes
) -> None:
    fakes.album.release.clear()
    fakes.downloader.hold.clear()
    job = process_session(pipeline_client, artist="Genesis", title="Invisible Touch")

    # O yt-dlp ainda não terminou e a busca já saiu.
    wait_until(lambda: fakes.album.searches == [("Genesis", "Invisible Touch")])
    assert job_row(pipeline_client, job["id"]).stage is SessionState.DOWNLOADING

    fakes.downloader.hold.set()
    fakes.album.release.set()
    wait_until(lambda: job_state(pipeline_client, job["id"]) is JobState.DONE, timeout=20)


def test_os_100_do_download_saem_antes_da_espera_pela_capa(
    pipeline_client: TestClient, fakes: PipelineFakes
) -> None:
    fakes.album.release.clear()
    fakes.separator.hold.clear()
    job = process_session(pipeline_client)

    # O downloader só avisou 50%; os 100% são do handler, antes de a capa responder.
    wait_until(lambda: _job_progress(pipeline_client, job["id"]) == (SessionState.DOWNLOADING, 100))
    assert not fakes.album.release.is_set()

    fakes.album.release.set()
    fakes.separator.hold.set()
    wait_until(lambda: job_state(pipeline_client, job["id"]) is JobState.DONE, timeout=20)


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


# --- peaks do áudio baixado e stems gravados (ADR 0026) ---------------------------


def test_peaks_do_audio_baixado_existem_durante_a_separacao(
    pipeline_client: TestClient, fakes: PipelineFakes
) -> None:
    fakes.separator.hold.clear()
    job = process_session(pipeline_client)
    assert fakes.separator.started.wait(10)
    session_id = uuid.UUID(str(job["session_id"]))

    response = pipeline_client.get(f"/api/sessions/{session_id}/peaks/source.json")

    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-cache"
    body = response.json()
    assert body["duration_s"] == SECONDS
    assert len(body["peaks"]) == 1600
    assert all(0 <= p <= 1 for p in body["peaks"])
    path = storage_of(pipeline_client).resolve(Storage.source_peaks(session_id))
    assert path.relative_to(storage_of(pipeline_client).root).as_posix() == (
        f"sessions/{session_id}/raw/source.peaks.json"
    )
    fakes.separator.hold.set()
    wait_until(lambda: job_state(pipeline_client, job["id"]) is JobState.DONE, timeout=20)


def test_peaks_do_audio_baixado_somem_com_o_raw_ao_fim(
    pipeline_client: TestClient, fakes: PipelineFakes
) -> None:
    session = ready_session(pipeline_client)

    response = pipeline_client.get(f"/api/sessions/{session['id']}/peaks/source.json")

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "source_peaks_not_found"


def test_falha_nos_peaks_de_origem_nao_falha_o_job(
    pipeline_client: TestClient, fakes: PipelineFakes, monkeypatch: pytest.MonkeyPatch
) -> None:
    original = Ffmpeg.compute_peaks

    def compute_peaks(self: Ffmpeg, src: Path, **kwargs: Any) -> Peaks:
        if src.name.startswith("source"):
            raise AppError("ffmpeg_failed", "Falha ao processar o áudio (ffmpeg).", 500)
        return original(self, src, **kwargs)

    monkeypatch.setattr(Ffmpeg, "compute_peaks", compute_peaks)
    fakes.separator.hold.clear()
    job = process_session(pipeline_client)
    assert fakes.separator.started.wait(10)
    during = pipeline_client.get(f"/api/sessions/{job['session_id']}/peaks/source.json")
    fakes.separator.hold.set()
    wait_until(lambda: job_state(pipeline_client, job["id"]) is JobState.DONE, timeout=20)

    # A fita fica "sem forma" (404), mas o job segue e os stems saem normais.
    assert during.status_code == 404
    session = pipeline_client.get(f"/api/sessions/{job['session_id']}").json()
    assert session["state"] == "ready"
    assert (
        pipeline_client.get(f"/api/sessions/{session['id']}/peaks/vocals.json").status_code == 200
    )


def test_stems_done_vai_de_0_a_4_na_ordem_dos_stems(
    pipeline_client: TestClient, fakes: PipelineFakes
) -> None:
    fakes.separator.hold.clear()
    job = process_session(pipeline_client)
    assert fakes.separator.started.wait(10)
    seen: list[int] = []
    with pipeline_client.websocket_connect("/ws") as ws:
        fakes.separator.hold.set()
        for _ in range(200):
            event = ws.receive_json()
            if event["type"] != "job.updated" or event["data"]["job"]["id"] != job["id"]:
                continue
            seen.append(event["data"]["job"]["stems_done"])
            if event["data"]["job"]["state"] == "done":
                break

    # Um evento por stem gravado, sem pular nem voltar.
    distinct = [n for i, n in enumerate(seen) if i == 0 or n != seen[i - 1]]
    assert distinct == [0, 1, 2, 3, 4]
    assert _job_out(pipeline_client, job["id"])["stems_done"] == 4
    assert job_row(pipeline_client, job["id"]).stems_done == 4
    assert STEMS[0].value == "vocals"  # a ordem é a de STEMS: voz, bateria, baixo, outros


def test_stems_done_zera_ao_reprocessar(pipeline_client: TestClient, fakes: PipelineFakes) -> None:
    session = ready_session(pipeline_client)
    fakes.separator.hold.clear()

    job = pipeline_client.post(f"/api/sessions/{session['id']}/reprocess").json()

    assert job["stems_done"] == 0
    assert fakes.separator.started.wait(10)
    assert _job_out(pipeline_client, job["id"])["stems_done"] == 0
    fakes.separator.hold.set()
    wait_until(lambda: job_state(pipeline_client, job["id"]) is JobState.DONE, timeout=20)


# --- original guardado (#153) ---------------------------------------------------------


def _reprocess(client: TestClient, session_id: object) -> dict[str, Any]:
    job: dict[str, Any] = client.post(f"/api/sessions/{session_id}/reprocess").json()
    wait_until(lambda: job_state(client, job["id"]) not in _ACTIVE, timeout=20)
    return job


_ACTIVE = (JobState.QUEUED, JobState.RUNNING)


def _fail_separation(fakes: PipelineFakes, monkeypatch: pytest.MonkeyPatch) -> None:
    def broken(*args: object, **kwargs: object) -> None:
        raise AppError("separation_failed", "A separação falhou.")

    monkeypatch.setattr(fakes.separator, "separate", broken)


def test_guarda_o_original_e_o_banco_aponta_para_ele(
    pipeline_client: TestClient, fakes: PipelineFakes
) -> None:
    session = ready_session(pipeline_client)
    session_id = uuid.UUID(str(session["id"]))
    storage = storage_of(pipeline_client)

    rel = session_row(pipeline_client, session_id).source_audio
    assert rel == f"sessions/{session_id}/source/source.wav"
    assert rel == Storage.source_audio(session_id, "wav")
    assert storage.resolve(rel).is_file()
    # O raw/ continua temporário; o áudio saiu dele para o source/.
    assert not storage.resolve(Storage.raw_dir(session_id)).exists()


def test_reprocessar_com_original_nao_baixa_e_mantem_a_capa(
    pipeline_client: TestClient, fakes: PipelineFakes
) -> None:
    session = ready_session(pipeline_client)
    before = session_row(pipeline_client, session["id"])
    assert before.cover_source is CoverSource.THUMB
    downloads = len(fakes.downloader.urls)

    job = _reprocess(pipeline_client, session["id"])

    assert job_state(pipeline_client, job["id"]) is JobState.DONE
    assert len(fakes.downloader.urls) == downloads
    # O "baixando" que não baixou não entra no ETA dos próximos downloads.
    durations = job_row(pipeline_client, job["id"]).stage_durations or {}
    assert "downloading" not in durations
    assert "separating" in durations
    after = session_row(pipeline_client, session["id"])
    assert after.source_audio == before.source_audio
    assert storage_of(pipeline_client).resolve(str(after.source_audio)).is_file()
    assert sorted(after.stems or {}) == sorted(s.value for s in STEMS)
    # Sem download não há thumb: a capa que veio dela fica, e não vira a gerada.
    assert (after.cover, after.cover_source) == (before.cover, CoverSource.THUMB)


def test_reprocessar_sessao_sem_original_baixa_e_guarda(
    pipeline_client: TestClient, fakes: PipelineFakes
) -> None:
    session = ready_session(pipeline_client)
    session_id = uuid.UUID(str(session["id"]))
    storage = storage_of(pipeline_client)
    # Como uma música de antes da #153: sem original no banco nem no disco.
    with open_db(pipeline_client) as db:
        row = db.get(SessionModel, session_id)
        assert row is not None
        row.source_audio = None
        db.commit()
    shutil.rmtree(storage.resolve(Storage.source_dir(session_id)))
    downloads = len(fakes.downloader.urls)

    job = _reprocess(pipeline_client, session_id)

    assert job_state(pipeline_client, job["id"]) is JobState.DONE
    assert len(fakes.downloader.urls) == downloads + 1
    rel = session_row(pipeline_client, session_id).source_audio
    assert rel == Storage.source_audio(session_id, "wav")
    assert storage.resolve(rel).is_file()


def test_reprocessar_com_original_sumido_do_disco_baixa_de_novo(
    pipeline_client: TestClient, fakes: PipelineFakes
) -> None:
    session = ready_session(pipeline_client)
    storage = storage_of(pipeline_client)
    rel = str(session_row(pipeline_client, session["id"]).source_audio)
    storage.resolve(rel).unlink()
    downloads = len(fakes.downloader.urls)

    job = _reprocess(pipeline_client, session["id"])

    assert job_state(pipeline_client, job["id"]) is JobState.DONE
    assert len(fakes.downloader.urls) == downloads + 1
    assert storage.resolve(rel).is_file()


def test_falha_na_separacao_mantem_o_original(
    pipeline_client: TestClient, fakes: PipelineFakes, monkeypatch: pytest.MonkeyPatch
) -> None:
    _fail_separation(fakes, monkeypatch)

    job = process_session(pipeline_client)
    wait_until(lambda: job_state(pipeline_client, job["id"]) is JobState.FAILED, timeout=20)

    session = session_row(pipeline_client, job["session_id"])
    assert session.source_audio == Storage.source_audio(session.id, "wav")
    assert storage_of(pipeline_client).resolve(session.source_audio).is_file()
    # "Tentar de novo" separa do original, sem baixar.
    monkeypatch.undo()
    downloads = len(fakes.downloader.urls)
    retry = _reprocess(pipeline_client, session.id)
    assert job_state(pipeline_client, retry["id"]) is JobState.DONE
    assert len(fakes.downloader.urls) == downloads


def test_excluir_a_sessao_apaga_o_original(
    pipeline_client: TestClient, fakes: PipelineFakes
) -> None:
    session = ready_session(pipeline_client)
    session_id = uuid.UUID(str(session["id"]))
    source = storage_of(pipeline_client).resolve(Storage.source_dir(session_id))
    assert source.is_dir()

    assert pipeline_client.delete(f"/api/sessions/{session_id}").status_code == 204

    assert not source.exists()


def test_trocar_o_video_apaga_o_original_do_antigo(
    pipeline_client: TestClient, fakes: PipelineFakes, monkeypatch: pytest.MonkeyPatch
) -> None:
    session = ready_session(pipeline_client)
    session_id = uuid.UUID(str(session["id"]))
    _fail_separation(fakes, monkeypatch)
    _reprocess(pipeline_client, session_id)
    assert session_row(pipeline_client, session_id).state is SessionState.FAILED
    monkeypatch.undo()
    storage = storage_of(pipeline_client)
    old = storage.resolve(Storage.source_audio(session_id, "webm"))
    old.write_bytes(b"audio do video antigo")
    new_url = "https://www.youtube.com/watch?v=novo456"
    downloads = len(fakes.downloader.urls)

    response = pipeline_client.post(
        f"/api/sessions/{session_id}/source",
        json={
            "source_url": new_url,
            "source_title": "Outro vídeo",
            "source_channel": None,
            "thumbnail_url": None,
            "duration_s": 2.0,
            "artist": "Queen",
            "title": "Outra",
        },
    )
    assert response.status_code == 201, response.text
    wait_until(lambda: job_state(pipeline_client, response.json()["id"]) is JobState.DONE)

    # O vídeo novo foi baixado (não se separou do original do antigo) e o antigo saiu.
    assert fakes.downloader.urls[downloads:] == [new_url]
    assert not old.exists()
    rel = session_row(pipeline_client, session_id).source_audio
    assert rel == Storage.source_audio(session_id, "wav")
    assert storage.resolve(rel).is_file()
