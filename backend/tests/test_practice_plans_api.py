"""`POST /api/practice/plans` (issue #327, ADR 0040): o plano da tentativa e o que fica guardado."""

import uuid
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.db.models import PracticePlanModel
from app.domain.practice.grid import expected_notes
from app.domain.rudiments import RUDIMENTS


def plan_body(n: int = 16, **extra: Any) -> dict[str, Any]:
    return {"rudiment": n, "bpm": 60, "bars": 4, "output": "speaker", **extra}


def test_plano_para_a_bateria_leva_os_bytes_do_perfil(client: TestClient) -> None:
    res = client.post("/api/practice/plans", json=plan_body(output="drum_midi", profile="td07"))

    assert res.status_code == 201
    plan = res.json()
    assert set(plan) == {"plan_id", "bpm", "slot_ms", "sounds", "notes"}
    assert (plan["bpm"], plan["slot_ms"]) == (60, 250)
    assert plan["sounds"][:2] == [
        {"t_ms": -4000, "kind": "click", "strong": True, "count_in": True, "midi": "99 39 7F"},
        {"t_ms": -4000, "kind": "rudiment", "strong": True, "count_in": True, "midi": "99 34 7F"},
    ]
    assert all(s["midi"] for s in plan["sounds"])
    assert plan["notes"][:2] == [
        {"k": 0, "t_ms": 0, "hand": "R", "accent": True},
        {"k": 1, "t_ms": 250, "hand": "L", "accent": False},
    ]


def test_plano_para_o_alto_falante_vem_sem_bytes(client: TestClient) -> None:
    plan = client.post("/api/practice/plans", json=plan_body(20)).json()

    assert not any("midi" in s for s in plan["sounds"])
    # O enfeite vai com o tipo dele: o filtro do microfone conta com o som próprio.
    assert {s["kind"] for s in plan["sounds"]} == {"click", "rudiment", "grace"}


# Flam (enfeite), Drag Paradiddle, Multiple Bounce Roll (rufo) e Triple Stroke Roll (tercina).
@pytest.mark.parametrize("n", [20, 36, 4, 5])
def test_as_notas_sao_as_da_avaliacao(client: TestClient, n: int) -> None:
    plan = client.post("/api/practice/plans", json=plan_body(n, bpm=97, bars=3)).json()

    assert [(e["k"], e["t_ms"], e["hand"], e["accent"]) for e in plan["notes"]] == [
        (e.k, e.t, e.hand, e.accent) for e in expected_notes(RUDIMENTS[n - 1], 97, 3)
    ]


def test_o_plano_fica_guardado_como_foi(client: TestClient, db: Session) -> None:
    drum = client.post(
        "/api/practice/plans", json=plan_body(output="drum_midi", profile="td07")
    ).json()
    speaker = client.post("/api/practice/plans", json=plan_body(20)).json()

    assert drum["plan_id"] != speaker["plan_id"]
    for plan, n, output, profile in (
        (drum, 16, "drum_midi", "td07"),
        (speaker, 20, "speaker", None),
    ):
        row = db.get(PracticePlanModel, uuid.UUID(plan["plan_id"]))
        assert row is not None
        assert (row.rudiment, row.bpm, row.bars) == (n, 60, 4)
        assert (row.output, row.profile, row.slot_ms) == (output, profile, plan["slot_ms"])
        assert row.sounds == plan["sounds"]
        assert row.notes == plan["notes"]


def test_bateria_que_o_app_nao_conhece(client: TestClient, db: Session) -> None:
    res = client.post("/api/practice/plans", json=plan_body(output="drum_midi", profile="dtx"))

    assert res.status_code == 422
    assert res.json()["error"]["code"] == "drum_profile_unknown"
    assert db.query(PracticePlanModel).count() == 0


@pytest.mark.parametrize(
    "extra",
    [
        {"output": "drum_midi"},
        {"profile": "td07"},
        {"output": "bluetooth"},
        {"rudiment": 41},
        {"bpm": 39},
        {"bars": 0},
        {"bars": 401},
        {"click": False},
    ],
)
def test_pedido_invalido(client: TestClient, extra: dict[str, Any]) -> None:
    assert client.post("/api/practice/plans", json=plan_body(**extra)).status_code == 422
