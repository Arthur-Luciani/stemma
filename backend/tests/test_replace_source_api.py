"""Escolher outro vídeo (#82): `POST /api/sessions/{id}/source` numa sessão que falhou."""

import uuid
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.db.models import (
    ExportModel,
    MixStateModel,
    SectionModel,
    SessionEventModel,
    SessionModel,
)
from app.domain.enums import CoverSource, JobState, SessionState
from app.storage import Storage
from tests.conftest import (
    add_export,
    create_session,
    job_state,
    make_session_payload,
    open_db,
    process_session,
    session_row,
)
from tests.fakes import ControlledHandler, wait_until

MISSING = "00000000-0000-0000-0000-000000000000"

NEW_VIDEO = {
    "source_url": "https://www.youtube.com/watch?v=novo456",
    "source_title": "Queen - Bohemian Rhapsody (Remastered 2011)",
    "source_channel": "Queen - Topic",
    "thumbnail_url": "https://i.ytimg.com/vi/novo456/hqdefault.jpg",
    "duration_s": 355.0,
    "artist": "Queen",
    "title": "Bohemian Rhapsody (remaster)",
}


def _failed_session(client: TestClient, handler: ControlledHandler) -> dict[str, object]:
    """Sessão que passou pela fila e falhou no download."""
    job = process_session(client)
    handler.next_started()
    handler.fail(RuntimeError("vídeo bloqueado"))
    wait_until(lambda: job_state(client, job["id"]) is JobState.FAILED)
    session: dict[str, object] = client.get(f"/api/sessions/{job['session_id']}").json()
    assert session["state"] == "failed"
    return session


def _finish(client: TestClient, handler: ControlledHandler, job: dict[str, object]) -> None:
    handler.next_started()
    handler.finish()
    wait_until(lambda: job_state(client, job["id"]) is JobState.DONE)


def test_troca_o_video_e_poe_na_fila_sem_duplicar(
    queue_client: TestClient, handler: ControlledHandler, migrated_storage: Path
) -> None:
    session = _failed_session(queue_client, handler)
    session_id = uuid.UUID(str(session["id"]))
    # Restos do vídeo antigo: capa, trechos, mix e um export (de quando estava pronta).
    with open_db(queue_client) as db:
        row = db.get(SessionModel, session_id)
        assert row is not None
        row.cover = "Y292ZXI="
        row.cover_source = CoverSource.UPLOAD
        row.cover_manual = True
        row.cover_seed = 12
        row.cover_album = {"release_group": "rg", "releases": []}
        db.add(SectionModel(session_id=session_id, name="Refrão", start_s=10, end_s=20))
        db.add(MixStateModel(session_id=session_id, stems={}))
        db.commit()
    panel = migrated_storage / Storage.cover_panel(session_id)
    panel.parent.mkdir(parents=True, exist_ok=True)
    panel.write_text("{}", encoding="utf-8")
    auto = migrated_storage / Storage.cover_auto(session_id)
    auto.write_text("{}", encoding="utf-8")
    export = add_export(queue_client, migrated_storage, session_id, age_min=5)
    total_before = queue_client.get("/api/sessions").json()["total"]

    response = queue_client.post(f"/api/sessions/{session_id}/source", json=NEW_VIDEO)

    assert response.status_code == 201, response.text
    job = response.json()
    assert job["kind"] == "process"
    assert job["session_id"] == str(session_id)
    assert job["state"] in ("queued", "running")
    after = queue_client.get(f"/api/sessions/{session_id}").json()
    assert after["code"] == session["code"]
    assert after["source_url"] == NEW_VIDEO["source_url"]
    assert after["source_title"] == NEW_VIDEO["source_title"]
    assert after["source_channel"] == NEW_VIDEO["source_channel"]
    assert after["thumbnail_url"] == NEW_VIDEO["thumbnail_url"]
    assert after["duration_s"] == NEW_VIDEO["duration_s"]
    assert after["title"] == NEW_VIDEO["title"]
    assert after["cover"] is None
    # A capa do vídeo antigo sai inteira, até a escolhida à mão e a busca do álbum.
    assert (after["cover_source"], after["cover_manual"], after["cover_seed"]) == (
        None,
        False,
        None,
    )
    assert session_row(queue_client, session_id).cover_album is None
    assert not auto.exists()
    assert after["error_message"] is None
    assert after["state"] in ("queued", "downloading")
    # A busca acha pelo título novo; a música continua uma só.
    found = queue_client.get("/api/sessions", params={"q": "remaster"}).json()
    assert [item["id"] for item in found["items"]] == [str(session_id)]
    assert queue_client.get("/api/sessions").json()["total"] == total_before
    with open_db(queue_client) as db:
        for model in (SectionModel, MixStateModel, ExportModel):
            count = db.scalar(
                select(func.count()).select_from(model).where(model.session_id == session_id)
            )
            assert count == 0, model
        event = db.scalars(
            select(SessionEventModel).where(
                SessionEventModel.session_id == session_id,
                SessionEventModel.type == "source_replaced",
            )
        ).one()
    assert event.payload["before"]["source_url"] == "https://www.youtube.com/watch?v=abc123"
    assert event.payload["after"]["source_url"] == NEW_VIDEO["source_url"]
    assert not panel.exists()
    assert export.path is not None
    assert not (migrated_storage / export.path).exists()
    # O runner baixa o vídeo novo.
    assert handler.next_started() == NEW_VIDEO["title"]
    handler.finish()
    wait_until(lambda: job_state(queue_client, job["id"]) is JobState.DONE)


@pytest.mark.parametrize("state", [SessionState.READY, SessionState.DRAFT])
def test_recusa_sessao_que_nao_falhou(client: TestClient, state: SessionState) -> None:
    session = create_session(client)
    with open_db(client) as db:
        row = db.get(SessionModel, uuid.UUID(str(session["id"])))
        assert row is not None
        row.state = state
        db.commit()

    response = client.post(f"/api/sessions/{session['id']}/source", json=NEW_VIDEO)

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "session_not_failed"
    assert session_row(client, session["id"]).source_url == make_session_payload()["source_url"]


def test_recusa_com_job_ativo(queue_client: TestClient, handler: ControlledHandler) -> None:
    job = process_session(queue_client)

    response = queue_client.post(f"/api/sessions/{job['session_id']}/source", json=NEW_VIDEO)

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "session_busy"
    _finish(queue_client, handler, job)


def test_404_e_entrada_invalida(queue_client: TestClient, handler: ControlledHandler) -> None:
    missing = queue_client.post(f"/api/sessions/{MISSING}/source", json=NEW_VIDEO)
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "session_not_found"

    session = _failed_session(queue_client, handler)
    for body in (
        {**NEW_VIDEO, "source_url": "não é link"},
        {**NEW_VIDEO, "title": "  "},
        {**NEW_VIDEO, "extra": 1},
    ):
        response = queue_client.post(f"/api/sessions/{session['id']}/source", json=body)
        assert response.status_code == 422, body
    # Nada mudou.
    assert session_row(queue_client, session["id"]).state is SessionState.FAILED
