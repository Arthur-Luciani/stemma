"""Uso de disco do `STORAGE_ROOT`, por categoria (stems, originais, exports, backups)."""

import shutil

from sqlalchemy.orm import Session

from app.schemas.disk import DiskUsageOut
from app.services.app_settings import budget_suspended, local_budget
from app.services.cloud import remote_only_totals
from app.services.local_usage import folder_size, local_usage, session_dirs
from app.services.retention import BACKUP_PATTERN
from app.storage import BACKUPS_DIR, Storage


class DiskUsageService:
    def __init__(self, db: Session, storage: Storage, exports_keep: int, backups_keep: int) -> None:
        self.db = db
        self.storage = storage
        self.exports_keep = exports_keep
        self.backups_keep = backups_keep

    def usage(self) -> DiskUsageOut:
        root = self.storage.root
        volume = shutil.disk_usage(root)
        usage = local_usage(self.storage)
        cloud_only_sessions, cloud_only_bytes = remote_only_totals(self.db)
        return DiskUsageOut(
            total_bytes=volume.total,
            free_bytes=volume.free,
            stems_bytes=usage.stems_bytes,
            sources_bytes=usage.sources_bytes,
            local_bytes=usage.total,
            cloud_only_bytes=cloud_only_bytes,
            cloud_only_sessions=cloud_only_sessions,
            budget_bytes=local_budget(self.db),
            budget_suspended=budget_suspended(self.db),
            exports_bytes=sum(folder_size(d / "exports") for d in session_dirs(self.storage)),
            backups_bytes=folder_size(root / BACKUPS_DIR, BACKUP_PATTERN),
            exports_keep=self.exports_keep,
            backups_keep=self.backups_keep,
        )
