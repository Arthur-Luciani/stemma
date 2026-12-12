"""Andamento na API (#212): medido no processamento, medido sob demanda e informado à mão."""

import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import update

from app.db.models import SessionModel
from app.domain.enums import JobState, SessionState, TempoStatus
from app.storage import Storage
from tests.audio_fixtures import needs_ffmpeg
from tests.conftest import create_session, job_state, open_db, session_row
from tests.fakes import wait_until
from tests.pipeline_fakes import PipelineFakes, fakes, pipeline_client, ready_session
from tests.tempo_fixtures import drums, write_wav

__all__ = ["fakes", "pipeline_client"]

pytestmark = needs_ffmpeg


def _forget_tempo(client: TestClient, session_id: str) -> None:
    """Deixa a música como as de antes da #212: nunca medida."""
    with open_db(client) as db:
        db.execute(
            update(SessionModel)
            .where(SessionModel.id == uuid.UUID(session_id))
            .values(bpm=None, bpm_status=None)
        )
        db.commit()


def _drums_stem(client: TestClient, session_id: str, bpm: float) -> None:
    storage: Storage = client.app.state.storage  # type: ignore[attr-defined]
    rel = Storage.stem_audio(uuid.UUID(session_id), "drums", "webm")
    # O ffmpeg reconhece o formato pelo conteúdo: um WAV no lugar do WebM serve ao teste.
    write_wav(storage.resolve(rel), drums(30.0, lambda _t: bpm))


def test_o_processamento_mede_e_sem_batida_fica_como_nao_consegui(
    pipeline_client: TestClient,
) -> None:
    # Os stems falsos são senos: a análise roda e não acha batida.
    session = ready_session(pipeline_client)
    assert session["bpm_status"] == "none"
    assert session["bpm"] is None


def test_musica_antiga_e_medida_na_primeira_vez_e_guardada(pipeline_client: TestClient) -> None:
    session_id = str(ready_session(pipeline_client)["id"])
    _forget_tempo(pipeline_client, session_id)
    assert pipeline_client.get(f"/api/sessions/{session_id}").json()["bpm_status"] is None
    _drums_stem(pipeline_client, session_id, 120.0)

    body = pipeline_client.post(f"/api/sessions/{session_id}/tempo/measure").json()

    assert body["bpm_status"] == "high"
    assert body["bpm"] == pytest.approx(120, abs=1.0)
    row = session_row(pipeline_client, session_id)
    assert row.bpm_status is TempoStatus.HIGH

    # Já medida: não mede de novo (o arquivo mudou, o resultado fica).
    _drums_stem(pipeline_client, session_id, 90.0)
    again = pipeline_client.post(f"/api/sessions/{session_id}/tempo/measure").json()
    assert again["bpm"] == body["bpm"]


def test_informar_o_bpm_vale_sobre_a_deteccao(pipeline_client: TestClient) -> None:
    session_id = str(ready_session(pipeline_client)["id"])

    response = pipeline_client.put(f"/api/sessions/{session_id}/tempo", json={"bpm": 87.46})

    assert response.status_code == 200
    assert response.json()["bpm"] == 87.5
    assert response.json()["bpm_status"] == "manual"
    # A medição sob demanda não troca o que o usuário informou.
    again = pipeline_client.post(f"/api/sessions/{session_id}/tempo/measure").json()
    assert again["bpm"] == 87.5


@pytest.mark.parametrize("bpm", [0, 12, 301, -5])
def test_bpm_fora_da_faixa_e_recusado(pipeline_client: TestClient, bpm: float) -> None:
    session_id = str(ready_session(pipeline_client)["id"])
    response = pipeline_client.put(f"/api/sessions/{session_id}/tempo", json={"bpm": bpm})
    assert response.status_code == 422


def test_reprocessar_nao_troca_o_bpm_informado(
    pipeline_client: TestClient, fakes: PipelineFakes
) -> None:
    session_id = str(ready_session(pipeline_client)["id"])
    pipeline_client.put(f"/api/sessions/{session_id}/tempo", json={"bpm": 100})

    job = pipeline_client.post(f"/api/sessions/{session_id}/reprocess").json()
    wait_until(lambda: job_state(pipeline_client, job["id"]) is JobState.DONE, timeout=20)

    body = pipeline_client.get(f"/api/sessions/{session_id}").json()
    assert (body["bpm"], body["bpm_status"]) == (100.0, "manual")


def test_reprocessar_mede_de_novo_o_que_nao_e_manual(pipeline_client: TestClient) -> None:
    session_id = str(ready_session(pipeline_client)["id"])
    with open_db(pipeline_client) as db:
        db.execute(
            update(SessionModel)
            .where(SessionModel.id == uuid.UUID(session_id))
            .values(bpm=77.0, bpm_status=TempoStatus.MEDIUM)
        )
        db.commit()

    job = pipeline_client.post(f"/api/sessions/{session_id}/reprocess").json()
    wait_until(lambda: job_state(pipeline_client, job["id"]) is JobState.DONE, timeout=20)

    body = pipeline_client.get(f"/api/sessions/{session_id}").json()
    assert (body["bpm"], body["bpm_status"]) == (None, "none")


def test_medir_antes_de_ficar_pronta_e_conflito(client: TestClient) -> None:
    session_id = str(create_session(client)["id"])
    response = client.post(f"/api/sessions/{session_id}/tempo/measure")
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "session_not_ready"


def test_medir_sem_os_arquivos_no_pc_e_conflito(pipeline_client: TestClient) -> None:
    session_id = str(ready_session(pipeline_client)["id"])
    _forget_tempo(pipeline_client, session_id)
    storage: Storage = pipeline_client.app.state.storage  # type: ignore[attr-defined]
    storage.resolve(Storage.stem_audio(uuid.UUID(session_id), "drums", "webm")).unlink()

    response = pipeline_client.post(f"/api/sessions/{session_id}/tempo/measure")

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "stems_missing"


def test_sessao_que_nao_existe(client: TestClient) -> None:
    assert client.post(f"/api/sessions/{uuid.uuid4()}/tempo/measure").status_code == 404
    assert client.put(f"/api/sessions/{uuid.uuid4()}/tempo", json={"bpm": 90}).status_code == 404


def test_estado_pronto_e_o_que_libera_medir(client: TestClient) -> None:
    # Sanidade do enum: a sessão sem stems não passa nem pronta.
    session_id = str(create_session(client)["id"])
    with open_db(client) as db:
        db.execute(
            update(SessionModel)
            .where(SessionModel.id == uuid.UUID(session_id))
            .values(state=SessionState.READY, stems={})
        )
        db.commit()
    assert client.post(f"/api/sessions/{session_id}/tempo/measure").status_code == 409


def test_a_medicao_guarda_as_batidas_e_a_rota_as_devolve(pipeline_client: TestClient) -> None:
    session_id = str(ready_session(pipeline_client)["id"])
    _forget_tempo(pipeline_client, session_id)
    _drums_stem(pipeline_client, session_id, 120.0)

    body = pipeline_client.post(f"/api/sessions/{session_id}/tempo/measure").json()

    assert body["has_beats"] is True
    assert "beats" not in body  # a lista não vai na música (a Biblioteca lista todas)
    beats = pipeline_client.get(f"/api/sessions/{session_id}/beats").json()
    assert beats["phase"] in range(4)
    assert beats["times"] == sorted(beats["times"])
    assert beats["times"][1] - beats["times"][0] == pytest.approx(0.5, abs=0.04)


def test_sem_batidas_a_rota_responde_404(pipeline_client: TestClient) -> None:
    # Os stems falsos são senos: não há batida clara.
    session = ready_session(pipeline_client)
    assert session["has_beats"] is False

    response = pipeline_client.get(f"/api/sessions/{session['id']}/beats")

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "beats_not_found"


def test_musica_medida_antes_do_clique_ganha_as_batidas_ao_abrir_o_treino(
    pipeline_client: TestClient,
) -> None:
    session_id = str(ready_session(pipeline_client)["id"])
    # O BPM já estava guardado (#212); as batidas nunca foram achadas.
    with open_db(pipeline_client) as db:
        db.execute(
            update(SessionModel)
            .where(SessionModel.id == uuid.UUID(session_id))
            .values(bpm=120.0, bpm_status=TempoStatus.HIGH, has_beats=None, beats=None)
        )
        db.commit()
    _drums_stem(pipeline_client, session_id, 120.0)

    body = pipeline_client.post(f"/api/sessions/{session_id}/tempo/measure").json()

    assert (body["bpm"], body["bpm_status"], body["has_beats"]) == (120.0, "high", True)


def test_informar_o_bpm_refaz_as_batidas_no_novo_andamento(pipeline_client: TestClient) -> None:
    session_id = str(ready_session(pipeline_client)["id"])
    _drums_stem(pipeline_client, session_id, 170.0)
    first = pipeline_client.put(f"/api/sessions/{session_id}/tempo", json={"bpm": 170})
    assert first.json()["has_beats"] is True
    doubled = pipeline_client.get(f"/api/sessions/{session_id}/beats").json()["times"]

    pipeline_client.put(f"/api/sessions/{session_id}/tempo", json={"bpm": 85})

    halved = pipeline_client.get(f"/api/sessions/{session_id}/beats").json()["times"]
    assert len(halved) == pytest.approx(len(doubled) / 2, rel=0.15)


def test_beats_de_sessao_que_nao_existe(client: TestClient) -> None:
    assert client.get(f"/api/sessions/{uuid.uuid4()}/beats").status_code == 404


def _session_with_beats(client: TestClient) -> str:
    session_id = str(ready_session(client)["id"])
    _drums_stem(client, session_id, 120.0)
    body = client.put(f"/api/sessions/{session_id}/tempo", json={"bpm": 120}).json()
    assert body["has_beats"] is True
    return session_id


def test_o_tempo_1_comeca_em_zero_e_o_ajuste_persiste(pipeline_client: TestClient) -> None:
    session_id = _session_with_beats(pipeline_client)
    assert pipeline_client.get(f"/api/sessions/{session_id}").json()["downbeat_offset"] == 0
    beats_before = pipeline_client.get(f"/api/sessions/{session_id}/beats").json()

    response = pipeline_client.put(f"/api/sessions/{session_id}/downbeat", json={"offset": 3})

    assert response.status_code == 200
    assert response.json()["downbeat_offset"] == 3
    assert pipeline_client.get(f"/api/sessions/{session_id}").json()["downbeat_offset"] == 3
    assert session_row(pipeline_client, session_id).downbeat_offset == 3
    # As batidas medidas ficam como estavam: o ajuste é à parte.
    assert pipeline_client.get(f"/api/sessions/{session_id}/beats").json() == beats_before


@pytest.mark.parametrize("offset", [-1, 4, "1", 1.5])
def test_o_tempo_1_so_aceita_0_a_3(pipeline_client: TestClient, offset: object) -> None:
    session_id = _session_with_beats(pipeline_client)
    response = pipeline_client.put(f"/api/sessions/{session_id}/downbeat", json={"offset": offset})
    assert response.status_code == 422


def test_o_tempo_1_sem_batidas_e_404(pipeline_client: TestClient) -> None:
    session = ready_session(pipeline_client)  # stems falsos: sem batidas
    response = pipeline_client.put(f"/api/sessions/{session['id']}/downbeat", json={"offset": 1})
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "beats_not_found"
    assert (
        pipeline_client.put(
            f"/api/sessions/{uuid.uuid4()}/downbeat", json={"offset": 1}
        ).status_code
        == 404
    )


def test_informar_o_bpm_zera_o_ajuste_do_tempo_1(pipeline_client: TestClient) -> None:
    session_id = _session_with_beats(pipeline_client)
    pipeline_client.put(f"/api/sessions/{session_id}/downbeat", json={"offset": 2})

    body = pipeline_client.put(f"/api/sessions/{session_id}/tempo", json={"bpm": 120}).json()

    assert body["downbeat_offset"] == 0
