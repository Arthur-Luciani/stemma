"""Fila com a lane `cloud` (ADR 0030): prioridade, `next_attempt_at` e backoff sem gastar
tentativa; agendador e cofres do token."""

import queue
import sys
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.config import Settings
from app.db.models import JobModel
from app.db.types import utcnow
from app.domain.cloud import backoff_seconds
from app.domain.enums import JobKind, JobState
from app.domain.errors import AppError
from app.main import create_app
from app.pipeline.cloud.vault import DpapiVault, MemoryVault, PlainVault, make_vault
from app.pipeline.queue import JobContext, RetryLaterError
from app.services.cloud import backup_due
from tests.cloud_fixtures import windows_only
from tests.conftest import job_row, open_db
from tests.fakes import wait_until


class Recorder:
    """Handler de nuvem que registra a ordem e pode falhar transitoriamente."""

    def __init__(self, transient: int = 0) -> None:
        self.started: queue.Queue[uuid.UUID] = queue.Queue()
        self.transient = transient

    def run(self, ctx: JobContext) -> None:
        self.started.put(ctx.job_id)
        assert ctx.session_id is None
        assert ctx.label == ctx.kind.value
        if self.transient > 0:
            self.transient -= 1
            raise RetryLaterError("cloud_offline", "Sem conexão.")


def add_job(client: TestClient, kind: JobKind, priority: int, **values: object) -> uuid.UUID:
    with open_db(client) as db:
        job = JobModel(kind=kind, session_id=None, priority=priority, **values)
        db.add(job)
        db.commit()
        return job.id


def test_claim_respeita_prioridade_e_next_attempt_at(migrated: Settings) -> None:
    recorder = Recorder()
    handlers = {
        JobKind.CLOUD_CONNECT: recorder,
        JobKind.CLOUD_BACKUP: recorder,
        JobKind.CLOUD_RECONCILE: recorder,
    }
    app = create_app(migrated, job_handlers=handlers)
    runner = app.state.job_runner
    with TestClient(app) as client:
        runner.stop()  # monta a fila antes de os workers pegarem
        later = add_job(
            client, JobKind.CLOUD_BACKUP, 0, next_attempt_at=utcnow() + timedelta(hours=1)
        )
        reconcile = add_job(client, JobKind.CLOUD_RECONCILE, 50)
        backup = add_job(client, JobKind.CLOUD_BACKUP, 20)
        connect = add_job(client, JobKind.CLOUD_CONNECT, 0)
        past = add_job(
            client, JobKind.CLOUD_BACKUP, 30, next_attempt_at=utcnow() - timedelta(seconds=1)
        )
        runner.start()

        order = [recorder.started.get(timeout=5) for _ in range(4)]
        assert order == [connect, backup, past, reconcile]
        with pytest.raises(queue.Empty):
            recorder.started.get(timeout=0.3)
        assert job_row(client, later).state is JobState.QUEUED
        wait_until(lambda: job_row(client, reconcile).state is JobState.DONE)
        # Fora do dock.
        assert job_row(client, reconcile).dismissed_at is not None


def test_erro_transitorio_volta_com_backoff_sem_gastar_tentativa(migrated: Settings) -> None:
    recorder = Recorder(transient=2)
    app = create_app(migrated, job_handlers={JobKind.CLOUD_BACKUP: recorder})
    with TestClient(app) as client:
        job_id = add_job(client, JobKind.CLOUD_BACKUP, 20)
        app.state.job_runner.wake()
        recorder.started.get(timeout=5)
        wait_until(lambda: job_row(client, job_id).retries == 1)

        job = job_row(client, job_id)
        assert job.state is JobState.QUEUED
        assert job.attempt == 0
        assert job.error_code == "cloud_offline"
        assert job.next_attempt_at is not None
        wait_s = (job.next_attempt_at - utcnow()).total_seconds()
        assert 25 < wait_s <= 30

        # Vencido o prazo, roda de novo; a 2ª falha dobra a espera.
        _expire(client, job_id)
        recorder.started.get(timeout=5)
        wait_until(lambda: job_row(client, job_id).retries == 2)
        job = job_row(client, job_id)
        assert job.attempt == 0
        assert 55 < (job.next_attempt_at - utcnow()).total_seconds() <= 60  # type: ignore[operator]

        _expire(client, job_id)
        recorder.started.get(timeout=5)
        wait_until(lambda: job_row(client, job_id).state is JobState.DONE)
        job = job_row(client, job_id)
        assert job.attempt == 1
        assert job.retries == 0
        assert job.next_attempt_at is None


def _expire(client: TestClient, job_id: uuid.UUID) -> None:
    with open_db(client) as db:
        job = db.get(JobModel, job_id)
        assert job is not None
        job.next_attempt_at = utcnow() - timedelta(seconds=1)
        db.commit()
    client.app.state.job_runner.wake()  # type: ignore[attr-defined]


def test_backoff_dobra_ate_uma_hora() -> None:
    assert [backoff_seconds(n) for n in range(9)] == [30, 60, 120, 240, 480, 960, 1920, 3600, 3600]


def test_job_de_nuvem_interrompido_volta_para_a_fila(migrated: Settings) -> None:
    with TestClient(create_app(migrated, job_handlers={})) as client:
        job_id = add_job(client, JobKind.CLOUD_BACKUP, 20, state=JobState.RUNNING, attempt=1)
    recorder = Recorder()
    with TestClient(create_app(migrated, job_handlers={JobKind.CLOUD_BACKUP: recorder})) as client:
        assert recorder.started.get(timeout=5) == job_id
        wait_until(lambda: job_row(client, job_id).state is JobState.DONE)


# --- agendador ---------------------------------------------------------------------------

NOW = datetime(2026, 12, 8, 12, 0, tzinfo=UTC)


def due(**overrides: object) -> bool:
    values: dict[str, object] = {
        "fingerprint": "b",
        "last_fingerprint": "a",
        "changed_at": NOW - timedelta(minutes=11),
        "last_backup_at": NOW - timedelta(hours=2),
        "now": NOW,
        "quiet_s": 600,
        "min_interval_s": 3600,
        "max_age_s": 86400,
    }
    values.update(overrides)
    return backup_due(**values)  # type: ignore[arg-type]


def test_backup_automatico() -> None:
    assert due(last_backup_at=None)
    assert due()
    # Mudou há menos de 10 min: espera.
    assert not due(changed_at=NOW - timedelta(minutes=5))
    # Backup há menos de 1 h: espera.
    assert not due(last_backup_at=NOW - timedelta(minutes=30))
    # Sem mudança: só o diário.
    assert not due(fingerprint="a")
    assert due(fingerprint="a", last_backup_at=NOW - timedelta(hours=25))


# --- cofres ------------------------------------------------------------------------------


def test_cofre_em_texto_so_em_dev(tmp_path: Path, caplog: pytest.LogCaptureFixture) -> None:
    vault = PlainVault(tmp_path)
    assert "texto puro" in caplog.text
    assert vault.load() is None
    vault.save("1//renovar")
    assert (tmp_path / "secrets" / "google-drive.txt").read_text() == "1//renovar"
    assert vault.load() == "1//renovar"
    vault.clear()
    assert vault.load() is None


def test_make_vault(tmp_path: Path) -> None:
    assert isinstance(make_vault("plain", tmp_path), PlainVault)
    assert isinstance(make_vault("dpapi", tmp_path), DpapiVault)
    auto = make_vault("auto", tmp_path)
    if sys.platform == "win32":
        assert isinstance(auto, DpapiVault)
    else:
        assert auto is None
    assert isinstance(MemoryVault(), MemoryVault)


def test_dpapi_recusa_gravar_sem_a_pasta_do_instalador(tmp_path: Path) -> None:
    vault = DpapiVault(tmp_path)
    with pytest.raises(AppError) as exc:
        vault.save("1//renovar")
    assert exc.value.code == "cloud_secrets_missing"
    assert not (tmp_path / "secrets").exists()
    assert vault.load() is None


@windows_only
def test_dpapi_cifra_e_abre_so_com_a_entropia(tmp_path: Path) -> None:
    from app.pipeline.cloud import vault as vault_module

    (tmp_path / "secrets").mkdir()
    vault = DpapiVault(tmp_path)
    vault.save("1//renovar-secreto")
    blob = (tmp_path / "secrets" / "google-drive.bin").read_bytes()
    assert b"renovar-secreto" not in blob
    assert vault.load() == "1//renovar-secreto"

    # Sem a entropia do Stemma, o blob não abre.
    original = vault_module.DPAPI_ENTROPY
    vault_module.DPAPI_ENTROPY = b"outra"
    try:
        assert vault.load() is None
    finally:
        vault_module.DPAPI_ENTROPY = original
    vault.clear()
    assert vault.load() is None


def test_pedaco_do_upload_precisa_ser_multiplo_de_256k(tmp_path: Path) -> None:
    with pytest.raises(ValidationError):
        Settings(_env_file=None, storage_root=tmp_path, cloud_upload_chunk_bytes=1000)
    settings = Settings(_env_file=None, storage_root=tmp_path)
    assert settings.cloud_upload_chunk_bytes == 8 * 1024 * 1024
    assert settings.cloud_backups_keep == 7
    assert settings.google_oauth_client_secret == ""
    assert settings.google_oauth_client_id.endswith(".apps.googleusercontent.com")
