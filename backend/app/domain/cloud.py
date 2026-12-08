"""Constantes da biblioteca na nuvem (ADR 0030). Definidas uma vez; o resto importa daqui."""

from enum import StrEnum

from app.domain.enums import JobKind


class CloudProvider(StrEnum):
    GOOGLE_DRIVE = "google_drive"


class CloudState(StrEnum):
    """Estado da conta conectada (linha única de `cloud_accounts`)."""

    DISCONNECTED = "disconnected"
    CONNECTING = "connecting"  # mostrando o código do fluxo de dispositivo
    CONNECTED = "connected"
    NEEDS_REAUTH = "needs_reauth"  # o Google recusou o token: "Conectar de novo"
    PAUSED = "paused"  # o Drive passou para outro PC (install_id diferente no manifesto)


# Linha única de `cloud_accounts`.
CLOUD_ACCOUNT_ID = 1

# Prioridade dentro da lane `cloud` (menor roda antes; ADR 0030, seção 5).
CLOUD_PRIORITIES: dict[JobKind, int] = {
    JobKind.CLOUD_CONNECT: 0,
    JobKind.CLOUD_BACKUP: 20,
    JobKind.CLOUD_RECONCILE: 50,
}

# Backoff dos erros transitórios (rede, 429, 5xx): 30 s, 1 min, 2 min… até 1 h, sem gastar
# tentativa (ADR 0030, seção 2).
BACKOFF_BASE_S = 30.0
BACKOFF_MAX_S = 3600.0


def backoff_seconds(retries: int) -> float:
    """Espera antes da tentativa seguinte, depois de `retries` erros transitórios seguidos."""
    return min(BACKOFF_BASE_S * float(2 ** max(retries, 0)), BACKOFF_MAX_S)


# Escopo único (ADR 0030, seção 1): o app só enxerga o que ele mesmo criou.
DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file"
DEVICE_GRANT = "urn:ietf:params:oauth:grant-type:device_code"
# Endereço mostrado no app (o `verification_url` do Google), sem o esquema.
DEVICE_URL_LABEL = "google.com/device"

# Layout no Drive (ADR 0030, seção 7). Achado por `appProperties`, nunca pelo nome.
ROOT_FOLDER_NAME = "Stemma"
BACKUPS_FOLDER_NAME = "backups"
MANIFEST_NAME = "manifest.json"
MANIFEST_FORMAT = 1
BACKUP_PREFIX = "stemma-"
# appProperties: chave → valor.
PROP_ROOT = "stemma_root"
PROP_APP = "stemma"
PROP_KIND = "kind"
KIND_BACKUPS_FOLDER = "backups_folder"
KIND_MANIFEST = "manifest"
KIND_DB_BACKUP = "db_backup"

# Upload resumable: o Drive exige pedaços múltiplos de 256 KiB.
UPLOAD_CHUNK_ALIGN = 256 * 1024
DEFAULT_UPLOAD_CHUNK = 8 * 1024 * 1024
