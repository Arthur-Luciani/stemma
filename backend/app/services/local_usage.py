"""Quanto de disco as músicas ocupam no PC: originais (`source/`) e stems (`stems/`). É a conta do
orçamento (ADR 0030): uma função só, usada pelo `cloud_evict`, pelo `/api/system/disk` e pela
tela de armazenamento. Percorre pastas: não vai dentro de `cloud_status` (publicado a cada
arquivo enviado)."""

import os
from dataclasses import dataclass
from pathlib import Path

from app.storage import SESSIONS_DIR, Storage


@dataclass(frozen=True)
class LocalUsage:
    stems_bytes: int
    sources_bytes: int

    @property
    def total(self) -> int:
        return self.stems_bytes + self.sources_bytes


def folder_size(folder: Path, pattern: str = "*") -> int:
    """Soma o tamanho dos arquivos de uma pasta (recursivo); pasta ausente = 0."""
    if not folder.is_dir():
        return 0
    total = 0
    for file in folder.rglob(pattern):
        try:
            if file.is_file():
                total += file.stat().st_size
        except OSError:  # sumiu entre a listagem e o stat
            continue
    return total


def session_dirs(storage: Storage) -> list[Path]:
    sessions = storage.root / SESSIONS_DIR
    if not sessions.is_dir():
        return []
    with os.scandir(sessions) as entries:
        return [Path(entry.path) for entry in entries if entry.is_dir()]


def local_usage(storage: Storage) -> LocalUsage:
    dirs = session_dirs(storage)
    return LocalUsage(
        stems_bytes=sum(folder_size(d / "stems") for d in dirs),
        sources_bytes=sum(folder_size(d / "source") for d in dirs),
    )
