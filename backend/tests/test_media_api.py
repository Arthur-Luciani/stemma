import base64
import uuid

from fastapi.testclient import TestClient

from tests.audio_fixtures import needs_ffmpeg
from tests.conftest import create_session
from tests.pipeline_fakes import SECONDS, fakes, make_legacy_mp3, pipeline_client, ready_session

__all__ = ["fakes", "pipeline_client"]

pytestmark = needs_ffmpeg


def assert_serves_with_range(client: TestClient, url: str, media_type: str) -> bytes:
    full = client.get(url)
    partial = client.get(url, headers={"Range": "bytes=0-1023"})

    assert full.status_code == 200
    assert full.headers["content-type"] == media_type
    assert full.headers["accept-ranges"] == "bytes"
    assert full.headers["cache-control"] == "no-cache"
    assert partial.status_code == 206
    assert len(partial.content) == 1024
    assert partial.headers["content-range"] == f"bytes 0-1023/{len(full.content)}"
    assert partial.content == full.content[:1024]
    return full.content


def test_serve_stem_em_opus_com_range(pipeline_client: TestClient) -> None:
    session = ready_session(pipeline_client)

    content = assert_serves_with_range(
        pipeline_client, f"/api/sessions/{session['id']}/stems/vocals", "audio/webm"
    )

    assert content[:4] == b"\x1aE\xdf\xa3"  # EBML (WebM)


def test_stem_de_musica_antiga_continua_em_mp3(pipeline_client: TestClient) -> None:
    """Músicas de antes da #167 não são convertidas: a mesma rota serve o MP3 delas."""
    session = ready_session(pipeline_client)
    make_legacy_mp3(pipeline_client, session["id"])

    content = assert_serves_with_range(
        pipeline_client, f"/api/sessions/{session['id']}/stems/drums", "audio/mpeg"
    )

    assert content[:3] == b"ID3" or content[0] == 0xFF  # cabeçalho ID3 ou quadro MP3


def test_url_antiga_com_mp3_ainda_serve(pipeline_client: TestClient) -> None:
    """Uma aba aberta com o app de antes da #167 ainda pede `{stem}.mp3`."""
    session = ready_session(pipeline_client)

    response = pipeline_client.get(f"/api/sessions/{session['id']}/stems/vocals.mp3")

    assert response.status_code == 200
    assert response.headers["content-type"] == "audio/webm"


def test_serve_peaks(pipeline_client: TestClient) -> None:
    session = ready_session(pipeline_client)

    response = pipeline_client.get(f"/api/sessions/{session['id']}/peaks/drums.json")

    assert response.status_code == 200
    body = response.json()
    assert body["duration_s"] == SECONDS
    assert all(0 <= p <= 1 for p in body["peaks"])


def test_stem_de_sessao_nao_pronta(pipeline_client: TestClient) -> None:
    session = create_session(pipeline_client)

    for url in (
        f"/api/sessions/{session['id']}/stems/vocals",
        f"/api/sessions/{session['id']}/peaks/vocals.json",
    ):
        response = pipeline_client.get(url)
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "stem_not_found"


def test_stem_invalido_e_sessao_inexistente(pipeline_client: TestClient) -> None:
    invalid = pipeline_client.get(f"/api/sessions/{uuid.uuid4()}/stems/piano")
    missing = pipeline_client.get(f"/api/sessions/{uuid.uuid4()}/stems/vocals")

    assert invalid.status_code == 422
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "session_not_found"


def test_serve_painel_da_capa(pipeline_client: TestClient) -> None:
    session = ready_session(pipeline_client)

    response = pipeline_client.get(f"/api/sessions/{session['id']}/cover.json")

    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-cache"
    body = response.json()
    assert (body["cols"], body["rows"]) == (60, 34)  # thumb larga
    assert len(base64.b64decode(body["rgb"])) == 60 * 34 * 3


def test_painel_da_capa_inexistente(pipeline_client: TestClient) -> None:
    session = create_session(pipeline_client)

    no_cover = pipeline_client.get(f"/api/sessions/{session['id']}/cover.json")
    missing = pipeline_client.get(f"/api/sessions/{uuid.uuid4()}/cover.json")

    assert no_cover.status_code == 404
    assert no_cover.json()["error"]["code"] == "cover_not_found"
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "session_not_found"


def test_peaks_de_origem_de_sessao_sem_arquivo(pipeline_client: TestClient) -> None:
    session = create_session(pipeline_client)

    no_file = pipeline_client.get(f"/api/sessions/{session['id']}/peaks/source.json")
    missing = pipeline_client.get(f"/api/sessions/{uuid.uuid4()}/peaks/source.json")

    assert no_file.status_code == 404
    assert no_file.json()["error"]["code"] == "source_peaks_not_found"
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "session_not_found"


def test_rota_dos_peaks_de_origem_nao_atrapalha_a_dos_stems(pipeline_client: TestClient) -> None:
    session = ready_session(pipeline_client)

    stem = pipeline_client.get(f"/api/sessions/{session['id']}/peaks/vocals.json")
    invalid = pipeline_client.get(f"/api/sessions/{session['id']}/peaks/piano.json")

    assert stem.status_code == 200
    assert invalid.status_code == 422
