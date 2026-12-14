"""Trocar capa (ADR 0025): opções, prévia gerada, upload e escolha, sem rede."""

import base64
import json
import uuid
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.pipeline.album import NOT_FOUND, AlbumRelease, AlbumSearch
from app.storage import Storage
from tests.audio_fixtures import color_png, needs_ffmpeg
from tests.conftest import job_state, open_db, process_session, session_row
from tests.fakes import wait_until
from tests.pipeline_fakes import PipelineFakes, fakes, pipeline_client, ready_session

__all__ = ["fakes", "pipeline_client"]

pytestmark = needs_ffmpeg


class FakeAlbumSource:
    def __init__(self, image: bytes) -> None:
        self.result: AlbumSearch | None = AlbumSearch(
            "rg", (AlbumRelease("rel-1986", "1986 · GB"), AlbumRelease("rel-2007", "2007"))
        )
        self.image: bytes | None = image
        self.searches = 0

    def search(self, artist: str, title: str) -> AlbumSearch | None:
        self.searches += 1
        return self.result

    def front(self, release_id: str) -> bytes | None:
        return self.image


class FakeFrames:
    def __init__(self, image: bytes) -> None:
        self.image: bytes | None = image
        self.asked: list[tuple[str, str]] = []

    def frame(self, source_url: str, which: str) -> bytes | None:
        self.asked.append((source_url, which))
        return self.image


Remote = tuple[FakeAlbumSource, FakeFrames]


@pytest.fixture
def images(tmp_path: Path) -> dict[str, bytes]:
    return {
        "album": color_png(tmp_path / "a.png", color="0xD0602F", size="250x250").read_bytes(),
        "frame": color_png(tmp_path / "f.png", color="0x1F9373", size="480x360").read_bytes(),
        "upload": color_png(tmp_path / "u.png", color="0x9C5AA5", size="900x600").read_bytes(),
    }


@pytest.fixture
def remote(pipeline_client: TestClient, images: dict[str, bytes]) -> Remote:
    album, frames = FakeAlbumSource(images["album"]), FakeFrames(images["frame"])
    pipeline_client.app.state.album_covers = album  # type: ignore[attr-defined]
    pipeline_client.app.state.video_frames = frames  # type: ignore[attr-defined]
    return album, frames


def storage_of(client: TestClient) -> Storage:
    storage: Storage = client.app.state.storage  # type: ignore[attr-defined]
    return storage


def _forget_album(client: TestClient, session_id: object) -> None:
    """Como uma música de antes da #81: nunca buscou o álbum."""
    with open_db(client) as db:
        row = db.get(type(session_row(client, session_id)), uuid.UUID(str(session_id)))
        assert row is not None
        row.cover_album = None
        db.commit()


def test_opcoes_buscam_o_album_uma_vez_e_trazem_os_quadros(
    pipeline_client: TestClient, remote: Remote
) -> None:
    album, frames = remote
    session = ready_session(pipeline_client)
    _forget_album(pipeline_client, session["id"])
    url = f"/api/sessions/{session['id']}/cover/options"

    body = pipeline_client.get(url).json()

    assert album.searches == 1
    assert [o["key"] for o in body["album"]] == ["album:rel-1986", "album:rel-2007"]
    assert [o["label"] for o in body["frames"]] == ["Início", "Meio", "Fim"]
    assert {w for _, w in frames.asked} == {"1", "2", "3"}
    assert body["auto"]["key"] == "auto" and body["auto_source"] == "thumb"
    assert body["current"] == {"source": "thumb", "manual": False, "seed": None, "style": None}
    assert body["generated_available"] is True
    assert len(base64.b64decode(body["album"][0]["icon"])) == 16 * 16 * 3
    assert body["album"][0]["panel"]["cols"] == 48

    # O resultado ficou salvo: não se busca de novo.
    pipeline_client.get(url)
    assert album.searches == 1
    assert session_row(pipeline_client, session["id"]).cover_album is not None


def test_opcoes_sem_rede_so_perdem_as_externas(pipeline_client: TestClient, remote: Remote) -> None:
    album, frames = remote
    album.result = None
    frames.image = None
    session = ready_session(pipeline_client)
    _forget_album(pipeline_client, session["id"])

    body = pipeline_client.get(f"/api/sessions/{session['id']}/cover/options").json()

    assert body["album"] == [] and body["frames"] == []
    assert body["auto"] is not None
    # Não deu para buscar: fica para a próxima vez.
    assert session_row(pipeline_client, session["id"]).cover_album is None


def test_album_nao_achado_nao_oferece_capas(pipeline_client: TestClient, remote: Remote) -> None:
    remote[0].result = NOT_FOUND
    session = ready_session(pipeline_client)
    _forget_album(pipeline_client, session["id"])

    body = pipeline_client.get(f"/api/sessions/{session['id']}/cover/options").json()

    assert body["album"] == []


def _set_album_cache(client: TestClient, session_id: object, cache: dict[str, object]) -> None:
    with open_db(client) as db:
        row = db.get(type(session_row(client, session_id)), uuid.UUID(str(session_id)))
        assert row is not None
        row.cover_album = cache
        db.commit()


def test_nao_achou_de_buscador_antigo_e_rebuscado_ao_abrir(
    pipeline_client: TestClient, remote: Remote
) -> None:
    album, _ = remote
    session = ready_session(pipeline_client)
    _set_album_cache(pipeline_client, session["id"], {"release_group": None, "releases": []})
    url = f"/api/sessions/{session['id']}/cover/options"

    body = pipeline_client.get(url).json()

    assert album.searches == 1
    assert [o["key"] for o in body["album"]] == ["album:rel-1986", "album:rel-2007"]
    stored = session_row(pipeline_client, session["id"]).cover_album
    assert stored is not None and len(stored["releases"]) == 2
    pipeline_client.get(url)
    assert album.searches == 1  # achou: não rebusca


def test_nao_achou_atual_so_rebusca_com_refresh(
    pipeline_client: TestClient, remote: Remote
) -> None:
    album, _ = remote
    album.result = NOT_FOUND
    session = ready_session(pipeline_client)
    _set_album_cache(pipeline_client, session["id"], NOT_FOUND.to_json())
    url = f"/api/sessions/{session['id']}/cover/options"

    assert pipeline_client.get(url).json()["album"] == []
    assert album.searches == 0  # cache atual: não busca sozinho

    album.result = AlbumSearch("rg", (AlbumRelease("rel-1986", "1986 · GB"),), 1)
    body = pipeline_client.get(url, params={"refresh": "true"}).json()

    assert album.searches == 1
    assert [o["key"] for o in body["album"]] == ["album:rel-1986"]


def test_refresh_sem_resposta_mantem_o_cache_e_a_capa_escolhida(
    pipeline_client: TestClient, remote: Remote
) -> None:
    album, _ = remote
    album.result = None  # rede fora
    session = ready_session(pipeline_client)
    _set_album_cache(pipeline_client, session["id"], NOT_FOUND.to_json())

    body = pipeline_client.get(
        f"/api/sessions/{session['id']}/cover/options", params={"refresh": "true"}
    ).json()

    assert body["album"] == []
    row = session_row(pipeline_client, session["id"])
    assert row.cover_album == NOT_FOUND.to_json()
    assert row.cover == session["cover"]


def test_musica_processando_nao_troca_capa(
    pipeline_client: TestClient, fakes: PipelineFakes, remote: Remote
) -> None:
    fakes.separator.hold.clear()
    job = process_session(pipeline_client)
    assert fakes.separator.started.wait(10)

    response = pipeline_client.get(f"/api/sessions/{job['session_id']}/cover/options")

    fakes.separator.hold.set()
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "session_busy"
    wait_until(lambda: job_state(pipeline_client, job["id"]).value == "done", timeout=20)


def test_previa_gerada_e_deterministica(pipeline_client: TestClient, remote: Remote) -> None:
    session = ready_session(pipeline_client)
    url = f"/api/sessions/{session['id']}/cover/generated"

    first = pipeline_client.get(f"{url}/4821").json()
    again = pipeline_client.get(f"{url}/4821").json()
    other = pipeline_client.get(f"{url}/317").json()

    assert first == again
    assert first["key"] == "generated:4821"
    assert first["label"].endswith("nº 4821")
    assert other["panel"]["rgb"] != first["panel"]["rgb"]
    assert pipeline_client.get(f"{url}/0").status_code == 422
    assert pipeline_client.get(f"{url}/10000").status_code == 422


def test_upload_tipo_invalido(pipeline_client: TestClient, remote: Remote) -> None:
    session = ready_session(pipeline_client)

    response = pipeline_client.post(
        f"/api/sessions/{session['id']}/cover/upload",
        content=b"GIF89a fingindo ser png",
        headers={"Content-Type": "image/png"},
    )

    assert response.status_code == 415
    assert response.json()["error"]["message"] == "Use uma imagem JPEG, PNG ou WebP."


def test_upload_grande_demais(
    pipeline_client: TestClient,
    remote: Remote,
    images: dict[str, bytes],
) -> None:
    session = ready_session(pipeline_client)
    pipeline_client.app.state.settings.cover_upload_max_bytes = 1024  # type: ignore[attr-defined]

    response = pipeline_client.post(
        f"/api/sessions/{session['id']}/cover/upload",
        content=images["upload"] + b"\0" * 2048,
        headers={"Content-Type": "image/png"},
    )

    assert response.status_code == 413


def test_upload_ilegivel(pipeline_client: TestClient, remote: Remote) -> None:
    session = ready_session(pipeline_client)

    response = pipeline_client.post(
        f"/api/sessions/{session['id']}/cover/upload",
        content=b"\xff\xd8\xff" + b"lixo" * 50,
        headers={"Content-Type": "image/jpeg"},
    )

    assert response.status_code == 422


def test_upload_reduz_no_servidor_e_vira_a_capa(
    pipeline_client: TestClient,
    remote: Remote,
    images: dict[str, bytes],
) -> None:
    session = ready_session(pipeline_client)
    sid = uuid.UUID(str(session["id"]))

    preview = pipeline_client.post(
        f"/api/sessions/{sid}/cover/upload",
        content=images["upload"],
        headers={"Content-Type": "image/png"},
    ).json()

    # Só as grades ficam: 16x16 no ícone e 48x48 no painel (900x600 → recorte quadrado).
    assert len(base64.b64decode(preview["icon"])) == 16 * 16 * 3
    assert (preview["panel"]["cols"], preview["panel"]["rows"]) == (48, 48)
    storage = storage_of(pipeline_client)
    pending = storage.resolve(Storage.cover_upload(sid))
    assert pending.is_file() and pending.stat().st_size < 20_000
    assert not list(storage.resolve(Storage.session_dir(sid)).glob("*.png"))

    chosen = pipeline_client.put(f"/api/sessions/{sid}/cover", json={"choice": "upload"}).json()

    assert chosen["cover_source"] == "upload" and chosen["cover_manual"] is True
    assert chosen["cover"] == preview["icon"]
    assert not pending.exists()
    panel = json.loads(storage.resolve(Storage.cover_panel(sid)).read_text())
    assert panel["rgb"] == preview["panel"]["rgb"]


def test_escolher_gerada_album_quadro_e_voltar_para_a_automatica(
    pipeline_client: TestClient, remote: Remote
) -> None:
    session = ready_session(pipeline_client)
    sid = str(session["id"])
    _forget_album(pipeline_client, sid)
    pipeline_client.get(f"/api/sessions/{sid}/cover/options")
    put = f"/api/sessions/{sid}/cover"

    generated = pipeline_client.put(put, json={"choice": "generated", "seed": 4821}).json()
    assert (generated["cover_source"], generated["cover_seed"]) == ("generated", 4821)
    assert generated["cover_manual"] is True
    options = pipeline_client.get(f"/api/sessions/{sid}/cover/options").json()
    assert options["current"]["style"] is not None

    album = pipeline_client.put(put, json={"choice": "album", "ref": "rel-2007"}).json()
    assert album["cover_source"] == "album" and album["cover_seed"] is None

    frame = pipeline_client.put(put, json={"choice": "frame", "ref": "2"}).json()
    assert frame["cover_source"] == "frame"

    auto = pipeline_client.put(put, json={"choice": "auto"}).json()
    assert auto["cover_source"] == "thumb" and auto["cover_manual"] is False
    assert auto["cover"] == session["cover"]


def test_escolha_invalida(pipeline_client: TestClient, remote: Remote) -> None:
    session = ready_session(pipeline_client)
    put = f"/api/sessions/{session['id']}/cover"

    assert pipeline_client.put(put, json={"choice": "album", "ref": "outro"}).status_code == 404
    assert pipeline_client.put(put, json={"choice": "frame", "ref": "9"}).status_code == 404
    assert pipeline_client.put(put, json={"choice": "generated"}).status_code == 422
    assert pipeline_client.put(put, json={"choice": "upload"}).status_code == 404


def test_capa_externa_que_nao_baixa_da_502(pipeline_client: TestClient, remote: Remote) -> None:
    remote[1].image = None
    session = ready_session(pipeline_client)

    response = pipeline_client.put(
        f"/api/sessions/{session['id']}/cover", json={"choice": "frame", "ref": "1"}
    )

    assert response.status_code == 502
    assert response.json()["error"]["code"] == "cover_fetch_failed"


def test_reprocessar_mantem_a_capa_manual(pipeline_client: TestClient, remote: Remote) -> None:
    session = ready_session(pipeline_client)
    sid = str(session["id"])
    chosen = pipeline_client.put(
        f"/api/sessions/{sid}/cover", json={"choice": "generated", "seed": 77}
    ).json()

    job = pipeline_client.post(f"/api/sessions/{sid}/reprocess").json()
    wait_until(lambda: job_state(pipeline_client, job["id"]).value == "done", timeout=20)

    again = pipeline_client.get(f"/api/sessions/{sid}").json()
    assert (again["cover_source"], again["cover_seed"]) == ("generated", 77)
    assert again["cover"] == chosen["cover"]


def test_sem_painel_a_automatica_usa_o_icone(pipeline_client: TestClient, remote: Remote) -> None:
    session = ready_session(pipeline_client)
    sid = uuid.UUID(str(session["id"]))
    storage = storage_of(pipeline_client)
    storage.resolve(Storage.cover_panel(sid)).unlink()
    storage.resolve(Storage.cover_auto(sid)).unlink()

    body = pipeline_client.get(f"/api/sessions/{sid}/cover/options").json()

    assert body["auto"]["icon"] == session["cover"]
    assert (body["auto"]["panel"]["cols"], body["auto"]["panel"]["rows"]) == (16, 16)


def test_capa_principal_do_disco_vai_e_volta_pelo_ref(
    pipeline_client: TestClient, remote: Remote
) -> None:
    """A principal tem `:` no id (`group:<rg>`): o app usa o `ref` da opção, sem recortar."""
    album, _ = remote
    album.result = AlbumSearch(
        "rg", (AlbumRelease("group:rg", "1986 · principal"), AlbumRelease("rel-1986", "1986"))
    )
    session = ready_session(pipeline_client)
    sid = str(session["id"])
    _forget_album(pipeline_client, sid)

    body = pipeline_client.get(f"/api/sessions/{sid}/cover/options").json()
    refs = [o["ref"] for o in body["album"]]
    assert refs == ["group:rg", "rel-1986"]
    assert [o["ref"] for o in body["frames"]] == ["1", "2", "3"]
    assert body["auto"]["ref"] is None

    chosen = pipeline_client.put(
        f"/api/sessions/{sid}/cover", json={"choice": "album", "ref": refs[0]}
    )

    assert chosen.status_code == 200, chosen.text
    assert chosen.json()["cover_source"] == "album"
