from pydantic import BaseModel


class DiskUsageOut(BaseModel):
    """Uso de disco do `STORAGE_ROOT` por categoria e espaço do volume dele (em bytes)."""

    total_bytes: int
    free_bytes: int
    stems_bytes: int
    # Áudios originais guardados (#153), em `sessions/{id}/source/`.
    sources_bytes: int
    # "No PC" (#175): originais + stems, a conta do orçamento. O resto (peaks, capas, exports,
    # backups) não entra.
    local_bytes: int
    # "Só na nuvem" (#175): original e stems que saíram do PC e têm cópia conferida no Drive.
    cloud_only_bytes: int
    cloud_only_sessions: int
    # Orçamento do disco local e se "Trazer tudo para o PC" o suspendeu.
    budget_bytes: int
    budget_suspended: bool
    exports_bytes: int
    backups_bytes: int
    # Limites de retenção em vigor (`EXPORTS_KEEP` por sessão, `BACKUPS_KEEP`).
    exports_keep: int
    backups_keep: int
