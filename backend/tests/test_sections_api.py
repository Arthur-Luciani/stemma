import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.models import SectionModel
from app.domain.sections import MAX_SECTIONS
from tests.conftest import create_session


def _url(session: dict[str, object], section_id: object | None = None) -> str:
    base = f"/api/sessions/{session['id']}/sections"
    return base if section_id is None else f"{base}/{section_id}"


def _create(client: TestClient, session: dict[str, object], **body: object) -> dict[str, object]:
    payload: dict[str, object] = {"name": "Solo", "start_s": 10, "end_s": 20, **body}
    response = client.post(_url(session), json=payload)
    assert response.status_code == 201, response.text
    created: dict[str, object] = response.json()
    return created


def test_sem_trechos_lista_vazia(client: TestClient) -> None:
    session = create_session(client)

    response = client.get(_url(session))

    assert response.status_code == 200
    assert response.json() == {"items": []}


def test_cria_e_lista_pela_ordem_do_tempo(client: TestClient) -> None:
    session = create_session(client)
    _create(client, session, name="Solo", start_s=241.2, end_s=333)
    _create(client, session, name="  Intro  ", start_s=0, end_s=41)
    _create(client, session, name="Tema", start_s=41, end_s=130)

    items = client.get(_url(session)).json()["items"]

    assert [(i["name"], i["start_s"], i["end_s"]) for i in items] == [
        ("Intro", 0, 41),
        ("Tema", 41, 130),
        ("Solo", 241.2, 333),
    ]
    assert {"id", "created_at", "updated_at"} <= set(items[0])


def test_renomeia_e_ajusta_so_o_que_foi_enviado(client: TestClient) -> None:
    session = create_session(client)
    section = _create(client, session)

    renamed = client.patch(_url(session, section["id"]), json={"name": "Refrão"})
    moved = client.patch(_url(session, section["id"]), json={"end_s": 20.1})

    assert renamed.status_code == 200
    assert (renamed.json()["name"], renamed.json()["start_s"]) == ("Refrão", 10)
    assert (moved.json()["name"], moved.json()["end_s"]) == ("Refrão", 20.1)


def test_exclui(client: TestClient) -> None:
    session = create_session(client)
    section = _create(client, session)

    response = client.delete(_url(session, section["id"]))

    assert response.status_code == 204
    assert client.get(_url(session)).json() == {"items": []}
    assert client.delete(_url(session, section["id"])).status_code == 404


@pytest.mark.parametrize(
    ("body", "code"),
    [
        ({"start_s": 10, "end_s": 10.4}, "section_too_short"),
        ({"start_s": 20, "end_s": 10}, "section_too_short"),
        ({"start_s": 300, "end_s": 354.5}, "section_out_of_range"),
        ({"name": "   "}, "validation_error"),
        ({"name": "x" * 41}, "validation_error"),
        ({"start_s": -1}, "validation_error"),
    ],
)
def test_trecho_invalido(client: TestClient, body: dict[str, object], code: str) -> None:
    session = create_session(client, duration_s=354.0)
    payload = {"name": "Solo", "start_s": 10, "end_s": 20, **body}

    response = client.post(_url(session), json=payload)

    assert response.status_code == 422
    assert response.json()["error"]["code"] == code


def test_ajuste_que_inverte_a_e_b_e_recusado(client: TestClient) -> None:
    session = create_session(client)
    section = _create(client, session)

    response = client.patch(_url(session, section["id"]), json={"start_s": 19.8})

    assert response.status_code == 422
    assert response.json()["error"]["message"] == "O B precisa ficar pelo menos 0,5 s depois do A."
    assert client.get(_url(session)).json()["items"][0]["start_s"] == 10


def test_limite_por_musica(client: TestClient) -> None:
    session = create_session(client)
    for n in range(MAX_SECTIONS):
        _create(client, session, name=f"T{n}", start_s=n, end_s=n + 1)

    response = client.post(_url(session), json={"name": "Mais um", "start_s": 0, "end_s": 1})

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "section_limit"


def test_trecho_de_outra_musica_nao_e_encontrado(client: TestClient) -> None:
    mine = create_session(client)
    other = create_session(client, source_url="https://www.youtube.com/watch?v=xyz")
    section = _create(client, other)

    assert client.patch(_url(mine, section["id"]), json={"name": "x"}).status_code == 404
    assert client.delete(_url(mine, section["id"])).status_code == 404
    assert len(client.get(_url(other)).json()["items"]) == 1


def test_sessao_inexistente(client: TestClient) -> None:
    missing = {"id": uuid.uuid4()}

    assert client.get(_url(missing)).status_code == 404
    response = client.post(_url(missing), json={"name": "A", "start_s": 0, "end_s": 1})
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "session_not_found"


def test_excluir_a_musica_leva_os_trechos(client: TestClient, db: Session) -> None:
    session = create_session(client)
    _create(client, session)

    assert client.delete(f"/api/sessions/{session['id']}").status_code == 204

    assert db.scalar(select(func.count()).select_from(SectionModel)) == 0
