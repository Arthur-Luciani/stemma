"""`/api/practice/calibrations` (#330 e #349, ADR 0040): a rodada, a conta e o uso na tentativa."""

import uuid
from collections.abc import Callable
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.db.models import PracticeAttemptModel, PracticeCalibrationModel
from app.services.practice import PracticeService
from tests.test_practice_raw_api import drum_raw, make_plan, speaker_raw

URL = "/api/practice/calibrations"
ATTEMPTS = "/api/practice/attempts"
START_PERF = 5230.0
START_CTX = 1.5


def round_of(client: TestClient, profile: str | None = "td07") -> dict[str, Any]:
    res = client.get(f"{URL}/plan", params={"profile": profile} if profile else {})
    assert res.status_code == 200
    plan: dict[str, Any] = res.json()
    return plan


def drum_round(
    client: TestClient, delay: float = 42.0, hand: float = 4, **extra: Any
) -> dict[str, Any]:
    """O que o celular registra na rodada: cada batida chega `delay` ms depois do clique dela, com
    a mão variando `hand` ms para cada lado."""
    plan = round_of(client)
    return {
        "output": "drum_midi",
        "profile": "td07",
        "sent": [
            {
                "i": i,
                "planned_ms": START_PERF + s["t_ms"],
                "called_ms": START_PERF + s["t_ms"] + 1,
                "done_ms": START_PERF + s["t_ms"] + 13,
            }
            for i, s in enumerate(plan["sounds"])
        ],
        "hits": [
            {"perf_ms": START_PERF + t + delay + hand * (i % 3 - 1), "midi": "99 26 50"}
            for i, t in enumerate(plan["taps"])
        ],
        **extra,
    }


def speaker_round(
    client: TestClient, delay: float = 61.0, mic_delay: float = 58.0, hand: float = 0
) -> dict[str, Any]:
    plan = round_of(client, None)
    return {
        "output": "speaker",
        "played": [
            {"i": i, "scheduled_ctx_s": START_CTX + s["t_ms"] / 1000}
            for i, s in enumerate(plan["sounds"])
        ],
        "hits": [
            {
                "ctx_s": START_CTX + (t + delay + hand * (i % 3 - 1)) / 1000,
                "level_db": -20.0,
                "mic_delay_ms": mic_delay,
            }
            for i, t in enumerate(plan["taps"])
        ],
    }


def calibrate(client: TestClient, body: dict[str, Any]) -> dict[str, Any]:
    res = client.post(URL, json=body)
    assert res.status_code == 201, res.text
    out: dict[str, Any] = res.json()
    return out


# ---------------------------------------------------------------------------- a rodada


def test_a_rodada_traz_a_guia_com_os_bytes_da_bateria(client: TestClient) -> None:
    plan = round_of(client)

    assert (len(plan["sounds"]), len(plan["taps"]), plan["tap_on"]) == (16, 12, "click")
    first = plan["sounds"][0]
    assert first == {
        "t_ms": 0,
        "kind": "click",
        "strong": True,
        "count_in": True,
        "midi": "99 39 7F",
    }
    # Um clique por tempo, a 80 BPM: quatro para ouvir, e a batida junto com os outros doze.
    assert [s["t_ms"] for s in plan["sounds"]] == [750 * i for i in range(16)]
    assert plan["taps"] == [s["t_ms"] for s in plan["sounds"] if not s["count_in"]]


def test_a_rodada_do_alto_falante_vem_sem_bytes(client: TestClient) -> None:
    plan = round_of(client, None)
    assert not any("midi" in s for s in plan["sounds"])
    # Um clique a cada 2 tempos, a 70 BPM, e a batida no meio: o microfone ouve os dois.
    assert (len(plan["sounds"]), len(plan["taps"]), plan["tap_on"]) == (13, 12, "gap")
    assert plan["sounds"][1]["t_ms"] == pytest.approx(1714.3, abs=0.1)
    assert plan["taps"][0] == pytest.approx(857.1, abs=0.1)


def test_rodada_de_bateria_desconhecida(client: TestClient) -> None:
    res = client.get(f"{URL}/plan", params={"profile": "dtx"})
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "drum_profile_unknown"


# ---------------------------------------------------------------------------- calibrar


def test_calibrar_pela_bateria(client: TestClient, db: Session) -> None:
    raw = drum_round(client)
    # O pedal do chimbal e a troca de kit no módulo não são batidas.
    raw["hits"] += [{"perf_ms": START_PERF + 900, "midi": m} for m in ("99 2C 40", "C9 31")]
    out = calibrate(client, raw)

    assert set(out) == {"id", "constant_ms", "spread_ms"}
    assert (out["constant_ms"], out["spread_ms"]) == (-42, 3.4)
    row = db.get(PracticeCalibrationModel, uuid.UUID(out["id"]))
    assert row is not None
    assert (row.output, row.profile, row.constant_ms) == ("drum_midi", "td07", -42)
    assert row.data == raw


def test_calibrar_pelo_alto_falante(client: TestClient, db: Session) -> None:
    raw = speaker_round(client)
    out = calibrate(client, raw)

    # A das batidas (61), sem somar o atraso que o microfone mediu (58).
    assert (out["constant_ms"], out["spread_ms"]) == (-61, 0)
    row = db.get(PracticeCalibrationModel, uuid.UUID(out["id"]))
    assert row is not None
    assert (row.output, row.profile, row.data) == ("speaker", None, raw)


def test_o_atraso_do_microfone_nao_come_a_folga_de_quem_bate_atrasado(
    client: TestClient, db: Session
) -> None:
    """No celular o som leva mais de meio segundo até o microfone (550 ms). Uma batida 150 ms
    depois do meio chega 700 ms depois dele: sem descontar, cairia fora da faixa aceita."""
    raw = speaker_round(client, delay=700, mic_delay=550)
    without = {**raw, "hits": [{**h, "mic_delay_ms": None} for h in raw["hits"]]}
    assert refused(client, db, without)["code"] == "practice_calibration_off_beat"

    out = calibrate(client, raw)
    assert (out["constant_ms"], out["spread_ms"]) == (-700, 0)


def refused(client: TestClient, db: Session, body: dict[str, Any]) -> dict[str, str]:
    res = client.post(URL, json=body)
    assert res.status_code == 422
    assert db.query(PracticeCalibrationModel).count() == 0
    error: dict[str, str] = res.json()["error"]
    return error


def test_poucas_batidas(client: TestClient, db: Session) -> None:
    raw = drum_round(client)
    raw["hits"] = raw["hits"][:5]

    assert refused(client, db, raw) == {
        "code": "practice_calibration_few_taps",
        "message": "Batidas de menos para calibrar: 5 de 12. Calibre de novo, batendo uma vez"
        " junto com cada clique.",
    }


def test_na_bateria_quem_bate_entre_os_cliques_ouve_como_se_faz(
    client: TestClient, db: Session
) -> None:
    raw = drum_round(client, delay=375 + 42)
    assert refused(client, db, raw) == {
        "code": "practice_calibration_off_beat",
        "message": "As batidas caíram longe dos cliques. Calibre de novo, batendo uma vez junto com"
        " cada clique.",
    }


def test_no_microfone_quem_bate_junto_com_o_clique_ouve_como_se_faz(
    client: TestClient, db: Session
) -> None:
    raw = speaker_round(client)
    raw["hits"] = [
        {"ctx_s": p["scheduled_ctx_s"] + 0.061, "level_db": -20.0, "mic_delay_ms": 58.0}
        for p in raw["played"]
    ]
    error = refused(client, db, raw)
    assert error["code"] == "practice_calibration_off_beat"
    assert "entre um clique e o outro" in error["message"]


@pytest.mark.parametrize(
    ("round_", "how"),
    [(drum_round, "junto com cada clique"), (speaker_round, "entre um clique e o outro")],
)
def test_a_rodada_irregular_e_recusada_e_a_anterior_continua_valendo(
    client: TestClient, db: Session, round_: Callable[..., dict[str, Any]], how: str
) -> None:
    """O desvio padrão de `hand` para cada lado, em 12 batidas, é 0,853 de `hand` (#349)."""
    good = calibrate(client, round_(client, hand=29))
    assert good["spread_ms"] == 24.7

    res = client.post(URL, json=round_(client, hand=30))
    assert res.status_code == 422
    assert res.json()["error"] == {
        "code": "practice_calibration_irregular",
        "message": "As batidas variaram demais: ±25,6 ms, e o limite é ±25 ms. Calibre de novo,"
        f" batendo uma vez {how}.",
    }
    # Só a boa está guardada, do jeito que estava.
    row = db.query(PracticeCalibrationModel).one()
    assert (str(row.id), row.constant_ms) == (good["id"], good["constant_ms"])


@pytest.mark.parametrize(
    ("extra", "code"),
    [
        ({"hits": []}, "practice_calibration_few_taps"),
        ({"profile": "dtx"}, "drum_profile_unknown"),
        ({"sent": []}, "validation_error"),
        ({"output": "speaker"}, "validation_error"),
        ({"output": "bluetooth"}, "validation_error"),
        ({"constant_ms": -42}, "validation_error"),
    ],
)
def test_rodada_recusada(client: TestClient, db: Session, extra: dict[str, Any], code: str) -> None:
    assert refused(client, db, drum_round(client, **extra))["code"] == code


# ---------------------------------------------------------------------------- na tentativa


def test_a_tentativa_usa_a_constante_da_calibracao(client: TestClient) -> None:
    calibration = calibrate(client, drum_round(client))
    plan = make_plan(client)

    # Toca 5 ms atrasado, com as batidas chegando 42 ms depois.
    without = client.post(ATTEMPTS, json=drum_raw(plan, late=47)).json()
    raw = drum_raw(plan, late=47, calibration_id=calibration["id"])
    body = client.post(ATTEMPTS, json=raw).json()

    assert without["result"]["totals"]["mean_ms"] == 47
    assert without["clean"] is False
    assert (body["clock_sync"]["offset_ms"], body["clock_sync"]["offset_source"]) == (
        -42,
        "calibration",
    )
    assert body["result"]["totals"]["mean_ms"] == 5
    assert body["clean"] is True


def test_no_microfone_a_constante_so_vale_sem_o_atraso_medido(client: TestClient) -> None:
    calibration = calibrate(client, speaker_round(client))
    raw = speaker_raw(make_plan(client, "speaker"), calibration_id=calibration["id"])

    measured = client.post(ATTEMPTS, json=raw).json()
    for hit in raw["hits"]:
        del hit["mic_delay_ms"]
    unmeasured = client.post(ATTEMPTS, json=raw).json()

    assert measured["clock_sync"]["offset_source"] == "mic_delay"
    assert unmeasured["clock_sync"]["offset_source"] == "calibration"
    for body in (measured, unmeasured):
        assert body["clock_sync"]["offset_ms"] == -61
        assert body["result"]["totals"]["mean_ms"] == 5


@pytest.mark.parametrize("output", ["drum_midi", "speaker"])
def test_calibracao_de_outra_saida(client: TestClient, db: Session, output: str) -> None:
    if output == "drum_midi":
        other = calibrate(client, speaker_round(client))
        raw = drum_raw(make_plan(client), calibration_id=other["id"])
    else:
        other = calibrate(client, drum_round(client))
        raw = speaker_raw(make_plan(client, "speaker"), calibration_id=other["id"])

    res = client.post(ATTEMPTS, json=raw)
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "practice_calibration_mismatch"
    assert db.query(PracticeAttemptModel).count() == 0


def test_recalcular_usa_a_calibracao_da_tentativa(client: TestClient, db: Session) -> None:
    """Calibrar de novo não mexe nas tentativas de antes, nem ao recalcular."""
    first = calibrate(client, drum_round(client))
    raw = drum_raw(make_plan(client), late=47, calibration_id=first["id"])
    before = client.post(ATTEMPTS, json=raw).json()
    second = calibrate(client, drum_round(client, delay=80))
    assert second["id"] != first["id"] and second["constant_ms"] == -80

    after = PracticeService(db).recalculate(uuid.UUID(before["id"]))
    assert after.model_dump(mode="json") == before
