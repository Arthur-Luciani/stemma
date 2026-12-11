import uuid

from fastapi.testclient import TestClient

STEMS = ("vocals", "drums", "bass", "other")


def _stems(**overrides: dict[str, object]) -> dict[str, dict[str, object]]:
    base: dict[str, dict[str, object]] = {
        s: {"volume": 100, "pan": 0, "mute": False, "solo": False} for s in STEMS
    }
    base.update(overrides)
    return base


def _items(client: TestClient) -> list[dict[str, object]]:
    items: list[dict[str, object]] = client.get("/api/presets").json()["items"]
    return items


def _names(client: TestClient) -> list[str]:
    return [str(p["name"]) for p in _items(client)]


def _by_name(client: TestClient, name: str) -> dict[str, object]:
    return next(p for p in _items(client) if p["name"] == name)


def _slots(client: TestClient) -> list[tuple[str, int | None]]:
    return [(str(p["name"]), p["mixing_slot"]) for p in _items(client)]  # type: ignore[misc]


def test_lista_os_de_fabrica_com_o_original_e_a_mixagem(client: TestClient) -> None:
    items = _items(client)

    assert _slots(client) == [
        ("Original", 0),
        ("Sem voz", 1),
        ("Sem bateria", 2),
        ("Sem baixo", None),
        ("Só voz", None),
    ]
    assert items[0]["stems"] == _stems()
    assert {"visible", "icon", "color"}.isdisjoint(items[0])
    assert [s for s in STEMS if items[4]["stems"][s]["mute"]] == ["drums", "bass", "other"]  # type: ignore[index]


def test_cria_preset_com_solo_nos_outros(client: TestClient) -> None:
    body = {
        "name": " Bateria baixa ",
        "stems": _stems(
            drums={"volume": 25, "pan": -0.5, "mute": False, "solo": False},
            bass={"volume": 100, "pan": 0, "mute": False, "solo": True},
        ),
    }

    response = client.post("/api/presets", json=body)

    assert response.status_code == 201
    created = response.json()
    assert created["name"] == "Bateria baixa"
    assert created["position"] == 5
    assert created["mixing_slot"] is None
    assert created["stems"]["drums"] == {"volume": 25, "pan": -0.5, "mute": False, "solo": False}
    assert created["stems"]["bass"]["solo"] is True
    assert _names(client)[-1] == "Bateria baixa"


def test_solo_omitido_vale_falso(client: TestClient) -> None:
    stems = {s: {"volume": 80} for s in STEMS}

    created = client.post("/api/presets", json={"name": "Baixinho", "stems": stems}).json()

    assert all(created["stems"][s]["solo"] is False for s in STEMS)


def test_nome_repetido_409_sem_diferenciar_caixa(client: TestClient) -> None:
    response = client.post("/api/presets", json={"name": "sem VOZ", "stems": _stems()})

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "preset_name_taken"


def test_stems_precisam_estar_completos(client: TestClient) -> None:
    faltando = {"vocals": {"volume": 50}}
    assert client.post("/api/presets", json={"name": "x", "stems": faltando}).status_code == 422


def test_nome_vazio_ou_com_mais_de_24_letras(client: TestClient) -> None:
    ok = client.post("/api/presets", json={"name": "x" * 24, "stems": _stems()})
    assert ok.status_code == 201
    for name in ("", "x" * 25):
        assert (
            client.post("/api/presets", json={"name": name, "stems": _stems()}).status_code == 422
        )
    patch = client.patch(f"/api/presets/{ok.json()['id']}", json={"name": "y" * 25})
    assert patch.status_code == 422


def test_nome_so_de_espacos_422_e_nao_grava(client: TestClient) -> None:
    before = _items(client)

    created = client.post("/api/presets", json={"name": "   ", "stems": _stems()})

    assert created.status_code == 422
    assert created.json()["error"]["code"] == "validation_error"
    assert "não pode ficar vazio" in created.json()["error"]["message"]
    assert _items(client) == before

    preset = client.post("/api/presets", json={"name": "Meu mix", "stems": _stems()}).json()
    patched = client.patch(f"/api/presets/{preset['id']}", json={"name": "   "})

    assert patched.status_code == 422
    assert "não pode ficar vazio" in patched.json()["error"]["message"]
    assert _by_name(client, "Meu mix")["id"] == preset["id"]


def test_nome_de_24_letras_com_espacos_em_volta_vale_sem_eles(client: TestClient) -> None:
    created = client.post("/api/presets", json={"name": "  " + "x" * 24 + "  ", "stems": _stems()})

    assert created.status_code == 201
    assert created.json()["name"] == "x" * 24

    other = client.post("/api/presets", json={"name": "Outro", "stems": _stems()}).json()
    patched = client.patch(f"/api/presets/{other['id']}", json={"name": "  " + "y" * 24 + "  "})

    assert patched.status_code == 200
    assert patched.json()["name"] == "y" * 24
    assert "y" * 24 in _names(client)

    too_long = client.post("/api/presets", json={"name": " " + "z" * 25 + " ", "stems": _stems()})
    assert too_long.status_code == 422


def test_edita_nome_e_mix_com_solo(client: TestClient) -> None:
    preset = _by_name(client, "Sem baixo")

    response = client.patch(
        f"/api/presets/{preset['id']}",
        json={
            "name": "Baixo sozinho",
            "stems": _stems(bass={"volume": 60, "pan": 0.2, "mute": False, "solo": True}),
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert body["name"] == "Baixo sozinho"
    assert body["stems"]["bass"] == {"volume": 60, "pan": 0.2, "mute": False, "solo": True}
    assert body["position"] == preset["position"]


def test_o_original_nao_se_edita_nem_se_exclui(client: TestClient) -> None:
    original = _items(client)[0]
    url = f"/api/presets/{original['id']}"

    for response in (client.patch(url, json={"name": "Tudo"}), client.delete(url)):
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "preset_original_fixed"
    assert _names(client)[0] == "Original"


def test_renomear_para_o_proprio_nome_ou_para_outro_existente(client: TestClient) -> None:
    preset = _by_name(client, "Sem voz")

    same = client.patch(f"/api/presets/{preset['id']}", json={"name": "SEM VOZ"})
    taken = client.patch(f"/api/presets/{preset['id']}", json={"name": "Original"})

    assert same.status_code == 200
    assert taken.status_code == 409


def test_exclui_e_libera_o_lugar_na_mixagem(client: TestClient) -> None:
    preset = _by_name(client, "Sem voz")

    assert client.delete(f"/api/presets/{preset['id']}").status_code == 204

    assert _slots(client) == [
        ("Original", 0),
        ("Sem bateria", 1),
        ("Sem baixo", None),
        ("Só voz", None),
    ]


def test_inexistente_404(client: TestClient) -> None:
    missing = uuid.uuid4()
    assert client.patch(f"/api/presets/{missing}", json={"name": "a"}).status_code == 404
    assert client.delete(f"/api/presets/{missing}").status_code == 404
    assert client.put("/api/presets/mixing", json={"ids": [str(missing)]}).status_code == 404


def test_escolhe_os_dois_da_mixagem_na_ordem(client: TestClient) -> None:
    so_voz, sem_baixo = _by_name(client, "Só voz"), _by_name(client, "Sem baixo")

    response = client.put("/api/presets/mixing", json={"ids": [so_voz["id"], sem_baixo["id"]]})

    assert response.status_code == 200
    assert [(p["name"], p["mixing_slot"]) for p in response.json()["items"]] == [
        ("Original", 0),
        ("Só voz", 1),
        ("Sem baixo", 2),
        ("Sem voz", None),
        ("Sem bateria", None),
    ]


def test_mixagem_com_um_ou_nenhum(client: TestClient) -> None:
    sem_voz = _by_name(client, "Sem voz")

    um = client.put("/api/presets/mixing", json={"ids": [sem_voz["id"]]})
    nenhum = client.put("/api/presets/mixing", json={"ids": []})

    assert [p["mixing_slot"] for p in um.json()["items"]][:2] == [0, 1]
    assert [p["mixing_slot"] for p in nenhum.json()["items"]] == [0, None, None, None, None]


def test_mixagem_recusa_mais_de_dois_repetido_e_o_original(client: TestClient) -> None:
    ids = [p["id"] for p in _items(client)]

    tres = client.put("/api/presets/mixing", json={"ids": ids[1:4]})
    repetido = client.put("/api/presets/mixing", json={"ids": [ids[1], ids[1]]})
    original = client.put("/api/presets/mixing", json={"ids": [ids[0]]})

    assert tres.status_code == 422
    assert repetido.status_code == 422
    assert repetido.json()["error"]["code"] == "preset_mixing_invalid"
    assert original.status_code == 409
    assert original.json()["error"]["code"] == "preset_original_fixed"
    assert _slots(client)[:3] == [("Original", 0), ("Sem voz", 1), ("Sem bateria", 2)]


def test_ordem_antiga_nao_existe_mais(client: TestClient) -> None:
    ids = [p["id"] for p in _items(client)]
    assert client.put("/api/presets/order", json={"ids": ids}).status_code in (404, 405)


def test_novo_preset_depois_de_excluir_vai_para_o_fim(client: TestClient) -> None:
    client.delete(f"/api/presets/{_by_name(client, 'Sem voz')['id']}")

    created = client.post("/api/presets", json={"name": "Novo", "stems": _stems()}).json()

    assert created["position"] == 5
    assert _names(client)[-1] == "Novo"


def test_preset_guarda_volume_e_mudo_do_clique(client: TestClient) -> None:
    body = {"name": "Com clique", "stems": _stems(), "click": {"volume": 40, "mute": True}}

    created = client.post("/api/presets", json=body).json()

    assert created["click"] == {"volume": 40, "mute": True}
    assert _by_name(client, "Com clique")["click"] == {"volume": 40, "mute": True}
    patched = client.patch(f"/api/presets/{created['id']}", json={"click": {"volume": 90}}).json()
    assert patched["click"] == {"volume": 90, "mute": False}


def test_preset_sem_clique_vale_o_padrao(client: TestClient) -> None:
    # Os de fábrica (criados antes do clique) e um app antigo aberto não mandam o clique.
    assert _by_name(client, "Original")["click"] == {"volume": 70, "mute": False}
    created = client.post("/api/presets", json={"name": "Sem clique", "stems": _stems()}).json()
    assert created["click"] == {"volume": 70, "mute": False}


def test_editar_so_o_nome_nao_troca_o_clique(client: TestClient) -> None:
    body = {"name": "Meu", "stems": _stems(), "click": {"volume": 20, "mute": False}}
    created = client.post("/api/presets", json=body).json()

    patched = client.patch(f"/api/presets/{created['id']}", json={"name": "Renomeado"}).json()

    assert patched["click"] == {"volume": 20, "mute": False}
