import uuid
from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from tests.conftest import create_session

STEMS = ("vocals", "drums", "bass", "other")


def _mix(**overrides: object) -> dict[str, object]:
    body: dict[str, object] = {
        "stems": {
            "vocals": {"volume": 0, "pan": 0, "mute": True, "solo": False},
            "drums": {"volume": 80, "pan": -0.5, "mute": False, "solo": False},
            "bass": {"volume": 100, "pan": 0.25, "mute": False, "solo": True},
            "other": {"volume": 64.5, "pan": 1, "mute": False, "solo": False},
        },
    }
    body.update(overrides)
    return body


def test_mix_padrao_quando_nao_salvo(client: TestClient) -> None:
    session = create_session(client)

    response = client.get(f"/api/sessions/{session['id']}/mix")

    assert response.status_code == 200
    assert response.json() == {
        "stems": {s: {"volume": 100, "pan": 0, "mute": False, "solo": False} for s in STEMS},
        "click": {"volume": 70, "mute": False},
        "updated_at": None,
    }


def test_salva_e_restaura_mix(client: TestClient) -> None:
    session = create_session(client)
    url = f"/api/sessions/{session['id']}/mix"

    saved = client.put(url, json=_mix())
    restored = client.get(url)

    assert saved.status_code == 200
    assert restored.json() == saved.json()
    body = restored.json()
    assert body["stems"]["other"]["volume"] == 64.5
    assert body["stems"]["bass"]["solo"] is True
    assert "loop_a_s" not in body
    assert datetime.fromisoformat(body["updated_at"]).tzinfo is not None


def test_salvar_de_novo_substitui(client: TestClient) -> None:
    session = create_session(client)
    url = f"/api/sessions/{session['id']}/mix"
    client.put(url, json=_mix())

    level = {"volume": 70, "pan": 0, "mute": False, "solo": False}
    client.put(url, json=_mix(stems=dict.fromkeys(STEMS, level)))

    body = client.get(url).json()
    assert body["stems"]["vocals"]["volume"] == 70


@pytest.mark.parametrize(
    ("overrides", "expected"),
    [
        ({"preset": "original"}, "preset"),
        ({"stems": {"vocals": {"volume": 50}}}, "faltam os stems: drums, bass, other"),
    ],
)
def test_mix_invalido(client: TestClient, overrides: dict[str, object], expected: str) -> None:
    session = create_session(client)

    response = client.put(f"/api/sessions/{session['id']}/mix", json=_mix(**overrides))

    assert response.status_code == 422
    assert expected in response.json()["error"]["message"]


@pytest.mark.parametrize(
    "stem",
    [
        {"volume": 101},
        {"volume": -1},
        {"pan": 1.5},
        {"pan": -2},
        {"gain": 3},
    ],
)
def test_valores_de_stem_fora_da_faixa(client: TestClient, stem: dict[str, object]) -> None:
    session = create_session(client)
    body = _mix()
    body["stems"] = {s: stem for s in STEMS}

    response = client.put(f"/api/sessions/{session['id']}/mix", json=body)

    assert response.status_code == 422


@pytest.mark.parametrize(
    "legacy", [{"loop_a_s": 12.5, "loop_b_s": 30}, {"loop_a_s": None, "loop_b_s": None}]
)
def test_loop_de_app_antigo_e_ignorado(client: TestClient, legacy: dict[str, object]) -> None:
    # O loop saiu do mix (ADR 0022); um app antigo aberto ainda manda os campos até recarregar.
    session = create_session(client, duration_s=20)
    url = f"/api/sessions/{session['id']}/mix"

    response = client.put(url, json=_mix(**legacy))

    assert response.status_code == 200
    assert "loop_a_s" not in response.json()
    assert "loop_a_s" not in client.get(url).json()


def test_mix_de_sessao_inexistente(client: TestClient) -> None:
    url = f"/api/sessions/{uuid.uuid4()}/mix"

    assert client.get(url).status_code == 404
    assert client.put(url, json=_mix()).status_code == 404


def test_primeiro_save_concorrente_nao_colide(client: TestClient) -> None:
    from concurrent.futures import ThreadPoolExecutor

    session = create_session(client)
    url = f"/api/sessions/{session['id']}/mix"

    with ThreadPoolExecutor(max_workers=8) as pool:
        statuses = list(pool.map(lambda _: client.put(url, json=_mix()).status_code, range(16)))

    assert statuses == [200] * 16


def test_clique_salva_e_restaura_com_o_mix(client: TestClient) -> None:
    session = create_session(client)
    url = f"/api/sessions/{session['id']}/mix"

    client.put(url, json=_mix(click={"volume": 35, "mute": True}))

    assert client.get(url).json()["click"] == {"volume": 35, "mute": True}


def test_mix_sem_clique_vale_o_padrao(client: TestClient) -> None:
    # Um app antigo ainda aberto não manda o clique: o save não pode falhar.
    session = create_session(client)
    url = f"/api/sessions/{session['id']}/mix"

    assert client.put(url, json=_mix()).status_code == 200
    assert client.get(url).json()["click"] == {"volume": 70, "mute": False}


def test_clique_fora_da_faixa_e_recusado(client: TestClient) -> None:
    session = create_session(client)
    url = f"/api/sessions/{session['id']}/mix"

    assert client.put(url, json=_mix(click={"volume": 101, "mute": False})).status_code == 422
