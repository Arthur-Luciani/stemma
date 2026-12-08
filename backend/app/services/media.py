"""Arquivos de uma sessão servidos ao app: áudio dos stems, peaks da waveform e o painel da
capa."""

import uuid
from dataclasses import dataclass
from pathlib import Path

from app.domain.enums import Stem
from app.domain.errors import NotFoundError
from app.services.sessions import SessionService
from app.storage import Storage

# Formato de cada stem pela extensão (#167): Opus em WebM nos novos, MP3 nos de antes.
STEM_MEDIA_TYPES = {".webm": "audio/webm", ".mp3": "audio/mpeg"}


@dataclass(frozen=True)
class MediaFile:
    path: Path
    media_type: str


class MediaService:
    def __init__(self, sessions: SessionService, storage: Storage) -> None:
        self.sessions = sessions
        self.storage = storage

    def stem_audio(self, session_id: uuid.UUID, stem: Stem) -> MediaFile:
        """O arquivo que o banco aponta, no formato em que foi gerado (WebM/Opus ou MP3)."""
        session = self.sessions.get(session_id)
        rel = dict(session.stems or {}).get(stem.value)
        if rel is None:
            raise _stem_not_found()
        path = self._existing(rel)
        # O player toca por Range: o uso é renovado espaçado, não a cada requisição (#175).
        self.sessions.touch_if_stale(session)
        media_type = STEM_MEDIA_TYPES.get(path.suffix.lower(), "application/octet-stream")
        return MediaFile(path, media_type)

    def stem_peaks(self, session_id: uuid.UUID, stem: Stem) -> Path:
        if stem.value not in self._stems(session_id):
            raise _stem_not_found()
        return self._existing(Storage.stem_peaks(session_id, stem.value))

    def source_peaks(self, session_id: uuid.UUID) -> Path:
        """Peaks do áudio baixado (ADR 0026). Só existem enquanto a música é processada."""
        self.sessions.get(session_id)
        path = self.storage.resolve(Storage.source_peaks(session_id))
        if not path.is_file():
            raise NotFoundError(
                "source_peaks_not_found", "Esta música não tem os peaks do áudio baixado."
            )
        return path

    def cover_panel(self, session_id: uuid.UUID) -> Path:
        """Painel grande da capa em LED (ADR 0021), usado na porta (#68)."""
        self.sessions.get(session_id)
        path = self.storage.resolve(Storage.cover_panel(session_id))
        if not path.is_file():
            raise NotFoundError("cover_not_found", "Esta música não tem capa em LED.")
        return path

    def _stems(self, session_id: uuid.UUID) -> dict[str, str]:
        return dict(self.sessions.get(session_id).stems or {})

    def _existing(self, rel: str) -> Path:
        path = self.storage.resolve(rel)
        if not path.is_file():
            raise _stem_not_found()
        return path


def _stem_not_found() -> NotFoundError:
    return NotFoundError("stem_not_found", "Este stem não existe nesta sessão.")
