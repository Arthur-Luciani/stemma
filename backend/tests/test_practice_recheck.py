"""Refazer a conta das tentativas de um banco sem mudá-lo (#359)."""

import hashlib
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app import cli
from app.config import Settings
from app.db.models import PracticeAttemptModel
from app.domain.errors import NotFoundError
from app.services.backup import backup_database
from app.services.practice_recheck import recheck, table
from tests.practice_attempts import URL, drum_raw, make_plan


def _moderate(client: TestClient) -> str:
    """Acentos com 76 de 127 (0,60) sobre 32 (0,25): fracos no corte fixo de antes."""
    raw = drum_raw(make_plan(client))
    for hit in raw["hits"]:
        accent = hit["midi"].endswith("72")
        hit["midi"] = f"99 26 {'4C' if accent else '20'}"
    res = client.post(URL, json=raw)
    assert res.status_code == 201
    attempt_id: str = res.json()["id"]
    return attempt_id


def _snapshot(folder: Path) -> dict[str, str]:
    return {f.name: hashlib.sha256(f.read_bytes()).hexdigest() for f in folder.iterdir()}


@pytest.fixture
def saved(client: TestClient, db: Session, settings: Settings, tmp_path: Path) -> Path:
    """Um banco guardado com uma tentativa julgada pela regra de antes."""
    _moderate(client)
    row = db.query(PracticeAttemptModel).one()
    totals = {k: v for k, v in row.result["totals"].items() if k != "force_ok"}
    totals |= {"accents_strong": 0, "strong_threshold": 0.66, "clean": False}
    row.result = {**row.result, "totals": totals}
    row.clean, row.analysis_version = False, 2
    db.commit()
    folder = tmp_path / "guardar"
    folder.mkdir()
    return backup_database(settings.database_url, folder / "stemma.db")


def test_refaz_com_a_regra_de_agora_sem_mudar_o_banco(saved: Path) -> None:
    before = _snapshot(saved.parent)

    [check] = recheck(saved)

    assert (check.rudiment, check.bpm, check.accents) == (16, 80, 16)
    assert (check.before.accents_strong, check.before.clean) == (0, False)
    assert (check.after.accents_strong, check.after.strong_misplaced) == (16, 0)
    assert check.after.threshold == pytest.approx(1.7 * 32 / 127, abs=0.001)
    assert check.after.clean and check.force_ok and check.exact
    assert _snapshot(saved.parent) == before


def test_o_comando_mostra_antes_e_depois(saved: Path, capsys: pytest.CaptureFixture[str]) -> None:
    assert cli.main(["practice-recheck", "--db", str(saved)]) == 0

    out = capsys.readouterr().out.splitlines()
    assert len(out) == 3
    assert "0/16 +0" in out[1] and "16/16 +0" in out[1] and "0.428" in out[1]
    assert out[2] == "Tentativas: 1. A força passa em 1 e está exata em 1."


def test_banco_que_nao_existe(tmp_path: Path) -> None:
    with pytest.raises(NotFoundError):
        recheck(tmp_path / "nada.db")
    assert cli.main(["practice-recheck", "--db", str(tmp_path / "nada.db")]) == 1


def test_sem_tentativas_a_tabela_so_tem_o_cabecalho() -> None:
    assert len(table([]).splitlines()) == 2
