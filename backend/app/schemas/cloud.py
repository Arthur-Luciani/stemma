"""Armazenamento na nuvem (ADR 0030). Nenhum campo de token: o schema não tem onde pôr um."""

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from app.domain.cloud import CloudFileKind, CloudProvider, CloudState, RemoteState, RestoreState


class CloudBudgetIn(BaseModel):
    """Novo orçamento do disco local (originais + stems), em bytes."""

    model_config = ConfigDict(extra="forbid")

    bytes: int = Field(ge=0, le=1024**5)


class CloudFileIssueOut(BaseModel):
    """Um arquivo de música com problema na nuvem (sumiu do Drive, MD5 divergente…)."""

    session_id: uuid.UUID
    session_code: str
    artist: str
    title: str
    kind: CloudFileKind
    name: str
    remote_state: RemoteState
    error_code: str | None
    message: str


class CloudLibraryOut(BaseModel):
    """As músicas na nuvem (#174): uso, fila e erros."""

    # Bytes das cópias conferidas no Drive (só o que o Stemma enviou).
    cloud_bytes: int
    cloud_files: int
    # Músicas com envio por fazer (na fila ou com arquivo sem cópia conferida).
    pending_sessions: int
    # Arquivos já conhecidos sem cópia conferida (as músicas que ainda não rodaram não entram).
    pending_files: int
    pending_bytes: int
    # Arquivos de músicas excluídas esperando a lixeira do Drive.
    trash_pending: int
    # Drive cheio (`403 storageQuotaExceeded`): os envios esperam espaço.
    uploads_paused: bool
    # Uso e limite do Drive inteiro (nulo = ainda não lido; limite nulo = sem limite).
    drive_usage_bytes: int | None
    drive_limit_bytes: int | None
    last_reconcile_at: datetime | None
    # Orçamento do disco local (#175) e o que saiu do PC. O uso atual no PC vem de
    # `GET /api/system/disk` (`local_bytes`): contar pastas não cabe aqui, que é publicado a cada
    # arquivo enviado.
    budget_bytes: int
    # "Trazer tudo para o PC" suspende o orçamento até voltar a usá-lo ou desconectar.
    budget_suspended: bool
    cloud_only_sessions: int
    cloud_only_bytes: int
    # Músicas sendo baixadas agora (na fila ou rodando).
    fetching_sessions: int
    issues: list[CloudFileIssueOut]
    # Quantos problemas existem (a lista vem cortada nos primeiros).
    issues_total: int


class CloudStatusOut(BaseModel):
    available: bool = Field(
        description="Falso = 'indisponível nesta instalação' (sem cliente OAuth ou sem cofre)."
    )
    provider: CloudProvider
    state: CloudState
    account_email: str | None
    account_name: str | None
    # Só no `connecting`: o que a pessoa digita em google.com/device.
    user_code: str | None
    verification_url: str | None
    code_expires_at: datetime | None
    connected_at: datetime | None
    last_backup_at: datetime | None
    last_backup_size: int | None
    # Backup na fila ou rodando (inclui o que espera a internet voltar).
    backup_active: bool
    backups_keep: int
    last_error_code: str | None
    last_error_message: str | None
    library: CloudLibraryOut


class CloudRestoreOut(BaseModel):
    """Restaurar a biblioteca do Google Drive num PC novo (ADR 0030, seção 8; #176).

    Lido só do banco (nunca consulta o Drive): a oferta vem da última conferência do Drive."""

    state: RestoreState
    # Do backup oferecido (data em que foi feito e quantas músicas tem).
    backup_at: datetime | None
    sessions: int | None
    # `downloading`: andamento do download do backup, 0–100.
    progress: float
    # `finishing`: capas e ondas já no PC e quantas existem no total.
    files_done: int
    files_total: int
    error_code: str | None
    error_message: str | None
