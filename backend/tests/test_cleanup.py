import uuid
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import update

from app.cli import main
from app.config import Settings, get_settings
from app.db.models import CloudFileModel, ExportModel, JobModel, SessionModel
from app.domain.cloud import CloudFileKind
from app.domain.enums import ExportFormat, JobState, SessionState
from app.services.cleanup import CleanupService
from app.storage import Storage
from tests.conftest import add_export, create_session, export_ids, open_db, ready_session_row
from tests.test_retention import make_backups


def touch(path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"x" * 10)
    return path


@pytest.fixture
def layout(client: TestClient, migrated: Settings) -> dict[str, Path]:
    """Uma sessão pronta com sobras + uma pasta órfã + lixeira."""
    root = migrated.storage_root
    session_id = uuid.UUID(str(create_session(client)["id"]))
    with open_db(client) as db:
        db.execute(
            update(SessionModel)
            .where(SessionModel.id == session_id)
            .values(state=SessionState.READY, stems={"vocals": "x"})
        )
        export = ExportModel(
            session_id=session_id,
            format=ExportFormat.WAV,
            levels={},
            path=Storage.export_file(session_id, uuid.uuid4(), "wav"),
        )
        db.add(export)
        db.commit()
        kept_export = root / str(export.path)
    return {
        "stem": touch(root / Storage.stem_audio(session_id, "vocals", "webm")),
        "kept_export": touch(kept_export),
        "orphan_export": touch(root / Storage.export_file(session_id, uuid.uuid4(), "mp3")),
        "raw": touch(root / Storage.raw_dir(session_id) / "source.webm").parent,
        "work": touch(root / Storage.work_dir(session_id) / "a.wav").parent,
        "orphan_session": touch(root / Storage.stems_dir(uuid.uuid4()) / "vocals.mp3").parents[1],
        "not_uuid": touch(root / "sessions" / "lixo" / "a.txt").parent,
        "trash": touch(root / ".trash" / "x" / "a.mp3").parents[1],
    }


@pytest.fixture
def cli_env(monkeypatch: pytest.MonkeyPatch, migrated: Settings) -> Iterator[None]:
    monkeypatch.setenv("STORAGE_ROOT", str(migrated.storage_root))
    monkeypatch.setenv("DATABASE_URL", migrated.database_url)
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


def test_cleanup_remove_so_os_orfaos(layout: dict[str, Path], cli_env: None) -> None:
    assert main(["cleanup", "--min-age-minutes", "0"]) == 0

    for kept in ("stem", "kept_export"):
        assert layout[kept].exists(), kept
    for removed in ("orphan_export", "raw", "work", "orphan_session", "not_uuid", "trash"):
        assert not layout[removed].exists(), removed


@pytest.mark.parametrize("state", [SessionState.READY, SessionState.FAILED, SessionState.DRAFT])
def test_cleanup_nao_apaga_o_original_guardado(
    client: TestClient, migrated: Settings, cli_env: None, state: SessionState
) -> None:
    """O `source/` (#153) nunca é sobra, em nenhum estado: é dele que se separa de novo."""
    session_id = uuid.UUID(str(create_session(client)["id"]))
    rel = Storage.source_audio(session_id, "webm")
    with open_db(client) as db:
        db.execute(
            update(SessionModel)
            .where(SessionModel.id == session_id)
            .values(state=state, source_audio=rel)
        )
        db.commit()
    source = touch(migrated.storage_root / rel)

    assert main(["cleanup", "--min-age-minutes", "0"]) == 0

    assert source.exists()


def test_cleanup_dry_run_nao_apaga(layout: dict[str, Path], cli_env: None) -> None:
    assert main(["cleanup", "--dry-run", "--min-age-minutes", "0"]) == 0

    assert all(path.exists() for path in layout.values())


def test_cleanup_poupa_sessao_com_job_ativo(
    client: TestClient, migrated: Settings, cli_env: None
) -> None:
    session = create_session(client)
    client.post(f"/api/sessions/{session['id']}/process")
    # O fixture `client` não tem handlers: o job falha rápido. Recoloca como ativo.
    session_id = uuid.UUID(str(session["id"]))
    with open_db(client) as db:
        client.app.state.job_runner.stop()  # type: ignore[attr-defined]
        db.execute(
            update(JobModel).where(JobModel.session_id == session_id).values(state=JobState.QUEUED)
        )
        db.commit()
    raw = touch(migrated.storage_root / Storage.raw_dir(session_id) / "source.webm")

    main(["cleanup", "--min-age-minutes", "0"])

    assert raw.exists()


def test_cleanup_poupa_o_que_e_recente(layout: dict[str, Path], cli_env: None) -> None:
    # Com o padrão (60 min), nada recém-criado sai: pode ser de um job que começou agora.
    assert main(["cleanup"]) == 0

    assert all(path.exists() for path in layout.values())


def test_cleanup_aplica_a_retencao_de_exports_e_backups(
    client: TestClient, migrated: Settings, cli_env: None
) -> None:
    root = migrated.storage_root
    session_id = ready_session_row(client)
    exports = [add_export(client, root, session_id, age_min=30 - i) for i in range(7)]
    backups = make_backups(root, 8)

    # Os 5 mais novos ficam mesmo com a idade mínima em 60 min (os recém-criados incluídos).
    assert main(["cleanup"]) == 0

    ids = export_ids(client, session_id)
    assert ids == [e.id for e in reversed(exports[2:])]
    assert [(root / str(e.path)).exists() for e in exports] == [False, False] + [True] * 5
    assert [b.exists() for b in backups] == [False] * 3 + [True] * 5


def test_cleanup_dry_run_nao_aplica_a_retencao(
    client: TestClient, migrated: Settings, cli_env: None
) -> None:
    root = migrated.storage_root
    session_id = ready_session_row(client)
    exports = [add_export(client, root, session_id, age_min=30 - i) for i in range(7)]
    backups = make_backups(root, 8)

    assert main(["cleanup", "--dry-run"]) == 0

    assert len(export_ids(client, session_id)) == 7
    assert all((root / str(e.path)).exists() for e in exports)
    assert all(b.exists() for b in backups)


def test_cleanup_com_arquivo_de_export_que_ja_sumiu(
    client: TestClient, migrated: Settings, cli_env: None
) -> None:
    root = migrated.storage_root
    session_id = ready_session_row(client)
    exports = [add_export(client, root, session_id, age_min=30 - i) for i in range(6)]
    (root / str(exports[0].path)).unlink()

    assert main(["cleanup"]) == 0

    assert exports[0].id not in export_ids(client, session_id)


def test_prune_backups_pela_cli(migrated: Settings, cli_env: None) -> None:
    backups = make_backups(migrated.storage_root, 7)

    assert main(["prune-backups", "--dry-run"]) == 0
    assert all(b.exists() for b in backups)

    assert main(["prune-backups"]) == 0
    assert [b.exists() for b in backups] == [False, False] + [True] * 5


def test_cleanup_nao_toca_em_nada_de_cloud_files(client: TestClient, migrated: Settings) -> None:
    """#174: o que a sincronia com a nuvem acompanha fica, mesmo parecendo sobra: a pasta de
    uma música excluída esperando a lixeira do Drive (órfã) e os stems de uma música que não
    está pronta."""
    root = migrated.storage_root
    gone = uuid.uuid4()
    orphan_file = touch(root / Storage.stem_audio(gone, "vocals", "webm"))
    failed_id = uuid.UUID(str(create_session(client)["id"]))
    failed_stem = touch(root / Storage.stem_audio(failed_id, "drums", "webm"))
    untracked = touch(root / Storage.stem_peaks(failed_id, "drums"))
    with open_db(client) as db:
        db.execute(
            update(SessionModel)
            .where(SessionModel.id == failed_id)
            .values(state=SessionState.FAILED)
        )
        db.add(
            CloudFileModel(
                session_id=None,
                kind=CloudFileKind.STEM,
                name="vocals",
                rel_path=Storage.stem_audio(gone, "vocals", "webm"),
                remote_id="remoto-1",
            )
        )
        db.add(
            CloudFileModel(
                session_id=failed_id,
                kind=CloudFileKind.STEM,
                name="drums",
                rel_path=Storage.stem_audio(failed_id, "drums", "webm"),
            )
        )
        db.commit()
    storage = Storage(root)
    with open_db(client) as db:
        report = CleanupService(db, storage, exports_keep=5, backups_keep=5).run(min_age_s=0)

    assert orphan_file.exists()
    assert failed_stem.exists()
    # O resto da pasta da música que não está pronta continua sendo sobra, mas a pasta que
    # tem um arquivo acompanhado fica inteira.
    assert untracked.exists()
    assert all("vocals.webm" not in rel and "drums.webm" not in rel for rel in report.removed)
