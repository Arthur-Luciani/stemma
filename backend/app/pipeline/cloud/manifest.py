"""O `manifest.json` do Drive (ADR 0030, seção 7): quem escreve e o que diz."""

from datetime import datetime
from typing import Any

from app import __version__
from app.domain.cloud import MANIFEST_FORMAT


def build_manifest(
    *,
    install_id: str,
    revision: object,
    now: datetime,
    file_id: str,
    name: str,
    md5: str,
    size: int,
    sessions: int,
) -> dict[str, Any]:
    return {
        "format": MANIFEST_FORMAT,
        "app_version": __version__,
        "alembic_revision": str(revision) if revision else None,
        "install_id": install_id,
        "generated_at": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "backup": {"file_id": file_id, "name": name, "md5": md5, "size": size},
        "sessions": sessions,
    }
