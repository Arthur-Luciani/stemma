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


class CloudFileKind(StrEnum):
    """Tipo de arquivo sincronizado (`cloud_files.kind`)."""

    SOURCE = "source"  # o original guardado (#153)
    STEM = "stem"
    PEAKS = "peaks"
    COVER = "cover"
    DB_BACKUP = "db_backup"


# O que a música precisa para tocar e reprocessar: decide `local` x `cloud_only`. Peaks e
# capas ficam sempre no PC (ADR 0030, regra 2).
AUDIO_FILE_KINDS: frozenset[CloudFileKind] = frozenset({CloudFileKind.SOURCE, CloudFileKind.STEM})


class LocalState(StrEnum):
    PRESENT = "present"
    ABSENT = "absent"


class RemoteState(StrEnum):
    NONE = "none"  # sem cópia remota (ainda)
    UPLOADING = "uploading"
    VERIFIED = "verified"  # MD5 do Drive conferido com o do PC
    STALE = "stale"  # o arquivo do PC mudou depois do envio: reenviar no mesmo id
    TRASHED = "trashed"
    MISSING = "missing"  # sumiu do Drive e não há cópia no PC: a tela acusa


class SessionStorage(StrEnum):
    """Onde a música está (`SessionOut.storage`), derivado de `cloud_files` e dos jobs ativos;
    nunca gravado à parte (ADR 0030, seção 4)."""

    LOCAL_ONLY = "local_only"  # sem conta, ou algo ainda sem cópia conferida
    LOCAL = "local"  # no PC e com cópia conferida no Drive
    UPLOADING = "uploading"
    CLOUD_ONLY = "cloud_only"
    DOWNLOADING = "downloading"


# Estados da conta em que nunca houve nuvem para esta biblioteca: tudo é `local_only`.
NO_ACCOUNT_STATES: frozenset[CloudState] = frozenset(
    {CloudState.DISCONNECTED, CloudState.CONNECTING}
)


class RestoreState(StrEnum):
    """Onde está o restauro da biblioteca (`GET /api/cloud/restore`; #176)."""

    NONE = "none"  # nada a oferecer (sem conta, biblioteca com músicas, sem backup no Drive)
    OFFER = "offer"  # o Drive tem um backup e a biblioteca daqui está vazia
    NEEDS_UPDATE = "needs_update"  # o backup é de uma versão mais nova do app
    DOWNLOADING = "downloading"  # baixando o backup (antes de reiniciar)
    FINISHING = "finishing"  # banco trocado: assumindo o Drive e trazendo capas e ondas
    FAILED = "failed"  # a última tentativa não deu certo (motivo em `error_message`)


# Prioridade dentro da lane `cloud` (menor roda antes; ADR 0030, seção 5).
CLOUD_PRIORITIES: dict[JobKind, int] = {
    JobKind.CLOUD_CONNECT: 0,
    JobKind.CLOUD_FETCH: 10,
    JobKind.CLOUD_BACKUP: 20,
    JobKind.CLOUD_UPLOAD: 30,
    JobKind.CLOUD_TRASH: 40,
    JobKind.CLOUD_EVICT: 40,
    JobKind.CLOUD_RECONCILE: 50,
    JobKind.CLOUD_RESTORE: 0,
}
# Envio da biblioteca inteira (primeira sincronia e o que a reconciliação acha): depois das
# músicas recém-processadas e da lixeira, um arquivo por vez na lane `cloud`.
SYNC_UPLOAD_PRIORITY = 45
# Download de várias músicas de uma vez ("Trazer tudo", repertório `keep_local`): depois do
# que a pessoa abriu agora (`CLOUD_PRIORITIES`, 10), que não espera a fila toda.
BULK_FETCH_PRIORITY = 12

# Orçamento do disco local (ADR 0030, seção 4): `app_settings`, separado da conta.
SETTING_LOCAL_BUDGET = "local_budget_bytes"
# "Trazer tudo para o PC" suspende o orçamento até a pessoa voltar a usá-lo (ou desconectar).
SETTING_BUDGET_SUSPENDED = "local_budget_suspended"
DEFAULT_LOCAL_BUDGET_BYTES = 2 * 1024**3
# `last_used_at` renovado ao servir `/stems/*` no máximo uma vez por este intervalo.
LAST_USED_RENEW_S = 60.0
# Onde o `cloud_evict` guarda o que vai apagar até o commit (a lixeira da exclusão de música
# usa `.trash/{session_id}`: caminhos diferentes, nunca se misturam).
EVICT_TRASH_DIR = ".trash/evict"

# Restaurar num PC novo (ADR 0030, seção 8; #176).
# Oferta guardada pela reconciliação: o backup que o Drive tem e esta instalação pode restaurar.
SETTING_RESTORE_OFFER = "cloud_restore_offer"
# Presente entre a troca do banco e a reescrita do manifesto: esta instalação ainda vai assumir o
# Drive, então o `install_id` diferente do manifesto não pausa (é o do PC antigo).
SETTING_RESTORE_CLAIM = "cloud_restore_claim"
# Último restauro que não deu certo (a tela explica); some ao tentar de novo.
SETTING_RESTORE_ERROR = "cloud_restore_error"
# Pasta (em `STORAGE_ROOT`) do banco baixado e do pedido de troca para o próximo startup.
RESTORE_DIR = "restore"
RESTORE_DB_NAME = "stemma.db"
RESTORE_PENDING_NAME = "pending.json"
# Código de saída do backend depois de preparar o restauro: diferente de zero para o WinSW
# (`onfailure restart`) subir o serviço de novo, que então troca o banco.
RESTORE_EXIT_CODE = 75
# Tempo para o `cloud.updated` chegar às telas antes de o processo sair.
RESTORE_EXIT_DELAY_S = 1.5
# Tipos que ficam sempre no PC e voltam primeiro no restauro (a Biblioteca aparece completa).
LIGHT_FILE_KINDS: frozenset[CloudFileKind] = frozenset({CloudFileKind.PEAKS, CloudFileKind.COVER})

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
KIND_MUSIC_FOLDER = "musicas_folder"
KIND_SESSION_FOLDER = "session_folder"
KIND_STEMS_FOLDER = "stems_folder"
MUSIC_FOLDER_NAME = "musicas"
STEMS_FOLDER_NAME = "stems"
PROP_SESSION = "session_id"
PROP_NAME = "name"

# Upload resumable: o Drive exige pedaços múltiplos de 256 KiB.
UPLOAD_CHUNK_ALIGN = 256 * 1024
DEFAULT_UPLOAD_CHUNK = 8 * 1024 * 1024
