from fastapi.testclient import TestClient


def test_lista_os_40_rudimentos(client: TestClient) -> None:
    res = client.get("/api/practice/rudiments")

    assert res.status_code == 200
    items = res.json()["items"]
    assert [r["n"] for r in items] == list(range(1, 41))
    paradiddle = items[15]
    assert paradiddle == {
        "n": 16,
        "nome": "Single Paradiddle",
        "familia": "Diddles",
        "grade": 4,
        "tempos": 2,
        "notas": [
            {"pos": 0, "mao": "R", "acento": True, "enfeite": None, "rufo": False},
            {"pos": 1, "mao": "L", "acento": False, "enfeite": None, "rufo": False},
            {"pos": 2, "mao": "R", "acento": False, "enfeite": None, "rufo": False},
            {"pos": 3, "mao": "R", "acento": False, "enfeite": None, "rufo": False},
            {"pos": 4, "mao": "L", "acento": True, "enfeite": None, "rufo": False},
            {"pos": 5, "mao": "R", "acento": False, "enfeite": None, "rufo": False},
            {"pos": 6, "mao": "L", "acento": False, "enfeite": None, "rufo": False},
            {"pos": 7, "mao": "L", "acento": False, "enfeite": None, "rufo": False},
        ],
    }


def test_flam_leva_o_enfeite_na_nota(client: TestClient) -> None:
    flam = client.get("/api/practice/rudiments").json()["items"][19]

    assert flam["nome"] == "Flam"
    assert flam["notas"][0]["enfeite"] == {"mao": "L", "n": 1}
    assert flam["notas"][1]["enfeite"] == {"mao": "R", "n": 1}
