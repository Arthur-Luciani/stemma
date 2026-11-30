"""Backfill da capa em LED (ADR 0021): dá capa às sessões que existiam antes dela.

As thumbs não ficam guardadas (o `raw/` é apagado ao fim do job), então cada sessão sem capa
baixa só a thumb de novo, pelo yt-dlp, e passa pela mesma geração do pipeline. Roda pela CLI
(`python -m app.cli covers`), com o app no ar ou parado.
"""

import logging
import shutil
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Protocol

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import SessionModel
from app.domain.enums import SessionState
from app.domain.errors import AppError
from app.pipeline.audio import Ffmpeg
from app.pipeline.cover import save_cover
from app.storage import Storage

logger = logging.getLogger(__name__)

# Sessões com job andando ganham a capa do próprio job.
_BUSY_STATES = (SessionState.QUEUED, SessionState.DOWNLOADING, SessionState.SEPARATING)
# Pausa entre uma sessão e outra, para não martelar o YouTube.
DEFAULT_PAUSE_S = 1.0


class ThumbnailFetcher(Protocol):
    def download_thumbnail(self, url: str, dest_dir: Path) -> Path | None: ...


@dataclass
class CoverBackfillReport:
    # Códigos (ST-###) de cada desfecho.
    generated: list[str] = field(default_factory=list)
    missing: list[str] = field(default_factory=list)
    failed: list[str] = field(default_factory=list)
    pending: list[str] = field(default_factory=list)


class CoverBackfillService:
    def __init__(
        self,
        db: Session,
        storage: Storage,
        fetcher: ThumbnailFetcher,
        ffmpeg: Ffmpeg,
        *,
        pause_s: float = DEFAULT_PAUSE_S,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self.db = db
        self.storage = storage
        self.fetcher = fetcher
        self.ffmpeg = ffmpeg
        self.pause_s = pause_s
        self.sleep = sleep

    def pending(self, limit: int | None = None) -> list[SessionModel]:
        """Sessões sem capa e sem job andando, das mais novas para as mais antigas."""
        query = (
            select(SessionModel)
            .where(SessionModel.cover.is_(None), SessionModel.state.not_in(_BUSY_STATES))
            .order_by(SessionModel.created_at.desc())
            .limit(limit)
        )
        return list(self.db.scalars(query))

    def run(self, *, dry_run: bool = False, limit: int | None = None) -> CoverBackfillReport:
        report = CoverBackfillReport()
        sessions = self.pending(limit)
        if dry_run:
            report.pending = [s.code for s in sessions]
            return report
        for i, session in enumerate(sessions):
            if i:
                self.sleep(self.pause_s)
            self._one(session, report)
        return report

    def _one(self, session: SessionModel, report: CoverBackfillReport) -> None:
        tmp = self.storage.resolve(Storage.raw_dir(session.id))
        try:
            thumbnail = self.fetcher.download_thumbnail(session.source_url, tmp)
            if thumbnail is None:
                logger.info("%s: o vídeo não tem thumb", session.code)
                report.missing.append(session.code)
                return
            session.cover = save_cover(self.storage, self.ffmpeg, session.id, thumbnail)
            self.db.commit()
            report.generated.append(session.code)
        except (AppError, OSError, ValueError) as exc:
            self.db.rollback()
            logger.warning("%s: capa não gerada (%s)", session.code, exc)
            report.failed.append(session.code)
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
