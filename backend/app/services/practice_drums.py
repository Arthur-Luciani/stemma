"""O preparo da bateria para a Prática (ADR 0040, issue #331): o kit, os sons e a volta.

O perfil conduz a conversa e o celular só repassa as mensagens. Aqui ela fica guardada: cada
chamada junta as respostas da bateria e refaz a conversa do começo, sem nada em memória.
"""

import logging
import uuid
from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import PracticeDrumSetupModel
from app.db.types import utcnow
from app.domain.errors import ConflictError, NotFoundError
from app.domain.practice.drums.profile import DrumProfile, DrumSetupError, SetupStep
from app.domain.practice.drums.registry import profile_by_id, profile_for_device
from app.schemas.practice import DrumSetupIn, DrumSetupOut

logger = logging.getLogger(__name__)

_ERRORS = {
    "no_reply": (
        "drum_setup_no_reply",
        "A bateria parou de responder. Confira se ela está ligada e com o Bluetooth MIDI ativo, e"
        " prepare de novo nos Ajustes.",
    ),
    "rejected": (
        "drum_setup_rejected",
        "A bateria não ficou no kit da Prática com os sons certos. Prepare de novo nos Ajustes.",
    ),
}


def _hex(messages: Sequence[bytes]) -> list[str]:
    return [m.hex(" ").upper() for m in messages]


class DrumSetupService:
    def __init__(self, db: Session) -> None:
        self.db = db

    def advance(self, data: DrumSetupIn) -> DrumSetupOut:
        """O próximo passo do preparo, dadas as respostas ao anterior."""
        if data.session is None:
            profile = profile_for_device(data.device_name)
            if profile is None:
                # Bateria sem perfil: nada a preparar, a pessoa ajusta o kit na mão.
                return DrumSetupOut(done=True)
            row = self._start(profile, data.device_name)
        else:
            row, profile = self._resume(data.session)
            if not row.done:
                row.replies = [*row.replies, data.replies]
        try:
            step = self._replay(row, profile)
        except DrumSetupError as exc:
            self.db.commit()
            logger.warning(
                "Preparo da bateria (%s) falhou: %s, depois de %d respostas",
                row.profile,
                exc.reason,
                len(row.replies),
            )
            raise ConflictError(*_ERRORS[exc.reason]) from exc
        if step.done and not row.done:
            logger.info("Bateria pronta para a Prática (%s)", row.profile)
        row.originals = dict(step.originals)
        row.done = step.done
        # Antes de responder: o passo pode mudar a bateria, e só o que está guardado desfaz.
        self.db.commit()
        return DrumSetupOut(
            profile=row.profile,
            session=row.id,
            send=_hex(step.send),
            await_replies=step.await_replies,
            timeout_ms=step.timeout_ms,
            wait_ms=step.wait_ms,
            restore=_hex(step.restore),
            done=step.done,
        )

    def _start(self, profile: DrumProfile, device_name: str) -> PracticeDrumSetupModel:
        known = self.db.scalar(
            select(PracticeDrumSetupModel.originals)
            .where(PracticeDrumSetupModel.profile == profile.id)
            .order_by(PracticeDrumSetupModel.created_at.desc())
            .limit(1)
        )
        row = PracticeDrumSetupModel(
            id=uuid.uuid4(),
            profile=profile.id,
            device_name=device_name,
            known=known or {},
            originals=known or {},
            replies=[],
            done=False,
            created_at=utcnow(),
        )
        self.db.add(row)
        return row

    def _resume(self, session: uuid.UUID) -> tuple[PracticeDrumSetupModel, DrumProfile]:
        row = self.db.get(PracticeDrumSetupModel, session)
        profile = profile_by_id(row.profile) if row is not None else None
        if row is None or profile is None:
            raise NotFoundError(
                "drum_setup_not_found",
                "O PC não tem este preparo da bateria. Prepare de novo nos Ajustes.",
            )
        return row, profile

    def _replay(self, row: PracticeDrumSetupModel, profile: DrumProfile) -> SetupStep:
        conversation = profile.setup(row.known)
        step = next(conversation)
        for replies in row.replies:
            step = conversation.send([bytes.fromhex(r) for r in replies])
        return step
