"""O `POST /api/practice/attempts` do bruto (issue #328, ADR 0040): guarda, analisa e recalcula."""

import uuid
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.db.models import PracticeAttemptModel, PracticeAttemptRawModel
from app.domain.errors import ConflictError
from app.services.practice import PracticeService
from tests.test_practice_api import attempt_body

URL = "/api/practice/attempts"
T0_PERF = 10420.0
T0_CTX = 4.12
TAP_DB = -20.0


def make_plan(client: TestClient, output: str = "drum_midi", **extra: Any) -> dict[str, Any]:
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


def speaker_raw(plan: dict[str, Any], late: float = 5.0, **extra: Any) -> dict[str, Any]:
    delay = 61.0
    return {
        "plan_id": plan["plan_id"],
        "input": "microphone",
        "output": "speaker",
        "played_ms": 12000.0,
        "t0": {"ctx_s": T0_CTX},
        "clock": [
            {
                "perf_ms": 10512.0,
                "ctx_s": 3.75,
                "out_ctx_s": 3.71,
                "out_perf_ms": 10512.0,
                "output_latency_s": 0.012,
                "base_latency_s": 0.005,
            }
        ],
        "played": [
            {"i": i, "scheduled_ctx_s": T0_CTX + s["t_ms"] / 1000}
            for i, s in enumerate(plan["sounds"])
        ],
        "tap_db": TAP_DB,
        "hits": [
            {
                "ctx_s": T0_CTX + (n["t_ms"] + late + delay) / 1000,
                "level_db": TAP_DB + (8 if n["accent"] else 0),
                "mic_delay_ms": delay,
            }
            for n in plan["notes"]
        ],
        **extra,
    }


def raw_of(client: TestClient, output: str, **extra: Any) -> dict[str, Any]:
    plan = make_plan(client, output)
    return drum_raw(plan, **extra) if output == "drum_midi" else speaker_raw(plan, **extra)


def stored(db: Session, attempt_id: str) -> PracticeAttemptRawModel:
    row = db.get(PracticeAttemptRawModel, uuid.UUID(attempt_id))
    assert row is not None
    return row


# ---------------------------------------------------------------------------- os dois formatos


def test_bruto_pela_bateria(client: TestClient) -> None:
    res = client.post(URL, json=raw_of(client, "drum_midi"))

    assert res.status_code == 201
    body = res.json()
    assert (body["rudiment"], body["bpm"], body["input"]) == (16, 80, "midi")
    assert (body["bars_requested"], body["bars_played"], body["played_ms"]) == (4, 4, 12000)
    assert body["clock_sync"] == {
        "output": "drum_midi",
        "t0_ms": T0_PERF,
        "offset_ms": 0,
        "offset_source": "none",
        "sound_late_ms": 1,
        "sound_late_max_ms": 1,
        "output_delay_ms": None,
    }
    totals = body["result"]["totals"]
    assert (totals["mean_ms"], totals["missed"], totals["extras"]) == (5, 0, 0)
    assert body["clean"] is True
    assert body["result"]["measured"] == {"time": True, "force": "measured", "where_hit": True}
    note = body["result"]["notes"][0]
    # A peça sai do perfil da TD-07: a nota 38 (0x26) é a pele da caixa.
    assert (note["piece"], note["zone"]) == ("snare", "head")
    assert client.get(f"{URL}/{body['id']}").json() == body


def test_bruto_pelo_alto_falante(client: TestClient) -> None:
    res = client.post(URL, json=raw_of(client, "speaker"))

    assert res.status_code == 201
    body = res.json()
    assert body["input"] == "microphone"
    report = body["clock_sync"]
    assert report["t0_ms"] == pytest.approx(T0_CTX * 1000)
    assert (report["offset_ms"], report["offset_source"]) == (-61, "mic_delay")
    assert (report["sound_late_max_ms"], report["output_delay_ms"]) == (0, 40)
    assert body["result"]["totals"]["mean_ms"] == 5
    assert body["clean"] is True
    assert body["result"]["measured"] == {"time": True, "force": "estimated", "where_hit": False}
    assert client.get(f"{URL}/{body['id']}").json() == body


def test_microfone_sem_o_volume_do_toque_nao_mede_forca(client: TestClient) -> None:
    raw = raw_of(client, "speaker")
    del raw["tap_db"]

    body = client.post(URL, json=raw).json()
    assert body["result"]["measured"]["force"] is None
    assert body["result"]["totals"]["accents_strong"] is None


def test_mensagem_que_nao_e_batida_fica_so_no_bruto(client: TestClient, db: Session) -> None:
    raw = raw_of(client, "drum_midi")
    # A abertura do chimbal, a troca de kit no módulo e a nota solta.
    others = ["B9 04 40", "C9 31", "89 26 40"]
    raw["hits"] += [{"perf_ms": T0_PERF + 700, "midi": m} for m in others]

    body = client.post(URL, json=raw).json()
    assert body["result"]["totals"]["extras"] == 0
    assert [h["midi"] for h in stored(db, body["id"]).data["hits"][-3:]] == others


# ---------------------------------------------------------------------------- guardar e recalcular


@pytest.mark.parametrize("output", ["drum_midi", "speaker"])
def test_o_bruto_fica_intacto(client: TestClient, db: Session, output: str) -> None:
    raw = raw_of(client, output)
    # Um campo ausente continua ausente, e um nulo continua nulo.
    raw["hits"][0].pop("packet_ms" if output == "drum_midi" else "mic_delay_ms")
    if output == "drum_midi":
        raw["sent"][0]["done_ms"] = None

    body = client.post(URL, json=raw).json()
    row = stored(db, body["id"])
    assert row.data == raw
    assert str(row.plan_id) == raw["plan_id"]


@pytest.mark.parametrize("output", ["drum_midi", "speaker"])
def test_recalcular_do_bruto_da_o_mesmo_resultado(
    client: TestClient, db: Session, output: str
) -> None:
    raw = raw_of(client, output, late=12.0, played_ms=7000.0)
    before = client.post(URL, json=raw).json()
    # Estraga tudo o que sai do bruto: a conta tem de voltar igual só com ele.
    row = db.get(PracticeAttemptModel, uuid.UUID(before["id"]))
    assert row is not None
    hits = row.hits
    row.hits, row.clock_sync, row.clean = [], None, not row.clean
    row.result = {**row.result, "notes": [], "bars": []}
    row.played_ms, row.bars_played, row.analysis_version = 1.0, 1, 0
    db.commit()

    after = PracticeService(db).recalculate(row.id)
    assert after.model_dump(mode="json") == before
    assert client.get(f"{URL}/{before['id']}").json() == before
    db.refresh(row)
    assert row.hits == hits
    assert stored(db, before["id"]).data == raw


def test_tentativa_sem_bruto_nao_se_recalcula(client: TestClient, db: Session) -> None:
    body = client.post(URL, json=attempt_body()).json()

    assert body["clock_sync"] is None
    assert db.query(PracticeAttemptRawModel).count() == 0
    with pytest.raises(ConflictError) as err:
        PracticeService(db).recalculate(uuid.UUID(body["id"]))
    assert err.value.code == "practice_attempt_without_raw"


# ---------------------------------------------------------------------------- parar antes do fim


def test_parar_antes_do_fim(client: TestClient) -> None:
    """A 80 BPM o compasso tem 3 s: parou no meio do 3º, com 33 semicolcheias e meia."""
    raw = raw_of(client, "drum_midi", played_ms=6300.0)
    raw["hits"] = [h for h in raw["hits"] if h["perf_ms"] <= T0_PERF + 6300]
    body = client.post(URL, json=raw).json()

    assert (body["bars_requested"], body["bars_played"], body["played_ms"]) == (4, 3, 6300)
    assert body["result"]["totals"]["notes"] == 34
    assert body["result"]["totals"]["missed"] == 0


def test_fim_exato_do_compasso_nao_comeca_o_seguinte(client: TestClient) -> None:
    body = client.post(URL, json=raw_of(client, "drum_midi", played_ms=6000.0)).json()
    assert body["bars_played"] == 2


def test_tocado_nao_passa_da_duracao_do_plano(client: TestClient) -> None:
    body = client.post(URL, json=raw_of(client, "drum_midi", played_ms=12080.0)).json()
    assert (body["bars_played"], body["played_ms"]) == (4, 12000)


# ---------------------------------------------------------------------------- recusas


def refused(client: TestClient, db: Session, raw: dict[str, Any]) -> str:
    res = client.post(URL, json=raw)
    assert res.status_code == 422
    assert db.query(PracticeAttemptModel).count() == 0
    assert db.query(PracticeAttemptRawModel).count() == 0
    code: str = res.json()["error"]["code"]
    return code


@pytest.mark.parametrize(
    ("extra", "code"),
    [
        ({"plan_id": str(uuid.uuid4())}, "practice_plan_unknown"),
        ({"profile": "dtx"}, "practice_plan_mismatch"),
        ({"sent": [{"i": 9999, "planned_ms": 0, "called_ms": 0}]}, "practice_plan_mismatch"),
        ({"calibration_id": str(uuid.uuid4())}, "practice_calibration_unknown"),
        ({"played_ms": 900.0}, "practice_attempt_too_short"),
        ({"hits": []}, "practice_attempt_no_hits"),
        # Só o pedal do chimbal: chegou mensagem, mas nenhuma batida.
        ({"hits": [{"perf_ms": T0_PERF, "midi": "99 2C 40"}]}, "practice_attempt_no_hits"),
        ({"output": "speaker"}, "validation_error"),
        ({"output": "bluetooth"}, "validation_error"),
        ({"output": 3}, "validation_error"),
        ({"input": "microphone"}, "validation_error"),
        ({"hits": [{"perf_ms": 0, "midi": "99 2"}]}, "validation_error"),
        ({"hits": [{"perf_ms": 0, "midi": "99 26 69", "piece": "snare"}]}, "validation_error"),
    ],
)
def test_bruto_recusado(client: TestClient, db: Session, extra: dict[str, Any], code: str) -> None:
    assert refused(client, db, {**raw_of(client, "drum_midi"), **extra}) == code


def test_plano_do_alto_falante_nao_serve_para_a_bateria(client: TestClient, db: Session) -> None:
    raw = {**raw_of(client, "drum_midi"), "plan_id": make_plan(client, "speaker")["plan_id"]}
    assert refused(client, db, raw) == "practice_plan_mismatch"


def test_corpo_que_nao_e_objeto(client: TestClient) -> None:
    assert client.post(URL, json=[1, 2]).json()["error"]["code"] == "validation_error"
