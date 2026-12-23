"""Tentativas da Prática como o celular manda (ADR 0040), para os testes que precisam de uma."""

from typing import Any

from fastapi.testclient import TestClient

URL = "/api/practice/attempts"
# O primeiro tempo: o `performance.now()` do celular não começa no zero.
T0_PERF = 10420.0


def make_plan(client: TestClient, output: str = "drum_midi", **extra: Any) -> dict[str, Any]:
    """A sequência, como o celular a pede antes de tocar."""
    body = {"rudiment": 16, "bpm": 80, "bars": 4, "output": output, **extra}
    if output == "drum_midi":
        body["profile"] = "td07"
    res = client.post("/api/practice/plans", json=body)
    assert res.status_code == 201
    plan: dict[str, Any] = res.json()
    return plan


def drum_raw(plan: dict[str, Any], late: float = 5.0, **extra: Any) -> dict[str, Any]:
    """O que o celular registra: cada som escrito 1 ms depois da hora e cada batida `late` ms
    depois da nota, na caixa, forte nos acentos."""
    return {
        "plan_id": plan["plan_id"],
        "input": "midi",
        "output": "drum_midi",
        "profile": "td07",
        "played_ms": 12000.0,
        "t0_perf_ms": T0_PERF,
        "sent": [
            {
                "i": i,
                "planned_ms": T0_PERF + s["t_ms"],
                "called_ms": T0_PERF + s["t_ms"] + 1,
                "done_ms": T0_PERF + s["t_ms"] + 13,
            }
            for i, s in enumerate(plan["sounds"])
        ],
        "hits": [
            {
                "perf_ms": T0_PERF + n["t_ms"] + late,
                "midi": f"99 26 {'72' if n['accent'] else '32'}",
                "packet_ms": 7120,
            }
            for n in plan["notes"]
        ],
        **extra,
    }


def play(
    client: TestClient,
    n: int = 16,
    bpm: int = 80,
    bars: int = 4,
    deviation: float = 0.0,
    **extra: Any,
) -> Any:
    """Uma tentativa inteira pela bateria, com cada batida `deviation` ms depois da nota."""
    plan = make_plan(client, rudiment=n, bpm=bpm, bars=bars)
    total = bars * 4 * 60000 / bpm
    return client.post(URL, json=drum_raw(plan, deviation, **{"played_ms": total, **extra}))
