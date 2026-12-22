"""A 0022 leva as tentativas guardadas com nomes em português para os nomes em inglês (#321).

`data/practice_attempts_0021.json` são 3 tentativas analisadas e guardadas pela v1.36.3, a última
versão com o formato antigo: pela bateria no alto-falante (sem os campos que entraram na #296, como
as primeiras que foram guardadas), pela bateria com o som por Bluetooth e pelo microfone.
"""

import json
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from alembic import command
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.config import Settings
from app.db.engine import make_engine
from app.main import create_app
from tests.conftest import alembic_config
from tests.test_practice_api import attempt_body

OLD: list[dict[str, Any]] = json.loads(
    (Path(__file__).parent / "data" / "practice_attempts_0021.json").read_text(encoding="utf-8")
)
JSON_COLUMNS = ("hits", "result")
# O que já era igual nos dois formatos: o que é símbolo, o nome do tom e os códigos dos fatos.
SAME_NAMES = {"t", "t_ms", "k", "pos", "ms", "extras", "R", "L", "tom1", "speaker", "bluetooth"} | {
    "on_click",
    "ahead",
    "behind",
    "loose",
    "firm",
    "spread",
    "same",
    "rushed",
    "rushed_end",
    "dragged_end",
    "dragged",
    "left_late",
    "left_early",
    "ok",
    "escapes",
    "time",
    "strong_misplaced",
    "weak_accents",
    "extra_strong",
    "weak",
    "even",
    "some",
    "uneven",
}


def rows(settings: Settings) -> list[dict[str, Any]]:
    """As tentativas como estão no banco, com o JSON aberto."""
    engine = make_engine(settings.database_url)
    try:
        with engine.connect() as conn:
            found = conn.execute(text("SELECT * FROM practice_attempts ORDER BY created_at"))
            return [
                {k: json.loads(v) if k in JSON_COLUMNS else v for k, v in row._mapping.items()}
                for row in found
            ]
    finally:
        engine.dispose()


def numbers(data: Any) -> Iterator[Any]:
    """Tudo o que não é texto, na ordem em que aparece: a migration não mexe em nada disso."""
    if isinstance(data, dict):
        data = list(data.values())
    if isinstance(data, list):
        for item in data:
            yield from numbers(item)
    elif not isinstance(data, str):
        yield data


def names(data: Any) -> Iterator[str]:
    """As chaves e os valores de texto."""
    if isinstance(data, dict):
        yield from data
        data = list(data.values())
    if isinstance(data, list):
        for item in data:
            yield from names(item)
    elif isinstance(data, str):
        yield data


@pytest.fixture
def old_db(settings: Settings) -> Settings:
    """Um banco na 0021 com as tentativas no formato antigo."""
    command.upgrade(alembic_config(settings.database_url), "0021")
    engine = make_engine(settings.database_url)
    try:
        with engine.begin() as conn:
            for attempt in OLD:
                conn.execute(
                    text(
                        f"INSERT INTO practice_attempts ({', '.join(attempt)})"
                        f" VALUES ({', '.join(f':{k}' for k in attempt)})"
                    ),
                    {**attempt, **{k: json.dumps(attempt[k]) for k in JSON_COLUMNS}},
                )
    finally:
        engine.dispose()
    return settings


def test_0022_troca_os_nomes_e_nenhum_numero(old_db: Settings) -> None:
    command.upgrade(alembic_config(old_db.database_url), "0022")

    new = rows(old_db)
    assert [r["input"] for r in new] == ["midi", "midi", "microphone"]
    for before, after in zip(OLD, new, strict=True):
        assert list(numbers(after["result"])) == list(numbers(before["result"]))
        assert list(numbers(after["hits"])) == list(numbers(before["hits"]))
        assert after["analysis_version"] == 1
    first = new[0]["hits"][0]
    assert (first["piece"], first["zone"]) == ("snare", "head")
    assert {h.get("piece") for h in new[0]["hits"]} == {
        None,
        "snare",
        "tom1",
        "hihat",
        "ride",
        "kick",
        "crash",
        "crash2",
    }
    assert {h.get("zone") for h in new[0]["hits"]} == {None, "head", "rim"}


def test_0022_nao_deixa_nome_antigo(old_db: Settings) -> None:
    command.upgrade(alembic_config(old_db.database_url), "0022")

    for before, after in zip(OLD, rows(old_db), strict=True):
        for column in JSON_COLUMNS:
            kept = set(names(after[column])) & set(names(before[column]))
            assert kept <= SAME_NAMES, kept - SAME_NAMES


def test_tentativa_antiga_abre_no_historico_e_no_resultado(old_db: Settings) -> None:
    command.upgrade(alembic_config(old_db.database_url), "head")

    with TestClient(create_app(old_db, job_handlers={})) as client:
        listed = client.get("/api/practice/attempts").json()["items"]
        history = client.get("/api/practice/attempts?rudiment=16").json()["history"]
        opened = [client.get(f"/api/practice/attempts/{i['id']}").json() for i in listed]

    # Sem bruto, ficam como estão (0024).
    assert all(attempt["clock_sync"] is None for attempt in opened)
    assert history["attempts"] == 2
    assert history["trends"]["notes"]["attempts"] == 2
    assert history["trends"]["hands"] is not None and history["trends"]["timing"] is not None
    # Da mais nova à mais antiga.
    for before, item, attempt in zip(reversed(OLD), listed, opened, strict=True):
        was = before["result"]["tentativa"]
        assert item["pct_in_time"] == was["pct_no_tempo"]
        assert item["firmness_ms"] == was["firmeza_ms"]
        assert (item["right_ms"], item["left_ms"]) == (
            was["direita"]["media_ms"],
            was["esquerda"]["media_ms"],
        )
        assert (item["accents"], item["accents_strong"], item["strong_misplaced"]) == (
            was["acentos"],
            was["acentos_fortes"],
            was["fortes_fora"],
        )
        result = attempt["result"]
        assert result["totals"]["pct_in_time"] == was["pct_no_tempo"]
        assert result["totals"]["clean"] is was["limpa"]
        assert [n["deviation_ms"] for n in result["notes"]] == [
            n["desvio_ms"] for n in before["result"]["notas"]
        ]
        assert len(result["bars"]) == len(before["result"]["compassos"])
        assert result["facts"]["timing"]["code"] == before["result"]["fatos"]["tempo"]["codigo"]
    # A que não tinha os campos da #296 abre com os padrões deles.
    assert opened[-1]["result"]["totals"]["criterion_pct"] == 90
    # O bloco do som (#329) não vai mais na resposta, mas continua no banco.
    assert all("sound" not in attempt["result"] for attempt in opened)
    kept = rows(old_db)[1]["result"]["sound"]
    assert kept["delay_ms"] == OLD[1]["result"]["som"]["atraso_ms"]


def test_tentativas_das_duas_versoes_da_analise_convivem(old_db: Settings) -> None:
    """As da versão 1 (com a correção de atraso) ficam como estão, no meio das novas (#329)."""
    command.upgrade(alembic_config(old_db.database_url), "head")
    before = rows(old_db)

    with TestClient(create_app(old_db, job_handlers={})) as client:
        new = client.post("/api/practice/attempts", json=attempt_body()).json()
        listed = client.get("/api/practice/attempts?rudiment=16").json()
        opened = [client.get(f"/api/practice/attempts/{i['id']}").json() for i in listed["items"]]
        summary = client.get("/api/practice/summary")
        rudiments = client.get("/api/practice/rudiments").json()["items"]

    assert [attempt["analysis_version"] for attempt in opened] == [2, 1, 1]
    history = listed["history"]
    assert history["attempts"] == 3 and history["trends"]["notes"]["attempts"] == 3
    assert history["trends"]["timing"] is not None and history["trends"]["hands"] is not None
    assert summary.status_code == 200 and summary.json()["rudiments_played"] >= 1
    progress = rudiments[15]["progress"]
    assert progress["attempts"] == 3 and progress["last_attempt"]["id"] == new["id"]
    assert [r for r in rows(old_db) if r["analysis_version"] == 1] == before


def test_0022_downgrade_devolve_o_formato_antigo(old_db: Settings) -> None:
    config = alembic_config(old_db.database_url)
    before = rows(old_db)
    command.upgrade(config, "0022")
    command.downgrade(config, "0021")

    assert rows(old_db) == before
    command.upgrade(config, "head")


def test_0024_ida_e_volta_nao_mexe_nas_tentativas(old_db: Settings) -> None:
    config = alembic_config(old_db.database_url)
    command.upgrade(config, "0023")
    before = rows(old_db)
    command.upgrade(config, "0024")
    assert [{k: v for k, v in r.items() if k != "clock_sync"} for r in rows(old_db)] == before
    command.downgrade(config, "0023")

    assert rows(old_db) == before
