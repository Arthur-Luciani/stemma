"""O que a nuvem precisa, montado uma vez por app a partir do `Settings` (ADR 0030)."""

from dataclasses import dataclass

import httpx2

from app.config import Settings
from app.pipeline.cloud.auth import CloudAuth
from app.pipeline.cloud.drive import DriveClient
from app.pipeline.cloud.http import make_client
from app.pipeline.cloud.oauth import SLOW_DOWN_STEP_S, GoogleOAuth
from app.pipeline.cloud.vault import TokenVault, make_vault


@dataclass
class CloudKit:
    http: httpx2.Client
    oauth: GoogleOAuth
    vault: TokenVault | None
    # `None` sem cofre: sem onde guardar o token, a nuvem fica indisponível.
    auth: CloudAuth | None
    drive: DriveClient | None
    backups_keep: int

    @property
    def available(self) -> bool:
        """Cliente OAuth configurado (ID e secret) e um cofre para o token."""
        return self.oauth.configured and self.auth is not None

    def close(self) -> None:
        self.http.close()


def make_cloud_kit(
    settings: Settings,
    *,
    vault: TokenVault | None = None,
    transport: httpx2.BaseTransport | None = None,
    slow_down_step_s: float = SLOW_DOWN_STEP_S,
) -> CloudKit:
    """`vault`/`transport` só nos testes (cofre em memória, Google falso)."""
    http = make_client(settings.cloud_http_timeout_s, transport)
    oauth = GoogleOAuth(
        http,
        base_url=settings.google_oauth_url,
        client_id=settings.google_oauth_client_id.strip(),
        client_secret=settings.google_oauth_client_secret.strip(),
        slow_down_step_s=slow_down_step_s,
    )
    if vault is None:
        vault = make_vault(settings.cloud_token_store, settings.storage_root)
    auth = CloudAuth(oauth, vault) if vault is not None else None
    drive = (
        DriveClient(
            http,
            auth,
            api_url=settings.google_drive_api_url,
            upload_url=settings.google_drive_upload_url,
            chunk_bytes=settings.cloud_upload_chunk_bytes,
        )
        if auth is not None
        else None
    )
    return CloudKit(
        http=http,
        oauth=oauth,
        vault=vault,
        auth=auth,
        drive=drive,
        backups_keep=settings.cloud_backups_keep,
    )
