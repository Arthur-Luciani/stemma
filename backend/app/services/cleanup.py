"""Limpeza de arquivos órfãos no `STORAGE_ROOT` (CLI `python -m app.cli cleanup`).

Remove o que nenhuma linha do banco referencia: pastas de sessões excluídas, a lixeira,
sobras de processamento (`raw/`, `work/`) de sessões paradas, stems de sessões que não
estão prontas e arquivos de export sem registro. O original guardado (`source/`, #153) de uma
sessão que existe nunca é órfão, em nenhum estado: é dele que se separa de novo. Aplica também
a retenção: exports prontos além dos `exports_keep` mais recentes de cada sessão e backups do
banco além dos `backups_keep` mais novos (a idade mínima não vale para isso: os mais novos
sempre ficam).

Nada que esteja em `cloud_files` sai daqui (#174), nem de uma música excluída esperando a
lixeira do Drive: quem cuida desses arquivos é a sincronia com a nuvem.

A CLI pode rodar com o servidor no ar: o retrato do banco é tirado uma vez, então só sai o
que está parado há mais de `min_age_s` (um job ou export que começou depois do retrato
está mexendo nos arquivos agora e é poupado).
"""

import logging
import shutil
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import CloudFileModel, ExportModel, JobModel, SessionModel
from app.domain.enums import ACTIVE_JOB_STATES, SessionState
from app.services.retention import prune_backups, prune_exports
from app.services.sessions import TRASH_DIR
from app.storage import SESSIONS_DIR, Storage

logger = logging.getLogger(__name__)

# Idade mínima (desde a última modificação) para algo ser considerado órfão.
DEFAULT_MIN_AGE_S = 3600.0


@dataclass
class CleanupReport:
    removed: list[str] = field(default_factory=list)
    freed_bytes: int = 0


class CleanupService:
    def __init__(
        self, db: Session, storage: Storage, *, exports_keep: int, backups_keep: int
    ) -> None:
        self.db = db
        self.storage = storage
        self.exports_keep = exports_keep
        self.backups_keep = backups_keep

    def run(self, *, dry_run: bool = False, min_age_s: float = DEFAULT_MIN_AGE_S) -> CleanupReport:
        report = CleanupReport()
        self._cutoff = time.time() - min_age_s
        sessions = {
            s.id: s.state
            for s in self.db.execute(select(SessionModel.id, SessionModel.state)).all()
        }
        busy = set(
            self.db.scalars(
                select(JobModel.session_id).where(JobModel.state.in_(ACTIVE_JOB_STATES))
            ).all()
        )
        export_paths = {p for p in self.db.scalars(select(ExportModel.path)).all() if p is not None}
        self._protected = [
            self.storage.resolve(rel) for rel in self.db.scalars(select(CloudFileModel.rel_path))
        ]

        trash = self.storage.root / TRASH_DIR
        if trash.exists():
            self._remove(trash, report, dry_run)

        root = self.storage.root / SESSIONS_DIR
        for folder in sorted(root.iterdir()) if root.exists() else []:
            session_id = _parse_uuid(folder.name)
            if session_id is None or session_id not in sessions:
                self._remove(folder, report, dry_run)
                continue
            if session_id in busy:
                continue
            leftovers = [Storage.raw_dir(session_id), Storage.work_dir(session_id)]
            if sessions[session_id] is not SessionState.READY:
                leftovers.append(Storage.stems_dir(session_id))
            for rel in leftovers:
                path = self.storage.resolve(rel)
                if path.exists():
                    self._remove(path, report, dry_run)
            exports = self.storage.resolve(Storage.exports_dir(session_id))
            for file in sorted(exports.iterdir()) if exports.exists() else []:
                if self.storage.relative(file) not in export_paths:
                    self._remove(file, report, dry_run)

        for session_id, state in sessions.items():
            if state is SessionState.READY and session_id not in busy:
                pruned = prune_exports(
                    self.db, self.storage, session_id, self.exports_keep, dry_run=dry_run
                )
                report.removed.extend(pruned.removed)
                report.freed_bytes += pruned.freed_bytes
        backups = prune_backups(self.storage, self.backups_keep, dry_run=dry_run)
        report.removed.extend(backups.removed)
        report.freed_bytes += backups.freed_bytes
        return report

    def _remove(self, path: Path, report: CleanupReport, dry_run: bool) -> None:
        if any(p == path or p.is_relative_to(path) for p in self._protected):
            logger.debug("Na sincronia com a nuvem, fica: %s", path)
            return
        if _newest_mtime(path) > self._cutoff:
            logger.debug("Recente demais para limpar: %s", path)
            return
        size = _size(path)
        report.removed.append(self.storage.relative(path))
        report.freed_bytes += size
        if dry_run:
            return
        if path.is_dir():
            shutil.rmtree(path, ignore_errors=True)
        else:
            path.unlink(missing_ok=True)
        logger.info("Removido: %s (%d bytes)", path, size)


def _parse_uuid(text: str) -> uuid.UUID | None:
    try:
        return uuid.UUID(text)
    except ValueError:
        return None


def _newest_mtime(path: Path) -> float:
    newest = path.stat().st_mtime
    if path.is_dir():
        for child in path.rglob("*"):
            newest = max(newest, child.stat().st_mtime)
    return newest


def _size(path: Path) -> int:
    if path.is_file():
        return path.stat().st_size
    return sum(f.stat().st_size for f in path.rglob("*") if f.is_file())
