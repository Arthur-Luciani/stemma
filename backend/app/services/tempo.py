"""Andamento e batidas da música (#212, ADR 0033; #214, ADR 0034): medir uma vez, guardar, e
deixar o usuário informar o BPM.

O job de processamento já mede na separação; este serviço cobre as músicas de antes da #212
(medidas na primeira vez que o Treino abre) e o BPM informado à mão.
"""

import logging
import uuid
from pathlib import Path

from app.db.models import SessionModel
from app.domain.enums import MAX_BPM, MIN_BPM, SessionState, Stem, TempoStatus
from app.domain.errors import AppError, ConflictError, InvalidInputError, NotFoundError
from app.pipeline.audio import Ffmpeg
from app.pipeline.beats import Beats, beats_fields
from app.pipeline.tempo import measure_beats, measure_tempo
from app.schemas.sessions import BeatsOut
from app.services.sessions import SessionService
from app.storage import Storage

logger = logging.getLogger(__name__)


class TempoService:
    def __init__(self, sessions: SessionService, storage: Storage, ffmpeg: Ffmpeg) -> None:
        self.sessions = sessions
        self.storage = storage
        self.ffmpeg = ffmpeg

    def measure(self, session_id: uuid.UUID) -> SessionModel:
        """Mede o andamento se a música nunca foi medida e acha as batidas se faltam (músicas de
        antes do clique, #214); senão devolve como está (o "não consegui" também vale: não se
        mede de novo)."""
        session = self.sessions.get(session_id)
        needs_tempo = session.bpm_status is None
        needs_beats = (
            session.bpm is not None
            and session.bpm_status is not TempoStatus.NONE
            and session.has_beats is None
        )
        if not needs_tempo and not needs_beats:
            return session
        path = self._drums_path(session)
        if needs_tempo:
            result = measure_tempo(self.ffmpeg, path)
            if result is None:
                raise AppError("tempo_unavailable", "Não deu para medir o ritmo agora.", 503)
            # Pode ter sido informado à mão enquanto a análise rodava: o do usuário vale.
            self.sessions.db.refresh(session)
            if session.bpm_status is None:
                self._save(session, result.bpm, result.status, result.beats)
        elif session.bpm is not None:
            try:
                beats = measure_beats(self.ffmpeg, path, session.bpm)
            except (AppError, OSError, ImportError, ValueError) as exc:
                logger.warning("Batidas de %s não foram achadas: %s", session.code, exc)
                raise AppError(
                    "beats_unavailable", "Não deu para achar as batidas agora.", 503
                ) from exc
            self._save(session, session.bpm, session.bpm_status or TempoStatus.NONE, beats)
        return session

    def set_manual(self, session_id: uuid.UUID, bpm: float) -> SessionModel:
        """O BPM que o usuário informou (vale sobre a detecção). As batidas são refeitas para ele:
        com o dobro ou a metade do andamento (170 → 85) as de antes ficariam erradas."""
        if not MIN_BPM <= bpm <= MAX_BPM:
            raise InvalidInputError(
                "invalid_bpm", f"Informe um BPM entre {MIN_BPM:.0f} e {MAX_BPM:.0f}."
            )
        session = self.sessions.get(session_id)
        bpm = round(bpm, 1)
        beats: Beats | None = None
        ran = False
        drums = (session.stems or {}).get(Stem.DRUMS.value)
        if session.state is SessionState.READY and drums is not None:
            path = self.storage.resolve(drums)
            if path.is_file():
                try:
                    beats = measure_beats(self.ffmpeg, path, bpm)
                    ran = True
                except (AppError, OSError, ImportError, ValueError) as exc:
                    # O BPM vale mesmo assim; as batidas ficam "nunca analisadas" (tenta de novo).
                    logger.warning("Batidas de %s não foram achadas: %s", session.code, exc)
        self._save(session, bpm, TempoStatus.MANUAL, beats, beats_ran=ran)
        return session

    def set_downbeat(self, session_id: uuid.UUID, offset: int) -> SessionModel:
        """Move o Tempo 1 do clique (#228). Fica à parte das batidas medidas: só o acento muda."""
        session = self.sessions.get(session_id)
        if not session.has_beats:
            raise NotFoundError("beats_not_found", "Esta música ainda não tem batidas medidas.")
        if session.downbeat_offset != offset:
            session.downbeat_offset = offset
            self.sessions.log_event(session.id, "downbeat", {"offset": offset})
            self.sessions.db.commit()
            self.sessions.events.session_updated(session.id)
        return session

    def beats(self, session_id: uuid.UUID) -> BeatsOut:
        """As batidas reais da música para o clique (#214)."""
        session = self.sessions.get(session_id)
        if not session.has_beats or not session.beats:
            raise NotFoundError("beats_not_found", "Esta música ainda não tem batidas medidas.")
        return BeatsOut(times=session.beats["times"], phase=session.beats["phase"])

    def _drums_path(self, session: SessionModel) -> Path:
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
        return path

    def _save(
        self,
        session: SessionModel,
        bpm: float | None,
        status: TempoStatus,
        beats: Beats | None = None,
        *,
        beats_ran: bool = True,
    ) -> None:
        session.bpm = bpm
        session.bpm_status = status
        for field, value in beats_fields(beats, ran=beats_ran).items():
            setattr(session, field, value)
        if beats_ran:
            # Batidas novas (outro BPM): o ajuste do Tempo 1 era sobre as de antes (#228).
            session.downbeat_offset = 0
        self.sessions.log_event(session.id, "tempo", {"bpm": bpm, "status": status.value})
        self.sessions.db.commit()
        logger.info("Sessão %s: andamento %s (%s)", session.code, bpm, status.value)
        self.sessions.events.session_updated(session.id)
