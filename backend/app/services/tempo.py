"""Andamento da música (#212, ADR 0033): medir uma vez, guardar, e deixar o usuário informar.

O job de processamento já mede na separação; este serviço cobre as músicas de antes da #212
(medidas na primeira vez que o Treino abre) e o BPM informado à mão.
"""

import logging
import uuid

from app.db.models import SessionModel
from app.domain.enums import MAX_BPM, MIN_BPM, SessionState, Stem, TempoStatus
from app.domain.errors import AppError, ConflictError, InvalidInputError
from app.pipeline.audio import Ffmpeg
from app.pipeline.tempo import measure_tempo
from app.services.sessions import SessionService
from app.storage import Storage

logger = logging.getLogger(__name__)


class TempoService:
    def __init__(self, sessions: SessionService, storage: Storage, ffmpeg: Ffmpeg) -> None:
        self.sessions = sessions
        self.storage = storage
        self.ffmpeg = ffmpeg

    def measure(self, session_id: uuid.UUID) -> SessionModel:
        """Mede o andamento se a música nunca foi medida; senão devolve como está (o resultado
        "não consegui" também vale: não se mede de novo)."""
        session = self.sessions.get(session_id)
        if session.bpm_status is not None:
            return session
        drums = (session.stems or {}).get(Stem.DRUMS.value)
        if session.state is not SessionState.READY or drums is None:
            raise ConflictError("session_not_ready", "A música ainda não está pronta.")
        path = self.storage.resolve(drums)
        if not path.is_file():
            raise AppError(
                "stems_missing",
                "Os arquivos desta música não estão no PC. Abra o mixer para trazê-los de volta.",
                409,
            )
        result = measure_tempo(self.ffmpeg, path)
        if result is None:
            raise AppError("tempo_unavailable", "Não deu para medir o ritmo agora.", 503)
        # Pode ter sido informado à mão enquanto a análise rodava: o do usuário vale.
        self.sessions.db.refresh(session)
        if session.bpm_status is None:
            self._save(session, result.bpm, result.status)
        return session

    def set_manual(self, session_id: uuid.UUID, bpm: float) -> SessionModel:
        """O BPM que o usuário informou (vale sobre a detecção)."""
        if not MIN_BPM <= bpm <= MAX_BPM:
            raise InvalidInputError(
                "invalid_bpm", f"Informe um BPM entre {MIN_BPM:.0f} e {MAX_BPM:.0f}."
            )
        session = self.sessions.get(session_id)
        self._save(session, round(bpm, 1), TempoStatus.MANUAL)
        return session

    def _save(self, session: SessionModel, bpm: float | None, status: TempoStatus) -> None:
        session.bpm = bpm
        session.bpm_status = status
        self.sessions.log_event(session.id, "tempo", {"bpm": bpm, "status": status.value})
        self.sessions.db.commit()
        logger.info("Sessão %s: andamento %s (%s)", session.code, bpm, status.value)
        self.sessions.events.session_updated(session.id)
