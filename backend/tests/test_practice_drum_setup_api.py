"""`/api/practice/drums/setup` (issue #331, ADR 0040): a conversa com o celular no meio."""

import uuid
from collections.abc import Mapping
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import PracticeDrumSetupModel
from app.domain.practice.drums import registry
from app.domain.practice.drums.profile import DrumSetup, SetupStep
from app.domain.practice.drums.td07 import Td07Profile
from tests.td07_fake import FACTORY_ORIGINALS, FACTORY_TIMBRES, READY, FakeTd07

URL = "/api/practice/drums/setup"
KIT_12 = ["C9 0B"]


def ask(client: TestClient, **body: Any) -> dict[str, Any]:
    res = client.post(URL, json={"device_name": "TD-07", "replies": [], **body})
    assert res.status_code == 200, res.text
    out: dict[str, Any] = res.json()
    return out


def deliver(drum: FakeTd07, step: dict[str, Any]) -> list[str]:
    """O celular: manda cada mensagem e junta as respostas, sem entender nenhuma."""
    return [r.hex(" ").upper() for m in step["send"] for r in drum.receive(bytes.fromhex(m))]


def prepare(client: TestClient, drum: FakeTd07, max_steps: int = 40) -> list[dict[str, Any]]:
    steps = [ask(client)]
    while not steps[-1]["done"]:
        assert len(steps) < max_steps
        steps.append(ask(client, session=steps[-1]["session"], replies=deliver(drum, steps[-1])))
    return steps


def error_of(client: TestClient, drum: FakeTd07) -> dict[str, Any]:
    """Vai até a rota recusar."""
    step = ask(client)
    for _ in range(40):
        body = {
            "device_name": "TD-07",
            "session": step["session"],
            "replies": deliver(drum, step),
        }
        res = client.post(URL, json=body)
        if res.status_code != 200:
            assert res.status_code == 409
            # Perguntar de novo dá o mesmo erro, sem voltar a mexer na bateria.
            assert client.post(URL, json=body).json() == res.json()
            error: dict[str, Any] = res.json()["error"]
            return error
        step = res.json()
        assert not step["done"]
    raise AssertionError("não acabou")


def test_conversa_completa(client: TestClient, db: Session) -> None:
    drum = FakeTd07(kit=12)
    steps = prepare(client, drum)

    assert steps[0] == {
        "profile": "td07",
        "session": steps[0]["session"],
        "send": ["F0 41 10 00 00 00 75 11 00 00 00 00 00 00 00 01 7F F7"],
        "await_replies": 1,
        "timeout_ms": 2000,
        "wait_ms": 0,
        "restore": [],
        "done": False,
    }
    assert {s["session"] for s in steps} == {steps[0]["session"]}
    assert (steps[-1]["send"], steps[-1]["restore"]) == ([], KIT_12)
    assert (drum.kit, drum.sounds) == (50, READY)

    row = db.scalars(select(PracticeDrumSetupModel)).one()
    assert (row.profile, row.device_name, row.done) == ("td07", "TD-07", True)
    assert row.originals == {"kit": 11, **FACTORY_ORIGINALS}


def test_o_que_desfaz_esta_no_banco_antes_de_a_bateria_mudar(
    client: TestClient, db: Session
) -> None:
    drum = FakeTd07(kit=12)
    step = ask(client)
    while step["send"] != ["C9 31"]:
        step = ask(client, session=step["session"], replies=deliver(drum, step))

    # O celular recebeu a troca e ainda não mandou.
    assert drum.kit == 12
    row = db.get(PracticeDrumSetupModel, uuid.UUID(step["session"]))
    assert row is not None
    assert row.originals["kit"] == 11
    assert step["restore"] == KIT_12


def test_resposta_que_nao_confere_repete_a_leitura(client: TestClient) -> None:
    drum = FakeTd07(kit=12, break_replies={1}, lose_replies={4})
    steps = prepare(client, drum)
    assert steps[1]["send"] == steps[2]["send"]
    assert (drum.kit, drum.sounds) == (50, READY)


def test_queda_do_bluetooth_no_meio_volta_ao_kit_certo(client: TestClient) -> None:
    drum = FakeTd07(kit=12)
    step = ask(client)
    while drum.kit != 50:
        step = ask(client, session=step["session"], replies=deliver(drum, step))
        if step["send"] == ["C9 31"]:
            deliver(drum, step)

    # A conversa morreu aí. Ao conectar de novo, a bateria já está no kit 50.
    last = prepare(client, drum)[-1]
    assert last["restore"] == KIT_12
    # E de novo, com o preparo inteiro.
    assert prepare(client, drum)[-1]["restore"] == KIT_12


def test_conversa_que_nem_comecou_nao_esquece_o_kit(client: TestClient) -> None:
    drum = FakeTd07(kit=12)
    prepare(client, drum)
    ask(client)
    assert prepare(client, drum)[-1]["restore"] == KIT_12


def test_som_trocado_no_app_nao_perde_o_de_antes(client: TestClient, db: Session) -> None:
    drum = FakeTd07(kit=12)
    prepare(client, drum)
    # O clique de uma versão anterior do app (#350).
    drum.kit = 12
    drum.set_timbre("bow", 39)
    prepare(client, drum)
    assert drum.sounds == READY
    rows = db.scalars(select(PracticeDrumSetupModel)).all()
    assert [r.originals for r in rows] == [{"kit": 11, **FACTORY_ORIGINALS}] * 2


def test_preparo_guardado_antes_do_ajuste_continua_valendo(client: TestClient, db: Session) -> None:
    """O banco do teste da #346: o preparo de lá só guardou os timbres (#362)."""
    drum = FakeTd07(kit=12)
    prepare(client, drum)
    row = db.scalars(select(PracticeDrumSetupModel)).one()
    row.originals = {"kit": 11, **FACTORY_TIMBRES}
    db.commit()

    drum.set_timbre("bow", 39)
    drum.set_timbre("bell", 41)
    last = prepare(client, drum)[-1]
    assert last["restore"] == KIT_12
    assert (drum.kit, drum.sounds) == (50, READY)
    newest = db.get(PracticeDrumSetupModel, uuid.UUID(last["session"]))
    assert newest is not None
    assert newest.originals == {"kit": 11, **FACTORY_TIMBRES}


def test_bateria_que_para_de_responder(client: TestClient) -> None:
    drum = FakeTd07(kit=12, lose_replies=set(range(100)))
    error = error_of(client, drum)
    assert error["code"] == "drum_setup_no_reply"
    assert drum.kit == 12


def test_bateria_que_nao_aceita_os_sons(client: TestClient) -> None:
    drum = FakeTd07(kit=12, ignore_writes=100)
    assert error_of(client, drum)["code"] == "drum_setup_rejected"
    assert drum.kit == 12


def test_repetir_o_pedido_depois_do_fim_da_o_mesmo_passo(client: TestClient) -> None:
    last = prepare(client, FakeTd07())[-1]
    assert ask(client, session=last["session"]) == last


@pytest.mark.parametrize("name", ["", "Bateria", "DTX6K-X"])
def test_aparelho_sem_perfil_acaba_no_primeiro_passo(
    client: TestClient, db: Session, name: str
) -> None:
    assert ask(client, device_name=name) == {
        "profile": None,
        "session": None,
        "send": [],
        "await_replies": 0,
        "timeout_ms": 0,
        "wait_ms": 0,
        "restore": [],
        "done": True,
    }
    assert db.scalars(select(PracticeDrumSetupModel)).all() == []


def test_perfil_sem_preparo_acaba_no_primeiro_passo(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    class NoSetup(Td07Profile):
        def setup(self, originals: Mapping[str, int]) -> DrumSetup:
            yield SetupStep(done=True)

    monkeypatch.setattr(registry, "PROFILES", (NoSetup(),))
    step = ask(client)
    assert (step["profile"], step["send"], step["restore"], step["done"]) == ("td07", [], [], True)


def test_preparo_desconhecido(client: TestClient) -> None:
    res = client.post(URL, json={"device_name": "TD-07", "session": str(uuid.uuid4())})
    assert res.status_code == 404
    assert res.json()["error"]["code"] == "drum_setup_not_found"


def test_resposta_que_nao_e_hexadecimal(client: TestClient) -> None:
    res = client.post(URL, json={"device_name": "TD-07", "replies": ["F0 4"]})
    assert res.status_code == 422
