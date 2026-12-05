import time
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import insert, select
from sqlalchemy.orm import Session

from app.db.models import SessionModel, SetlistItemModel, SetlistModel
from app.domain.enums import SessionState
from app.domain.setlists import MAX_SETLIST_ITEMS
from tests.conftest import create_session


def _setlist(client: TestClient, name: str, ids: list[object] | None = None) -> dict[str, object]:
    response = client.post("/api/setlists", json={"name": name, "session_ids": ids or []})
    assert response.status_code == 201, response.text
    body: dict[str, object] = response.json()
    return body


def _titles(body: dict[str, object]) -> list[str]:
    return [str(s["title"]) for s in body["items"]]  # type: ignore[attr-defined]


# --- criar, listar, editar e excluir -------------------------------------------


def test_cria_e_lista_em_ordem_alfabetica_com_contagem(client: TestClient) -> None:
    a = create_session(client, title="A")
    b = create_session(client, title="B")
    _setlist(client, "Show de sábado", [a["id"], b["id"]])
    _setlist(client, "Ensaio", [b["id"]])
    _setlist(client, "Jazz para estudar")

    body = client.get("/api/setlists").json()

    assert [(s["name"], s["count"]) for s in body["items"]] == [
        ("Ensaio", 1),
        ("Jazz para estudar", 0),
        ("Show de sábado", 2),
    ]
    assert body["library_total"] == 2
    assert all(s["contains"] is None for s in body["items"])


def test_busca_no_nome_sem_acento(client: TestClient) -> None:
    _setlist(client, "Show de sábado")
    _setlist(client, "Ensaio")

    body = client.get("/api/setlists", params={"q": "SABADO"}).json()

    assert [s["name"] for s in body["items"]] == ["Show de sábado"]


def test_diz_em_quais_a_musica_esta(client: TestClient) -> None:
    a = create_session(client, title="A")
    _setlist(client, "Com", [a["id"]])
    _setlist(client, "Sem")

    body = client.get("/api/setlists", params={"session_id": a["id"]}).json()

    assert {s["name"]: s["contains"] for s in body["items"]} == {"Com": True, "Sem": False}


def test_detalhe_traz_as_musicas_na_ordem_do_show(client: TestClient) -> None:
    a = create_session(client, title="A")
    b = create_session(client, title="B")
    c = create_session(client, title="C")
    created = _setlist(client, "Show", [c["id"], a["id"], b["id"]])

    body = client.get(f"/api/setlists/{created['id']}").json()

    assert body["name"] == "Show"
    assert [s["title"] for s in body["sessions"]] == ["C", "A", "B"]


def test_salvar_troca_nome_e_ordem(client: TestClient) -> None:
    a = create_session(client, title="A")
    b = create_session(client, title="B")
    created = _setlist(client, "Show", [a["id"], b["id"]])

    response = client.put(
        f"/api/setlists/{created['id']}", json={"name": " Show 2 ", "session_ids": [b["id"]]}
    )

    assert response.status_code == 200, response.text
    assert response.json()["name"] == "Show 2"
    assert response.json()["count"] == 1
    detail = client.get(f"/api/setlists/{created['id']}").json()
    assert [s["title"] for s in detail["sessions"]] == ["B"]


@pytest.mark.parametrize(
    "body",
    [
        {"name": "   "},
        {"name": "x" * 41},
        {"name": "Show", "session_ids": ["a1b2"]},
        {"name": "Show", "extra": 1},
    ],
)
def test_entrada_invalida_422(client: TestClient, body: dict[str, object]) -> None:
    assert client.post("/api/setlists", json=body).status_code == 422


def test_musica_repetida_422(client: TestClient) -> None:
    a = create_session(client)

    response = client.post("/api/setlists", json={"name": "Show", "session_ids": [a["id"]] * 2})

    assert response.status_code == 422


def test_musica_inexistente_422(client: TestClient) -> None:
    response = client.post(
        "/api/setlists", json={"name": "Show", "session_ids": [str(uuid.uuid4())]}
    )

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "setlist_session_missing"


def test_limite_de_musicas(client: TestClient) -> None:
    ids = [str(uuid.uuid4()) for _ in range(MAX_SETLIST_ITEMS + 1)]

    assert (
        client.post("/api/setlists", json={"name": "Show", "session_ids": ids}).status_code == 422
    )


def test_nome_repetido_sem_caixa_409(client: TestClient) -> None:
    _setlist(client, "Show")
    other = _setlist(client, "Ensaio")

    assert client.post("/api/setlists", json={"name": "show"}).status_code == 409
    renamed = client.put(f"/api/setlists/{other['id']}", json={"name": "SHOW"})
    assert renamed.status_code == 409
    assert renamed.json()["error"]["code"] == "setlist_name_taken"
    # O próprio nome (mudando só a caixa) pode.
    assert client.put(f"/api/setlists/{other['id']}", json={"name": "ensaio"}).status_code == 200


def test_exclui_repertorio_e_nao_a_musica(client: TestClient) -> None:
    a = create_session(client)
    created = _setlist(client, "Show", [a["id"]])

    assert client.delete(f"/api/setlists/{created['id']}").status_code == 204

    assert client.get(f"/api/setlists/{created['id']}").status_code == 404
    assert client.get(f"/api/sessions/{a['id']}").status_code == 200


@pytest.mark.parametrize(
    ("method", "suffix"),
    [("get", ""), ("put", ""), ("delete", ""), ("put", "/sessions/{s}")],
)
def test_repertorio_inexistente_404(client: TestClient, method: str, suffix: str) -> None:
    a = create_session(client)
    url = f"/api/setlists/{uuid.uuid4()}" + suffix.format(s=a["id"])

    response = client.request(method, url, json={"name": "X"} if method == "put" else None)

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "setlist_not_found"


# --- adicionar e tirar uma música (o "Adicionar a repertório") ----------------


def test_adicionar_vai_para_o_fim_e_e_idempotente(client: TestClient) -> None:
    a = create_session(client, title="A")
    b = create_session(client, title="B")
    created = _setlist(client, "Show", [a["id"]])
    url = f"/api/setlists/{created['id']}/sessions/{b['id']}"

    assert client.put(url).json()["count"] == 2
    assert client.put(url).json()["count"] == 2

    detail = client.get(f"/api/setlists/{created['id']}").json()
    assert [s["title"] for s in detail["sessions"]] == ["A", "B"]


def test_adicionar_ao_mesmo_tempo_nao_da_500(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Dois toques que se cruzam: o 2º passa pela checagem, mas o commit esbarra na chave."""
    a = create_session(client, title="A")
    created = _setlist(client, "Show", [a["id"]])
    real_get = Session.get

    def not_there_yet(self: Session, entity: object, ident: object, **kw: object) -> object:
        if entity is SetlistItemModel:
            return None
        return real_get(self, entity, ident, **kw)  # type: ignore[arg-type,call-overload]

    monkeypatch.setattr(Session, "get", not_there_yet)
    response = client.put(f"/api/setlists/{created['id']}/sessions/{a['id']}")

    assert response.status_code == 200, response.text
    assert response.json()["count"] == 1


def test_tirar_e_idempotente(client: TestClient) -> None:
    a = create_session(client)
    created = _setlist(client, "Show", [a["id"]])
    url = f"/api/setlists/{created['id']}/sessions/{a['id']}"

    assert client.delete(url).json()["count"] == 0
    assert client.delete(url).json()["count"] == 0


def test_adicionar_musica_inexistente_422(client: TestClient) -> None:
    created = _setlist(client, "Show")

    response = client.put(f"/api/setlists/{created['id']}/sessions/{uuid.uuid4()}")

    assert response.status_code == 422


def test_excluir_a_musica_a_tira_dos_repertorios(client: TestClient) -> None:
    a = create_session(client, title="A")
    b = create_session(client, title="B")
    created = _setlist(client, "Show", [a["id"], b["id"]])

    assert client.delete(f"/api/sessions/{a['id']}").status_code == 204

    detail = client.get(f"/api/setlists/{created['id']}").json()
    assert [s["title"] for s in detail["sessions"]] == ["B"]
    assert client.get("/api/setlists").json()["items"][0]["count"] == 1


# --- a Biblioteca dentro de um repertório -------------------------------------


def test_biblioteca_filtra_pelo_repertorio_na_ordem_do_show(
    client: TestClient, db: Session
) -> None:
    a = create_session(client, title="A", artist="Yes")
    b = create_session(client, title="B", artist="Genesis")
    c = create_session(client, title="C", artist="Yes")
    create_session(client, title="Fora")
    created = _setlist(client, "Show", [c["id"], a["id"], b["id"]])
    db.execute(
        SessionModel.__table__.update()
        .where(SessionModel.id == uuid.UUID(str(a["id"])))
        .values(state=SessionState.READY)
    )
    db.commit()

    body = client.get("/api/sessions", params={"setlist": created["id"], "sort": "show"}).json()

    assert _titles(body) == ["C", "A", "B"]
    assert body["total"] == 3
    assert body["counts"]["ready"] == 1
    assert body["counts"]["draft"] == 2
    assert body["show_order"] == {c["id"]: 1, a["id"]: 2, b["id"]: 3}

    # Combina com artista e outra ordenação; o nº do show continua o do repertório.
    yes = client.get(
        "/api/sessions", params={"setlist": created["id"], "artist": "yes", "sort": "title"}
    ).json()
    assert _titles(yes) == ["A", "C"]
    assert yes["show_order"] == {c["id"]: 1, a["id"]: 2, b["id"]: 3}


def test_biblioteca_pagina_na_ordem_do_show(client: TestClient) -> None:
    ids = [create_session(client, title=f"t{i}")["id"] for i in range(5)]
    created = _setlist(client, "Show", list(reversed(ids)))

    page = client.get(
        "/api/sessions",
        params={"setlist": created["id"], "sort": "show", "limit": 2, "offset": 2},
    ).json()

    assert _titles(page) == ["t2", "t1"]


def test_ordem_do_show_fora_de_repertorio_e_mais_recentes(client: TestClient) -> None:
    create_session(client, title="a")
    create_session(client, title="b")

    body = client.get("/api/sessions", params={"sort": "show"}).json()

    assert _titles(body) == ["b", "a"]
    assert body["show_order"] is None


def test_biblioteca_com_repertorio_inexistente_404(client: TestClient) -> None:
    response = client.get("/api/sessions", params={"setlist": str(uuid.uuid4())})

    assert response.status_code == 404


def test_5000_musicas_sem_travar(client: TestClient, db: Session) -> None:
    """A busca e a página ficam no servidor: com 5000 músicas, a página sai rápido."""
    rows = [
        {
            "id": uuid.uuid4(),
            "code": f"ST-{i:05d}",
            "source_url": "https://www.youtube.com/watch?v=x",
            "artist": f"Artista {i % 300}",
            "title": f"Música {i}",
            "artist_key": f"artista {i % 300}",
            "search_key": f"st {i:05d} artista {i % 300} musica {i}",
            "state": SessionState.READY.value,
            "progress": 0.0,
        }
        for i in range(5000)
    ]
    db.execute(insert(SessionModel), rows)
    setlist = SetlistModel(name="Grande")
    db.add(setlist)
    db.flush()
    db.execute(
        insert(SetlistItemModel),
        [
            {"setlist_id": setlist.id, "session_id": r["id"], "position": n}
            for n, r in enumerate(rows[::-1][:MAX_SETLIST_ITEMS])
        ],
    )
    db.commit()
    assert db.scalar(select(SetlistModel.id)) == setlist.id

    start = time.perf_counter()
    page = client.get(
        "/api/sessions", params={"setlist": str(setlist.id), "sort": "show", "limit": 8}
    ).json()
    search = client.get("/api/sessions", params={"q": "musica 4999", "limit": 8}).json()
    elapsed = time.perf_counter() - start

    assert page["total"] == MAX_SETLIST_ITEMS
    assert _titles(page)[0] == "Música 4999"
    assert _titles(search) == ["Música 4999"]
    assert elapsed < 2
