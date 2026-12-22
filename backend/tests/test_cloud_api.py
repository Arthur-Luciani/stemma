"""Nuvem de ponta a ponta (ADR 0030, #173): conectar pelo fluxo de dispositivo, backup do banco
no Drive falso, backoff, reconexão, pausa por outra instalação, desconectar e nenhum token fora
do processo (API, /ws e log)."""

import json
import logging
import uuid
from collections.abc import Iterator
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.config import Settings
from app.db.models import CloudAccountModel, JobModel
from app.db.types import utcnow
from app.domain.cloud import CLOUD_ACCOUNT_ID, CloudState
from app.domain.enums import JobKind, JobState
from app.main import create_app
from app.pipeline.cloud.kit import make_cloud_kit
from app.pipeline.cloud.vault import MemoryVault
from app.services import cloud as cloud_service
from app.services.jobs import count_active_jobs
from tests.cloud_fixtures import CloudApp, cloud_settings, make_cloud_app
from tests.conftest import create_session, open_db
from tests.fakes import wait_until
from tests.google_fake import FakeGoogle


@pytest.fixture
def cloud(migrated: Settings) -> Iterator[CloudApp]:
    yield from make_cloud_app(cloud_settings(migrated))


def cloud_jobs(app: CloudApp, kind: JobKind | None = None) -> list[JobModel]:
    with open_db(app.client) as db:
        statement = select(JobModel).where(JobModel.session_id.is_(None))
        if kind is not None:
            statement = statement.where(JobModel.kind == kind)
        return list(db.scalars(statement.order_by(JobModel.created_at)))


def wait_jobs_done(app: CloudApp, kind: JobKind) -> list[JobModel]:
    wait_until(
        lambda: (
            cloud_jobs(app, kind)
            and all(
                j.state not in (JobState.QUEUED, JobState.RUNNING) for j in cloud_jobs(app, kind)
            )
        )
    )
    return cloud_jobs(app, kind)


def backup(app: CloudApp) -> JobModel:
    before = len(cloud_jobs(app, JobKind.CLOUD_BACKUP))
    response = app.client.post("/api/cloud/backup")
    assert response.status_code == 200, response.text
    wait_until(lambda: len(cloud_jobs(app, JobKind.CLOUD_BACKUP)) > before)
    return wait_jobs_done(app, JobKind.CLOUD_BACKUP)[-1]


# --- disponibilidade e estado ----------------------------------------------------------


def test_sem_secret_a_nuvem_fica_indisponivel(migrated: Settings) -> None:
    settings = cloud_settings(migrated, google_oauth_client_secret="")
    for app in make_cloud_app(settings):
        body = app.client.get("/api/cloud").json()
        assert body["available"] is False
        assert body["state"] == "disconnected"
        response = app.client.post("/api/cloud/connect")
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "cloud_unavailable"


def test_sem_cofre_a_nuvem_fica_indisponivel(migrated: Settings) -> None:
    # No Linux, sem CLOUD_TOKEN_STORE=plain, não há onde guardar o token.
    settings = cloud_settings(migrated)
    kit = make_cloud_kit(settings, transport=FakeGoogle().transport())
    with TestClient(create_app(settings, job_handlers={}, cloud_kit=kit)) as client:
        assert client.get("/api/cloud").json()["available"] is (kit.auth is not None)


def test_estado_inicial(cloud: CloudApp) -> None:
    body = cloud.client.get("/api/cloud").json()
    assert body.pop("library") == {
        "cloud_bytes": 0,
        "cloud_files": 0,
        "pending_sessions": 0,
        "pending_files": 0,
        "pending_bytes": 0,
        "trash_pending": 0,
        "uploads_paused": False,
        "drive_usage_bytes": None,
        "drive_limit_bytes": None,
        "last_reconcile_at": None,
        "budget_bytes": 2 * 1024**3,
        "budget_suspended": False,
        "cloud_only_sessions": 0,
        "cloud_only_bytes": 0,
        "fetching_sessions": 0,
        "issues": [],
        "issues_total": 0,
    }
    assert body == {
        "available": True,
        "provider": "google_drive",
        "state": "disconnected",
        "account_email": None,
        "account_name": None,
        "user_code": None,
        "verification_url": None,
        "code_expires_at": None,
        "connected_at": None,
        "last_backup_at": None,
        "last_backup_size": None,
        "backup_active": False,
        "backups_keep": 7,
        "last_error_code": None,
        "last_error_message": None,
    }
    # A migration já criou a linha única, com o install_id desta instalação.
    assert cloud.account().install_id is not None


# --- conectar ----------------------------------------------------------------------------


def test_conectar_mostra_codigo_e_conecta_quando_autoriza(cloud: CloudApp) -> None:
    response = cloud.client.post("/api/cloud/connect")
    assert response.status_code == 200
    body = response.json()
    assert body["state"] == "connecting"
    assert body["user_code"] == "ABCD-0001"
    assert body["verification_url"] == "https://www.google.com/device"
    assert body["code_expires_at"] is not None

    wait_until(lambda: cloud.google.polls >= 1)
    assert cloud.account().state is CloudState.CONNECTING
    # De novo, com o código ainda valendo: o mesmo código, sem job duplicado.
    assert cloud.client.post("/api/cloud/connect").json()["user_code"] == "ABCD-0001"
    assert len(cloud_jobs(cloud, JobKind.CLOUD_CONNECT)) == 1

    cloud.google.approved = True
    account = cloud.wait_state(CloudState.CONNECTED)

    assert account.account_email == "pessoa@gmail.com"
    assert account.account_name == "Pessoa Teste"
    assert account.device_code is None
    assert account.user_code is None
    assert cloud.vault.load() in cloud.google.refresh_tokens
    body = cloud.client.get("/api/cloud").json()
    assert body["state"] == "connected"
    assert body["user_code"] is None
    # Ao conectar, a reconciliação vai para a fila.
    reconcile = wait_jobs_done(cloud, JobKind.CLOUD_RECONCILE)
    assert reconcile[-1].state is JobState.DONE
    assert cloud.account().last_reconcile_at is not None


def test_conectar_recusado_volta_a_desconectado_com_o_motivo(cloud: CloudApp) -> None:
    cloud.google.poll_script = ["access_denied"]
    cloud.client.post("/api/cloud/connect")
    account = cloud.wait_state(CloudState.DISCONNECTED)
    assert account.last_error_code == "cloud_access_denied"
    assert account.device_code is None
    assert cloud.vault.load() is None


def test_cancelar_a_conexao(cloud: CloudApp) -> None:
    cloud.client.post("/api/cloud/connect")
    wait_until(lambda: cloud.google.polls >= 1)

    body = cloud.client.post("/api/cloud/disconnect").json()

    assert body["state"] == "disconnected"
    jobs = wait_jobs_done(cloud, JobKind.CLOUD_CONNECT)
    assert [j.state for j in jobs] == [JobState.CANCELLED]
    cloud.google.approved = True
    assert cloud.account().state is CloudState.DISCONNECTED


def test_conectar_de_novo_com_a_conta_conectada_e_recusado(cloud: CloudApp) -> None:
    cloud.connect()
    response = cloud.client.post("/api/cloud/connect")
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "cloud_already_connected"


def test_jobs_de_nuvem_ficam_fora_do_dock_e_nao_travam_atualizacao(cloud: CloudApp) -> None:
    cloud.connect()
    wait_jobs_done(cloud, JobKind.CLOUD_RECONCILE)
    assert cloud.client.get("/api/jobs").json()["items"] == []
    assert all(j.dismissed_at is not None for j in cloud_jobs(cloud))
    job_id = cloud_jobs(cloud)[0].id
    assert cloud.client.delete(f"/api/jobs/{job_id}").status_code == 404

    cloud.google.offline = True
    cloud.client.post("/api/cloud/backup")
    with open_db(cloud.client) as db:
        assert count_active_jobs(db) == 0


# --- backup ------------------------------------------------------------------------------


def test_backup_cria_pasta_backup_e_manifesto(cloud: CloudApp) -> None:
    create_session(cloud.client, title="Uma música")
    account = cloud.connect()

    job = backup(cloud)

    assert job.state is JobState.DONE, job.error_message
    google = cloud.google
    [root] = google.live(stemma_root="1")
    assert root.name == "Stemma"
    [folder] = google.live(kind="backups_folder")
    assert folder.parents == [root.id]
    [db_file] = google.live(kind="db_backup")
    assert db_file.parents == [folder.id]
    assert db_file.name.startswith("stemma-") and db_file.name.endswith(".db")
    assert db_file.content.startswith(b"SQLite format 3")
    [manifest_file] = google.live(kind="manifest")
    assert manifest_file.name == "manifest.json"
    manifest = json.loads(manifest_file.content)
    assert manifest["install_id"] == str(account.install_id)
    assert manifest["backup"]["file_id"] == db_file.id
    assert manifest["backup"]["name"] == db_file.name
    assert manifest["alembic_revision"] == "0025"
    assert manifest["sessions"] == 1

    account = cloud.account()
    assert account.root_folder_id == root.id
    assert account.last_backup_at is not None
    assert account.last_backup_name == db_file.name
    assert account.last_backup_size == len(db_file.content)
    assert account.last_error_code is None
    # A cópia local do backup não fica ocupando disco.
    local = cloud.client.app.state.storage.root / "backups" / "cloud"  # type: ignore[attr-defined]
    assert not any(local.iterdir())
    body = cloud.client.get("/api/cloud").json()
    assert body["last_backup_at"] is not None
    assert body["backup_active"] is False

    # O segundo backup reaproveita pasta e manifesto (mesmo id).
    backup(cloud)
    assert len(google.live(stemma_root="1")) == 1
    assert [f.id for f in google.live(kind="manifest")] == [manifest_file.id]
    assert len(google.live(kind="db_backup")) == 2


def test_oitavo_backup_manda_o_mais_antigo_para_a_lixeira(cloud: CloudApp) -> None:
    cloud.connect()
    backup(cloud)
    [folder] = cloud.google.live(kind="backups_folder")
    old = [
        cloud.google.add_file(
            f"stemma-2026010{i}-120000.db", folder.id, {"kind": "db_backup"}, b"x"
        )
        for i in range(1, 7)
    ]
    assert len(cloud.google.live(kind="db_backup")) == 7

    backup(cloud)

    live = cloud.google.live(kind="db_backup")
    assert len(live) == 7
    assert cloud.google.files[old[0].id].trashed
    assert all(not f.trashed for f in old[1:])


def test_sem_internet_o_backup_espera_sem_gastar_tentativa(cloud: CloudApp) -> None:
    cloud.connect()
    cloud.google.offline = True
    cloud.client.post("/api/cloud/backup")

    def requeued() -> bool:
        jobs = cloud_jobs(cloud, JobKind.CLOUD_BACKUP)
        return bool(jobs) and jobs[-1].retries >= 1

    wait_until(requeued)
    job = cloud_jobs(cloud, JobKind.CLOUD_BACKUP)[-1]
    assert job.state is JobState.QUEUED
    assert job.attempt == 0
    assert job.next_attempt_at is not None
    assert job.next_attempt_at > utcnow() + timedelta(seconds=20)
    account = cloud.account()
    assert account.state is CloudState.CONNECTED
    assert account.last_error_code == "cloud_offline"
    assert cloud.client.get("/api/cloud").json()["backup_active"] is True

    # A internet volta; "Fazer backup agora" não espera o backoff.
    cloud.google.offline = False
    cloud.client.post("/api/cloud/backup")
    wait_until(lambda: cloud_jobs(cloud, JobKind.CLOUD_BACKUP)[-1].state is JobState.DONE)
    assert len(cloud_jobs(cloud, JobKind.CLOUD_BACKUP)) == 1
    assert cloud.account().last_error_code is None
    assert cloud.google.live(kind="db_backup")


def test_md5_divergente_manda_a_copia_errada_para_a_lixeira(cloud: CloudApp) -> None:
    cloud.connect()
    cloud.google.corrupt_md5 = True
    job = backup(cloud)
    assert job.state is JobState.FAILED
    assert job.error_code == "cloud_md5_mismatch"
    assert cloud.google.live(kind="db_backup") == []
    assert cloud.account().last_error_code == "cloud_md5_mismatch"


def test_drive_cheio_mostra_o_aviso(cloud: CloudApp) -> None:
    cloud.connect()
    quota = {"error": {"code": 403, "errors": [{"reason": "storageQuotaExceeded"}]}}
    cloud.google.force.append(("/upload/drive/v3/files", 403, quota))
    job = backup(cloud)
    assert job.state is JobState.FAILED
    assert cloud.account().last_error_message == (
        "Seu Google Drive está cheio. Libere espaço para o backup."
    )


def test_token_revogado_pede_para_conectar_de_novo(cloud: CloudApp) -> None:
    cloud.connect()
    wait_jobs_done(cloud, JobKind.CLOUD_RECONCILE)
    cloud.google.refresh_tokens.clear()
    cloud.google.expire_access_tokens()

    backup(cloud)

    account = cloud.wait_state(CloudState.NEEDS_REAUTH)
    assert account.last_error_code == "cloud_needs_reauth"
    assert cloud.vault.load() is None
    # Pausado: o backup recusa até conectar de novo.
    assert cloud.client.post("/api/cloud/backup").status_code == 409
    # "Conectar de novo" é o mesmo conectar.
    body = cloud.client.post("/api/cloud/connect").json()
    assert body["state"] == "connecting"
    cloud.wait_state(CloudState.CONNECTED)


def test_outra_instalacao_no_manifesto_pausa(cloud: CloudApp) -> None:
    cloud.connect()
    # Com músicas na biblioteca (vazia, o Drive de outro PC é uma oferta de restauro, #176).
    create_session(cloud.client)
    backup(cloud)
    # A reconciliação que o conectar põe na fila (#174) termina antes de o manifesto mudar:
    # aqui quem tem de achar a outra instalação é o backup.
    wait_jobs_done(cloud, JobKind.CLOUD_RECONCILE)
    [manifest] = cloud.google.live(kind="manifest")
    data = json.loads(manifest.content)
    data["install_id"] = str(uuid.uuid4())
    manifest.content = json.dumps(data).encode()

    job = backup(cloud)

    assert job.state is JobState.DONE
    account = cloud.wait_state(CloudState.PAUSED)
    assert account.last_error_code == "cloud_other_install"
    assert len(cloud.google.live(kind="db_backup")) == 1


def test_pasta_stemma_apagada_e_recriada(cloud: CloudApp) -> None:
    cloud.connect()
    backup(cloud)
    [root] = cloud.google.live(stemma_root="1")
    root.trashed = True

    backup(cloud)

    [new_root] = cloud.google.live(stemma_root="1")
    assert new_root.id != root.id
    assert cloud.account().root_folder_id == new_root.id


# --- desconectar -------------------------------------------------------------------------


def test_desconectar_revoga_e_apaga_o_token(cloud: CloudApp) -> None:
    cloud.connect()
    refresh = cloud.vault.load()

    body = cloud.client.post("/api/cloud/disconnect").json()

    assert body["state"] == "disconnected"
    assert body["account_email"] is None
    assert body["last_error_code"] is None
    assert cloud.google.revoked == [refresh]
    assert cloud.vault.load() is None


def test_desconectar_com_job_levando_o_token_recusado_nao_pede_para_reconectar(
    cloud: CloudApp, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Um job de nuvem que ainda roda leva o "token recusado" logo depois da revogação. A conta
    não pode ficar desconectada com o erro de "conectar de novo" (o handler só grava com a conta
    conectada, e a conta já tem que estar desconectada quando o token some)."""
    cloud.connect()
    wait_jobs_done(cloud, JobKind.CLOUD_RECONCILE)
    original = cloud_service.get_account

    def get_account_with_job_racing(db: Session) -> CloudAccountModel:
        account = original(db)
        if cloud.vault.load() is None:
            # O que o handler faz no CloudAuthError, depois que o token foi revogado.
            with open_db(cloud.client) as other:
                other.execute(
                    update(CloudAccountModel)
                    .where(CloudAccountModel.state == CloudState.CONNECTED)
                    .values(
                        state=CloudState.NEEDS_REAUTH,
                        last_error_code="cloud_needs_reauth",
                        last_error_message="Conecte de novo.",
                    )
                )
                other.commit()
        return account

    monkeypatch.setattr(cloud_service, "get_account", get_account_with_job_racing)

    body = cloud.client.post("/api/cloud/disconnect").json()

    assert body["state"] == "disconnected"
    assert body["last_error_code"] is None
    account = cloud.account()
    assert account.state is CloudState.DISCONNECTED
    assert account.last_error_code is None


def test_desconectar_sem_internet_apaga_local_e_avisa(cloud: CloudApp) -> None:
    cloud.connect()
    wait_jobs_done(cloud, JobKind.CLOUD_RECONCILE)
    cloud.google.offline = True

    body = cloud.client.post("/api/cloud/disconnect").json()

    assert body["state"] == "disconnected"
    assert body["last_error_code"] == "cloud_revoke_failed"
    assert "myaccount.google.com" in body["last_error_message"]
    assert cloud.vault.load() is None


# --- agendador ---------------------------------------------------------------------------


def test_agendador_poe_backup_e_reconciliacao_na_fila(cloud: CloudApp) -> None:
    scheduler = cloud.client.app.state.cloud_scheduler  # type: ignore[attr-defined]
    assert scheduler.tick() == []  # desconectada: nada

    cloud.connect()
    wait_jobs_done(cloud, JobKind.CLOUD_RECONCILE)
    # Nunca fez backup: vai já. A reconciliação do startup também.
    assert set(scheduler.tick()) == {JobKind.CLOUD_BACKUP, JobKind.CLOUD_RECONCILE}
    wait_jobs_done(cloud, JobKind.CLOUD_BACKUP)
    wait_jobs_done(cloud, JobKind.CLOUD_RECONCILE)

    # Sem mudança e com backup recente: nada.
    assert scheduler.tick() == []
    # Mudou: espera 10 min de sossego e 1 h desde o último backup.
    create_session(cloud.client, title="Nova")
    now = utcnow()
    assert scheduler.tick(now) == []
    assert scheduler.tick(now + timedelta(minutes=11)) == []
    with open_db(cloud.client) as db:
        db.execute(
            update(CloudAccountModel)
            .where(CloudAccountModel.id == CLOUD_ACCOUNT_ID)
            .values(last_backup_at=now - timedelta(hours=2))
        )
        db.commit()
    assert scheduler.tick(now + timedelta(minutes=11)) == [JobKind.CLOUD_BACKUP]
    # Já na fila: não duplica.
    assert scheduler.tick(now + timedelta(minutes=12)) == []


# --- vazamento ---------------------------------------------------------------------------


def test_nenhum_token_na_api_no_ws_nem_no_log(
    cloud: CloudApp, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    bodies: list[str] = []
    with cloud.client.websocket_connect("/ws") as ws:
        bodies.append(cloud.client.post("/api/cloud/connect").text)
        bodies.append(cloud.client.get("/api/cloud").text)
        cloud.connect()
        bodies.append(cloud.client.get("/api/cloud").text)
        cloud.google.access_ttl = 1  # força renovar o access token pelo refresh
        cloud.kit.auth.invalidate()  # type: ignore[union-attr]
        backup(cloud)
        cloud.google.offline = True
        cloud.client.post("/api/cloud/backup")
        wait_until(lambda: cloud_jobs(cloud, JobKind.CLOUD_BACKUP)[-1].retries >= 1)
        cloud.google.offline = False
        cloud.google.refresh_tokens.clear()
        cloud.kit.auth.invalidate()  # type: ignore[union-attr]
        cloud.client.post("/api/cloud/backup")
        cloud.wait_state(CloudState.NEEDS_REAUTH)
        bodies.append(cloud.client.post("/api/cloud/disconnect").text)
        bodies.append(cloud.client.get("/openapi.json").text)
        events: list[str] = []
        while True:
            # O último evento é o do desconectar; o que vier antes também é conferido.
            event = ws.receive_json()
            events.append(json.dumps(event))
            if (
                event["type"] == "cloud.updated"
                and event["data"]["cloud"]["state"] == ("disconnected")
                and event["data"]["cloud"]["account_email"] is None
                and len(events) > 3
            ):
                break

    secrets = cloud.google.all_secrets()
    assert len(secrets) >= 5
    # O log foi capturado de verdade (o fluxo inteiro passou por ele).
    assert "Nuvem: conta conectada" in caplog.text
    assert "Nuvem: backup stemma-" in caplog.text
    texts = {"log": caplog.text, "api": "\n".join(bodies), "ws": "\n".join(events)}
    for where, text in texts.items():
        for secret in secrets:
            assert secret not in text, f"{where} vazou um token"
    # As URLs de upload levam o id da sessão do Drive: também ficam fora do log.
    assert "upload/session" not in caplog.text
    assert "Authorization" not in caplog.text


def test_cofre_em_memoria() -> None:
    vault = MemoryVault()
    assert vault.load() is None
    vault.save("x")
    assert vault.load() == "x"
    vault.clear()
    assert vault.load() is None
