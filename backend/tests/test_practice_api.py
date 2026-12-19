import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.db.models import PracticeAttemptModel
from app.domain.practice.grid import grade_esperada
from app.domain.rudiments import RUDIMENTS

T0 = 5234.5  # o relógio do AudioContext não começa no zero


def tentativa(
    n: int = 16, bpm: int = 80, bars: int = 4, desvio: float = 0.0, **extra: Any
) -> dict[str, Any]:
    """Uma tentativa do jeito que o celular manda, com as batidas no relógio do áudio."""
    rud = RUDIMENTS[n - 1]
    total = bars * 4 * 60000 / bpm
    hits = [
        {"t": T0 + e.t + desvio, "forca": 0.9 if e.acento else 0.4, "peca": "caixa", "zona": "pele"}
        for e in grade_esperada(rud, bpm, bars, total)
    ]
    body: dict[str, Any] = {
        "rudiment": n,
        "bpm": bpm,
        "input": "midi",
        "bars_requested": bars,
        "bars_played": bars,
        "played_ms": total,
        "t0_ms": T0,
        "latency_ms": 42.0,
        "hits": hits,
    }
    body.update(extra)
    return body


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
        "progress": {"attempts": 0, "clean_bpm": None, "first_clean": None, "last_attempt": None},
    }


def test_flam_leva_o_enfeite_na_nota(client: TestClient) -> None:
    flam = client.get("/api/practice/rudiments").json()["items"][19]

    assert flam["nome"] == "Flam"
    assert flam["notas"][0]["enfeite"] == {"mao": "L", "n": 1}
    assert flam["notas"][1]["enfeite"] == {"mao": "R", "n": 1}


def test_guarda_a_tentativa_e_devolve_o_resultado(client: TestClient) -> None:
    res = client.post("/api/practice/attempts", json=tentativa())

    assert res.status_code == 201
    body = res.json()
    assert body["rudiment"] == 16 and body["bpm"] == 80 and body["input"] == "midi"
    assert body["clean"] is True
    assert body["new_clean_bpm"] is True and body["clean_bpm_before"] is None
    assert body["latency_ms"] == 42.0
    assert body["analysis_version"] == 1
    result = body["result"]
    assert result["tentativa"]["pct_no_tempo"] == 100.0
    assert result["tentativa"]["limpa"] is True
    assert result["medido"] == {"tempo": True, "forca": "medido", "onde_bateu": True}
    assert len(result["notas"]) == 64 and len(result["compassos"]) == 4
    assert result["notas"][0]["peca"] == "caixa" and result["notas"][0]["zona"] == "pele"
    assert result["fatos"]["tempo"]["codigo"] == "on_click"

    again = client.get(f"/api/practice/attempts/{body['id']}")
    assert again.status_code == 200
    assert again.json() == body


def test_batidas_brutas_ficam_guardadas(client: TestClient, db: Session) -> None:
    body = client.post("/api/practice/attempts", json=tentativa()).json()

    row = db.get(PracticeAttemptModel, uuid.UUID(body["id"]))
    assert row is not None
    assert len(row.hits) == 64
    assert row.hits[0] == {"t": T0, "forca": 0.9, "peca": "caixa", "zona": "pele"}
    assert row.t0_ms == T0 and row.created_at.tzinfo is not None


def test_tentativa_nao_limpa_e_bpm_limpo_novo(client: TestClient) -> None:
    client.post("/api/practice/attempts", json=tentativa(bpm=80))
    slower = client.post("/api/practice/attempts", json=tentativa(bpm=72)).json()
    assert slower["clean"] is True and slower["new_clean_bpm"] is False
    assert slower["clean_bpm_before"] == 80

    late = client.post("/api/practice/attempts", json=tentativa(bpm=96, desvio=40.0)).json()
    assert late["clean"] is False and late["new_clean_bpm"] is False
    assert late["result"]["fatos"]["motivo"][0]["codigo"] == "time"

    faster = client.post("/api/practice/attempts", json=tentativa(bpm=84)).json()
    assert faster["new_clean_bpm"] is True and faster["clean_bpm_before"] == 80


def test_lista_traz_bpm_limpo_primeira_limpa_e_ultima_tentativa(client: TestClient) -> None:
    client.post("/api/practice/attempts", json=tentativa(bpm=76, desvio=40.0))
    first = client.post("/api/practice/attempts", json=tentativa(bpm=80)).json()
    client.post("/api/practice/attempts", json=tentativa(bpm=88))
    last = client.post("/api/practice/attempts", json=tentativa(bpm=92, desvio=40.0)).json()
    client.post("/api/practice/attempts", json=tentativa(n=1, bpm=100))

    items = client.get("/api/practice/rudiments").json()["items"]
    p = items[15]["progress"]
    assert p["attempts"] == 4
    assert p["clean_bpm"] == 88
    assert p["first_clean"] == {"bpm": 80, "at": first["created_at"]}
    assert p["last_attempt"] == {
        "id": last["id"],
        "at": last["created_at"],
        "bpm": 92,
        "clean": False,
    }
    assert items[0]["progress"]["clean_bpm"] == 100
    assert items[1]["progress"]["attempts"] == 0


def test_tentativa_curta_demais_nao_e_guardada(client: TestClient) -> None:
    # Parou depois de 6 semicolcheias: menos de 8 notas.
    body = tentativa(played_ms=187.5 * 5, bars_played=1)
    res = client.post("/api/practice/attempts", json=body)

    assert res.status_code == 422
    assert res.json()["error"]["code"] == "practice_attempt_too_short"
    assert client.get("/api/practice/rudiments").json()["items"][15]["progress"]["attempts"] == 0


def test_tentativa_sem_batida_nao_e_guardada(client: TestClient) -> None:
    res = client.post("/api/practice/attempts", json=tentativa(hits=[]))

    assert res.status_code == 422
    assert res.json()["error"]["code"] == "practice_attempt_no_hits"


def test_tentativa_invalida(client: TestClient) -> None:
    assert client.post("/api/practice/attempts", json=tentativa(rudiment=41)).status_code == 422
    assert client.post("/api/practice/attempts", json=tentativa(bpm=200)).status_code == 422
    assert client.post("/api/practice/attempts", json=tentativa(bars_played=5)).status_code == 422
    bad_force = tentativa(hits=[{"t": 1.0, "forca": 1.5}])
    assert client.post("/api/practice/attempts", json=bad_force).status_code == 422


def test_tentativa_que_nao_existe(client: TestClient) -> None:
    res = client.get(f"/api/practice/attempts/{uuid.uuid4()}")

    assert res.status_code == 404
    assert res.json()["error"]["code"] == "practice_attempt_not_found"


# ---------------------------------------------------------------------------- histórico (#297)


def _shift(db: Session, attempt_id: str, when: datetime) -> None:
    """Muda a data de uma tentativa guardada (o POST grava agora)."""
    row = db.get(PracticeAttemptModel, uuid.UUID(attempt_id))
    assert row is not None
    row.created_at = when
    db.commit()


def test_lista_vazia_e_rudimento_sem_tentativa(client: TestClient) -> None:
    assert client.get("/api/practice/attempts").json() == {"items": [], "history": None}
    assert client.get("/api/practice/attempts?rudiment=16").json() == {"items": [], "history": None}


def test_rudimento_desconhecido_na_lista(client: TestClient) -> None:
    assert client.get("/api/practice/attempts?rudiment=41").status_code == 422


def test_historico_do_rudimento(client: TestClient, db: Session) -> None:
    base = datetime(2026, 11, 10, 22, 0, tzinfo=UTC)
    bpms = [(62, 0.0), (66, 40.0), (64, 0.0), (70, 0.0)]
    ids = []
    for k, (bpm, desvio) in enumerate(bpms):
        body = client.post("/api/practice/attempts", json=tentativa(bpm=bpm, desvio=desvio))
        ids.append(body.json()["id"])
        _shift(db, ids[-1], base + timedelta(days=k))
    client.post("/api/practice/attempts", json=tentativa(n=1, bpm=90))

    res = client.get("/api/practice/attempts?rudiment=16")
    assert res.status_code == 200
    data = res.json()
    items = data["items"]
    # Da mais nova à mais antiga, só o Paradiddle.
    assert [i["bpm"] for i in items] == [70, 64, 66, 62]
    assert [i["clean"] for i in items] == [True, True, False, True]
    assert [i["new_clean_bpm"] for i in items] == [True, True, False, True]
    first = items[-1]
    assert first["id"] == ids[0] and first["input"] == "midi"
    assert first["pct_in_time"] == 100.0 and first["firmness_ms"] == 0.0
    assert first["accents"] == 16 and first["accents_strong"] == 16
    assert first["strong_misplaced"] == 0
    assert first["right_ms"] == 0.0 and first["left_ms"] == 0.0

    h = data["history"]
    assert h["attempts"] == 4 and h["clean_attempts"] == 3
    assert h["clean_bpm"] == 70
    assert h["first_clean"]["bpm"] == 62
    assert h["first_at"].startswith("2026-11-10T22:00")
    assert h["played_ms"] == round(sum(4 * 4 * 60000 / b for b, _ in bpms), 1)
    trends = h["trends"]
    assert trends["tempo"]["codigo"] in {"firmer", "looser", "same"}
    assert trends["dinamica"] == {"codigo": "ok", "faltou": 0, "de": 3}
    assert trends["notas"]["tentativas"] == 4
    assert len(trends["notas"]["posicoes"]) == 8


def test_lista_de_todos_os_rudimentos(client: TestClient) -> None:
    client.post("/api/practice/attempts", json=tentativa(n=16, bpm=70))
    client.post("/api/practice/attempts", json=tentativa(n=1, bpm=90))

    data = client.get("/api/practice/attempts").json()
    assert data["history"] is None
    assert [(i["rudiment"], i["bpm"]) for i in data["items"]] == [(1, 90), (16, 70)]
    assert all(i["new_clean_bpm"] for i in data["items"])


def test_resumo_do_treino(client: TestClient, db: Session) -> None:
    now = datetime.now(UTC)
    old = client.post("/api/practice/attempts", json=tentativa(bpm=62)).json()
    _shift(db, old["id"], now - timedelta(days=60))
    client.post("/api/practice/attempts", json=tentativa(bpm=70))
    client.post("/api/practice/attempts", json=tentativa(bpm=96, desvio=40.0))
    client.post("/api/practice/attempts", json=tentativa(n=1, bpm=90))

    res = client.get("/api/practice/summary?tz_offset=-180")
    assert res.status_code == 200
    s = res.json()
    today = (now - timedelta(hours=3)).date()
    assert s["hoje"] == today.isoformat()
    assert s["dias"] == [{"dia": today.isoformat(), "tentativas": 3}]
    assert s["dias_nesta_semana"] == 1
    assert s["ganho"]["bpm"] == 8 and s["ganho"]["rudimentos"] == 1
    assert s["ganho"]["desde"] == (today - timedelta(days=30)).isoformat()
    assert s["tentativas_no_mes"] == 3 and s["limpas_no_mes"] == 2
    assert s["rudimentos_tocados"] == 2
    assert s["rudimentos_recentes"] == [1, 16]
    week_ms = 4 * 4 * 60000 / 70 + 4 * 4 * 60000 / 96 + 4 * 4 * 60000 / 90
    assert abs(s["tocado_ms_semana"] - week_ms) < 0.2


def test_resumo_recusa_fuso_fora_do_limite(client: TestClient) -> None:
    assert client.get("/api/practice/summary?tz_offset=900").status_code == 422
