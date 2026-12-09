"""App com o Google falso e o cofre em memória, para os testes da nuvem."""

import sys
from collections.abc import Callable, Iterator, Mapping
from dataclasses import dataclass

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.db.models import CloudAccountModel
from app.domain.cloud import CLOUD_ACCOUNT_ID, CloudState
from app.domain.enums import JobKind
from app.main import create_app
from app.pipeline.cloud.kit import CloudKit, make_cloud_kit
from app.pipeline.cloud.vault import MemoryVault
from app.pipeline.queue import JobHandler
from tests.conftest import open_db
from tests.fakes import wait_until
from tests.google_fake import API_URL, OAUTH_URL, UPLOAD_URL, FakeGoogle

windows_only = pytest.mark.skipif(sys.platform != "win32", reason="DPAPI só existe no Windows")

CHUNK = 256 * 1024


def cloud_settings(base: Settings, **overrides: object) -> Settings:
    values: dict[str, object] = {
        "google_oauth_client_secret": "segredo-teste",
        "google_oauth_url": OAUTH_URL,
        "google_drive_api_url": API_URL,
        "google_drive_upload_url": UPLOAD_URL,
        "cloud_upload_chunk_bytes": CHUNK,
        # O agendador só roda quando o teste chama `tick()`.
        "cloud_scheduler_interval_s": 3600,
    }
    values.update(overrides)
    return base.model_copy(update=values)


@dataclass
class CloudApp:
    client: TestClient
    google: FakeGoogle
    vault: MemoryVault
    kit: CloudKit

    def account(self) -> CloudAccountModel:
        with open_db(self.client) as db:
            account = db.get(CloudAccountModel, CLOUD_ACCOUNT_ID)
            assert account is not None
            db.expunge(account)
            return account

    def wait_state(self, state: CloudState) -> CloudAccountModel:
        wait_until(lambda: self.account().state is state)
        return self.account()

    def connect(self) -> CloudAccountModel:
        """Conecta pela API com a autorização já dada no Google falso."""
        self.google.approved = True
        response = self.client.post("/api/cloud/connect")
        assert response.status_code == 200, response.text
        return self.wait_state(CloudState.CONNECTED)


def make_cloud_app(
    settings: Settings,
    google: FakeGoogle | None = None,
    *,
    job_handlers: Mapping[JobKind, JobHandler] | None = None,
    vault: MemoryVault | None = None,
    exit_fn: Callable[[int], None] | None = None,
) -> Iterator[CloudApp]:
    """`vault` e `exit_fn` para simular o reinício do mesmo PC (restaurar, #176): o novo app
    herda o cofre (o token fica fora do banco) e a saída do processo é só registrada."""
    google = google or FakeGoogle()
    vault = vault or MemoryVault()
    kit = make_cloud_kit(settings, vault=vault, transport=google.transport(), slow_down_step_s=0.01)
    app = create_app(settings, job_handlers=job_handlers or {}, cloud_kit=kit, exit_fn=exit_fn)
    with TestClient(app) as client:
        yield CloudApp(client, google, vault, kit)
