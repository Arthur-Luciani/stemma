"""Armazenamento na nuvem (ADR 0030). Nenhum campo de token: o schema não tem onde pôr um."""

from datetime import datetime

from pydantic import BaseModel, Field

from app.domain.cloud import CloudProvider, CloudState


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
