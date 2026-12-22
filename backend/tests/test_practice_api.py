import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.db.models import PracticeAttemptModel
from app.domain.practice.grid import expected_notes
from app.domain.rudiments import RUDIMENTS

T0 = 5234.5  # o relógio do AudioContext não começa no zero


def attempt_body(
    n: int = 16, bpm: int = 80, bars: int = 4, deviation: float = 0.0, **extra: Any
) -> dict[str, Any]:
    """Uma tentativa do jeito que o celular manda, com as batidas no relógio do áudio."""
    rud = RUDIMENTS[n - 1]
    total = bars * 4 * 60000 / bpm
    hits = [
        {
            "t": T0 + e.t + deviation,
            "force": 0.9 if e.accent else 0.4,
            "piece": "snare",
            "zone": "head",
        }
        for e in expected_notes(rud, bpm, bars, total)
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
        "name": "Single Paradiddle",
        "family": "Diddles",
        "grid": 4,
        "beats": 2,
        "notes": [
            {"pos": 0, "hand": "R", "accent": True, "grace": None, "buzz": False},
            {"pos": 1, "hand": "L", "accent": False, "grace": None, "buzz": False},
            {"pos": 2, "hand": "R", "accent": False, "grace": None, "buzz": False},
            {"pos": 3, "hand": "R", "accent": False, "grace": None, "buzz": False},
            {"pos": 4, "hand": "L", "accent": True, "grace": None, "buzz": False},
            {"pos": 5, "hand": "R", "accent": False, "grace": None, "buzz": False},
            {"pos": 6, "hand": "L", "accent": False, "grace": None, "buzz": False},
            {"pos": 7, "hand": "L", "accent": False, "grace": None, "buzz": False},
        ],
        "progress": {"attempts": 0, "clean_bpm": None, "first_clean": None, "last_attempt": None},
    }


def test_flam_leva_o_enfeite_na_nota(client: TestClient) -> None:
    flam = client.get("/api/practice/rudiments").json()["items"][19]

    assert flam["name"] == "Flam"
    assert flam["notes"][0]["grace"] == {"hand": "L", "n": 1}
    assert flam["notes"][1]["grace"] == {"hand": "R", "n": 1}


def test_guarda_a_tentativa_e_devolve_o_resultado(client: TestClient) -> None:
    res = client.post("/api/practice/attempts", json=attempt_body())

    assert res.status_code == 201
    body = res.json()
    assert body["rudiment"] == 16 and body["bpm"] == 80 and body["input"] == "midi"
    assert body["clean"] is True
    assert body["new_clean_bpm"] is True and body["clean_bpm_before"] is None
    assert body["latency_ms"] == 42.0
    assert body["analysis_version"] == 2
    result = body["result"]
    assert result["totals"]["pct_in_time"] == 100.0
    assert result["totals"]["clean"] is True
    assert result["measured"] == {"time": True, "force": "measured", "where_hit": True}
    assert len(result["notes"]) == 64 and len(result["bars"]) == 4
    assert result["notes"][0]["piece"] == "snare" and result["notes"][0]["zone"] == "head"
    assert result["facts"]["timing"]["code"] == "on_click"

    again = client.get(f"/api/practice/attempts/{body['id']}")
    assert again.status_code == 200
    assert again.json() == body


def test_batidas_brutas_ficam_guardadas(client: TestClient, db: Session) -> None:
    body = client.post("/api/practice/attempts", json=attempt_body()).json()

    row = db.get(PracticeAttemptModel, uuid.UUID(body["id"]))
    assert row is not None
    assert len(row.hits) == 64
    assert row.hits[0] == {"t": T0, "force": 0.9, "piece": "snare", "zone": "head"}
    assert row.t0_ms == T0 and row.created_at.tzinfo is not None


def test_saida_do_som_do_formato_de_antes_so_fica_guardada(client: TestClient, db: Session) -> None:
    """O celular ainda manda `audio_output` até a #333: não muda o resultado (#329)."""
    late = {"deviation": 40.0}
    speaker = client.post("/api/practice/attempts", json=attempt_body(**late)).json()
    res = client.post("/api/practice/attempts", json=attempt_body(**late, audio_output="bluetooth"))

    assert res.status_code == 201
    body = res.json()
    assert body["result"] == speaker["result"]
    assert body["result"]["facts"]["timing"]["side"] == "behind"
    assert "audio_output" not in body and "sound" not in body["result"]
    row = db.get(PracticeAttemptModel, uuid.UUID(body["id"]))
    assert row is not None and row.audio_output == "bluetooth"


def test_tentativa_nao_limpa_e_bpm_limpo_novo(client: TestClient) -> None:
    client.post("/api/practice/attempts", json=attempt_body(bpm=80))
    slower = client.post("/api/practice/attempts", json=attempt_body(bpm=72)).json()
    assert slower["clean"] is True and slower["new_clean_bpm"] is False
    assert slower["clean_bpm_before"] == 80

    late = client.post("/api/practice/attempts", json=attempt_body(bpm=96, deviation=40.0)).json()
    assert late["clean"] is False and late["new_clean_bpm"] is False
    assert late["result"]["facts"]["reason"][0]["code"] == "time"

    faster = client.post("/api/practice/attempts", json=attempt_body(bpm=84)).json()
    assert faster["new_clean_bpm"] is True and faster["clean_bpm_before"] == 80


def test_lista_traz_bpm_limpo_primeira_limpa_e_ultima_tentativa(client: TestClient) -> None:
    client.post("/api/practice/attempts", json=attempt_body(bpm=76, deviation=40.0))
    first = client.post("/api/practice/attempts", json=attempt_body(bpm=80)).json()
    client.post("/api/practice/attempts", json=attempt_body(bpm=88))
    last = client.post("/api/practice/attempts", json=attempt_body(bpm=92, deviation=40.0)).json()
    client.post("/api/practice/attempts", json=attempt_body(n=1, bpm=100))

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
    body = attempt_body(played_ms=187.5 * 5, bars_played=1)
    res = client.post("/api/practice/attempts", json=body)

    assert res.status_code == 422
    assert res.json()["error"]["code"] == "practice_attempt_too_short"
    assert client.get("/api/practice/rudiments").json()["items"][15]["progress"]["attempts"] == 0


def test_tentativa_sem_batida_nao_e_guardada(client: TestClient) -> None:
    res = client.post("/api/practice/attempts", json=attempt_body(hits=[]))

    assert res.status_code == 422
    assert res.json()["error"]["code"] == "practice_attempt_no_hits"


def test_tentativa_invalida(client: TestClient) -> None:
    assert client.post("/api/practice/attempts", json=attempt_body(rudiment=41)).status_code == 422
    assert client.post("/api/practice/attempts", json=attempt_body(bpm=200)).status_code == 422
    assert (
        client.post("/api/practice/attempts", json=attempt_body(bars_played=5)).status_code == 422
    )
    bad_force = attempt_body(hits=[{"t": 1.0, "force": 1.5}])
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
    for k, (bpm, deviation) in enumerate(bpms):
        body = client.post(
            "/api/practice/attempts", json=attempt_body(bpm=bpm, deviation=deviation)
        )
        ids.append(body.json()["id"])
        _shift(db, ids[-1], base + timedelta(days=k))
    client.post("/api/practice/attempts", json=attempt_body(n=1, bpm=90))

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
    assert trends["timing"]["code"] in {"firmer", "looser", "same"}
    assert trends["dynamics"] == {"code": "ok", "missing": 0, "total": 3}
    assert trends["notes"]["attempts"] == 4
    assert len(trends["notes"]["positions"]) == 8


def test_lista_de_todos_os_rudimentos(client: TestClient) -> None:
    client.post("/api/practice/attempts", json=attempt_body(n=16, bpm=70))
    client.post("/api/practice/attempts", json=attempt_body(n=1, bpm=90))

    data = client.get("/api/practice/attempts").json()
    assert data["history"] is None
    assert [(i["rudiment"], i["bpm"]) for i in data["items"]] == [(1, 90), (16, 70)]
    assert all(i["new_clean_bpm"] for i in data["items"])


def test_resumo_do_treino(client: TestClient, db: Session) -> None:
    now = datetime.now(UTC)
    old = client.post("/api/practice/attempts", json=attempt_body(bpm=62)).json()
    _shift(db, old["id"], now - timedelta(days=60))
    client.post("/api/practice/attempts", json=attempt_body(bpm=70))
    client.post("/api/practice/attempts", json=attempt_body(bpm=96, deviation=40.0))
    client.post("/api/practice/attempts", json=attempt_body(n=1, bpm=90))

    res = client.get("/api/practice/summary?tz_offset=-180")
    assert res.status_code == 200
    s = res.json()
    today = (now - timedelta(hours=3)).date()
    assert s["today"] == today.isoformat()
    assert s["days"] == [{"day": today.isoformat(), "attempts": 3}]
    assert s["days_this_week"] == 1
    assert s["gain"]["bpm"] == 8 and s["gain"]["rudiments"] == 1
    assert s["gain"]["since"] == (today - timedelta(days=30)).isoformat()
    assert s["attempts_in_month"] == 3 and s["clean_in_month"] == 2
    assert s["rudiments_played"] == 2
    assert s["recent_rudiments"] == [1, 16]
    week_ms = 4 * 4 * 60000 / 70 + 4 * 4 * 60000 / 96 + 4 * 4 * 60000 / 90
    assert abs(s["played_ms_week"] - week_ms) < 0.2


def test_resumo_recusa_fuso_fora_do_limite(client: TestClient) -> None:
    assert client.get("/api/practice/summary?tz_offset=900").status_code == 422
