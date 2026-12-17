"""Demo com carga inicial (docs/demo): carga, export de volta e a busca fixa dos prints."""

import base64
from datetime import UTC, datetime
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.cli import main as cli_main
from app.config import Settings
from app.db.engine import make_engine, make_sessionmaker
from app.domain.enums import STEMS, SessionState
from app.domain.errors import AppError
from app.main import create_app
from app.pipeline.audio import Ffmpeg
from app.schemas.demo import DemoFixture
from app.services.demo import DemoService, decode_peaks, demo_search_results, encode_peaks
from app.storage import Storage
from tests.audio_fixtures import FFMPEG, needs_ffmpeg

REPO_FIXTURE = Path(__file__).resolve().parents[2] / "docs" / "demo" / "biblioteca.json"
WHEN = datetime(2026, 12, 12, 18, 0, tzinfo=UTC)


def _peaks(level: int) -> str:
    return base64.b64encode(bytes([level, 255 - level] * 20)).decode()


def small_fixture() -> DemoFixture:
    """Duas músicas curtas (o ffmpeg grava o silêncio de cada stem)."""
    return DemoFixture.model_validate(
        {
            "now": WHEN,
            "search": {
                "query": "Banda Demo",
                "results": [
                    {
                        "source_url": "https://www.youtube.com/watch?v=demo1",
                        "source_title": "Banda Demo - Primeira",
                        "artist": "Banda Demo",
                        "title": "Primeira",
                        "kind": "album",
                    }
                ],
            },
            "sessions": [
                {
                    "code": "ST-001",
                    "artist": "Banda Demo",
                    "title": "Primeira",
                    "source_url": "https://www.youtube.com/watch?v=demo1",
                    "duration_s": 3.0,
                    "created_at": "2026-12-01T10:00:00Z",
                    "processed_at": "2026-12-01T10:04:00Z",
                    "metrics": {"lufs": -12.0, "true_peak_db": -0.5},
                    "bpm": 120.0,
                    "bpm_status": "high",
                    "beats": {"times": [0.2, 0.7, 1.2, 1.7, 2.2, 2.7], "phase": 1},
                    "peaks": {stem.value: _peaks(10 * (i + 1)) for i, stem in enumerate(STEMS)},
                    "sections": [{"name": "Refrão", "start_s": 0.5, "end_s": 2.0}],
                    "mix": {
                        "stems": {stem.value: {"mute": stem.value == "drums"} for stem in STEMS},
                        "click": {"volume": 40},
                    },
                },
                {
                    "code": "ST-007",
                    "artist": "Outra Banda",
                    "title": "Segunda",
                    "source_url": "https://www.youtube.com/watch?v=demo2",
                    "duration_s": 2.0,
                    "created_at": "2026-12-02T10:00:00Z",
                    "processed_at": "2026-12-02T10:04:00Z",
                    "bpm_status": "none",
                    "peaks": {stem.value: _peaks(5) for stem in STEMS},
                },
            ],
            "setlists": [{"name": "Ensaio", "codes": ["ST-007", "ST-001"]}],
        }
    )


def _service(db: Session, settings: Settings) -> DemoService:
    assert FFMPEG is not None
    return DemoService(db, Storage(settings.storage_root), Ffmpeg(FFMPEG, 60))


def test_carga_do_repositorio_e_valida() -> None:
    fixture = DemoFixture.model_validate_json(REPO_FIXTURE.read_text(encoding="utf-8"))
    codes = [item.code for item in fixture.sessions]
    assert len(codes) == len(set(codes))
    assert fixture.search is not None and fixture.search.results
    for setlist in fixture.setlists:
        assert set(setlist.codes) <= set(codes)


def test_peaks_em_bytes_ida_e_volta() -> None:
    assert decode_peaks(encode_peaks([0.0, 0.5, 1.0, 1.7, -0.2])) == [0.0, 0.502, 1.0, 1.0, 0.0]


@needs_ffmpeg
def test_carga_deixa_a_biblioteca_pronta(
    client: TestClient, db: Session, migrated: Settings
) -> None:
    assert _service(db, migrated).seed(small_fixture()) == 2

    items = client.get("/api/sessions").json()["items"]
    assert [(s["code"], s["state"]) for s in items] == [
        ("ST-007", SessionState.READY),
        ("ST-001", SessionState.READY),
    ]
    first = next(s for s in items if s["code"] == "ST-001")
    assert first["bpm"] == 120.0
    peaks = client.get(f"/api/sessions/{first['id']}/peaks/vocals.json").json()
    assert peaks["duration_s"] == 3.0
    assert peaks["peaks"][:2] == [0.039, 0.961]
    sections = client.get(f"/api/sessions/{first['id']}/sections").json()["items"]
    assert [s["name"] for s in sections] == ["Refrão"]
    mix = client.get(f"/api/sessions/{first['id']}/mix").json()
    assert mix["stems"]["drums"]["mute"] is True
    assert mix["click"]["volume"] == 40
    setlists = client.get("/api/setlists").json()["items"]
    assert [s["name"] for s in setlists] == ["Ensaio"]
    # A próxima música segue a numeração da carga.
    created = client.post(
        "/api/sessions",
        json={
            "source_url": "https://www.youtube.com/watch?v=nova",
            "artist": "Nova",
            "title": "Nova",
        },
    )
    assert created.json()["code"] == "ST-008"


@needs_ffmpeg
def test_carga_recusa_banco_com_musicas(db: Session, migrated: Settings) -> None:
    service = _service(db, migrated)
    service.seed(small_fixture())
    with pytest.raises(AppError) as exc:
        service.seed(small_fixture())
    assert exc.value.code == "demo_not_empty"


@needs_ffmpeg
def test_export_devolve_a_carga(db: Session, migrated: Settings) -> None:
    fixture = small_fixture()
    service = _service(db, migrated)
    service.seed(fixture)

    exported = service.export()

    assert exported.sessions == fixture.sessions
    assert exported.setlists == fixture.setlists
    assert [s.code for s in service.export(["ST-007"]).sessions] == ["ST-007"]
    with pytest.raises(AppError):
        service.export(["ST-999"])


@needs_ffmpeg
def test_cli_carrega_e_exporta(
    migrated: Settings, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    source = tmp_path / "carga.json"
    source.write_text(small_fixture().model_dump_json(), encoding="utf-8")
    monkeypatch.setenv("STORAGE_ROOT", str(migrated.storage_root))
    monkeypatch.setenv("DATABASE_URL", migrated.database_url)
    assert FFMPEG is not None
    monkeypatch.setenv("FFMPEG_BIN", FFMPEG)
    monkeypatch.setattr("app.cli.get_settings", lambda: Settings(_env_file=None))

    assert cli_main(["demo-seed", "--fixture", str(source)]) == 0
    assert cli_main(["demo-export", "--out", str(source), "--codes", "ST-001"]) == 0

    out = DemoFixture.model_validate_json(source.read_text(encoding="utf-8"))
    assert [s.code for s in out.sessions] == ["ST-001"]
    # A busca da carga anterior fica (ela não sai da biblioteca).
    assert out.search is not None and out.search.query == "Banda Demo"
    engine = make_engine(migrated.database_url)
    try:
        with make_sessionmaker(engine)() as db:
            assert len(_service(db, migrated).export().sessions) == 2
    finally:
        engine.dispose()


def test_busca_falsa_devolve_a_da_carga(migrated: Settings, tmp_path: Path) -> None:
    source = tmp_path / "carga.json"
    source.write_text(small_fixture().model_dump_json(), encoding="utf-8")
    demo_search_results.cache_clear()
    settings = migrated.model_copy(update={"stemma_fake_pipeline": True, "demo_fixture": source})
    with TestClient(create_app(settings, job_handlers={})) as client:
        items = client.get("/api/search", params={"q": "qualquer coisa"}).json()["items"]
    assert [(i["title"], i["kind"], i["thumbnail_url"]) for i in items] == [
        ("Primeira", "album", None)
    ]
