"""Presets de mix do usuário: perfis globais por stem, com "Na Mixagem" (ADR 0018 e 0023)."""

import logging
import uuid
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.models import MixPresetModel
from app.domain.enums import STEMS, Stem
from app.domain.errors import ConflictError, InvalidInputError, NotFoundError
from app.domain.presets import ORIGINAL_SLOT
from app.schemas.presets import PresetCreate, PresetMixing, PresetOut, PresetStem, PresetUpdate

logger = logging.getLogger(__name__)


def _name_taken() -> ConflictError:
    return ConflictError("preset_name_taken", "Já existe um preset com esse nome.")


def _original_fixed() -> ConflictError:
    return ConflictError("preset_original_fixed", "O Original não muda.")


class PresetService:
    def __init__(self, db: Session) -> None:
        self.db = db

    def list_all(self) -> list[PresetOut]:
        rows = self.db.scalars(select(MixPresetModel)).all()
        # O Original, os da Mixagem na ordem e os Outros na ordem de criação: o match pega o
        # primeiro que bate, então essa é também a ordem de desempate.
        rows = sorted(
            rows,
            key=lambda r: (
                r.mixing_slot is None,
                r.mixing_slot or 0,
                r.position,
                r.name.lower(),
            ),
        )
        return [PresetOut.model_validate(_out(row)) for row in rows]

    def create(self, data: PresetCreate) -> PresetOut:
        name = data.name
        self._ensure_name_free(name)
        last = self.db.scalar(select(func.max(MixPresetModel.position)))
        row = MixPresetModel(
            name=name,
            position=0 if last is None else last + 1,
            mixing_slot=None,
            stems=_stems_json(data.stems),
            click=data.click.model_dump(),
        )
        self.db.add(row)
        self.db.commit()
        logger.info("Preset %r criado", name)
        return PresetOut.model_validate(_out(row))

    def update(self, preset_id: uuid.UUID, data: PresetUpdate) -> PresetOut:
        row = self._get_row(preset_id)
        if row.mixing_slot == ORIGINAL_SLOT:
            raise _original_fixed()
        if data.name is not None:
            self._ensure_name_free(data.name, except_id=preset_id)
            row.name = data.name
        if data.stems is not None:
            row.stems = _stems_json(data.stems)
        if data.click is not None:
            row.click = data.click.model_dump()
        self.db.commit()
        return PresetOut.model_validate(_out(row))

    def delete(self, preset_id: uuid.UUID) -> None:
        row = self._get_row(preset_id)
        if row.mixing_slot == ORIGINAL_SLOT:
            raise _original_fixed()
        self.db.delete(row)
        self.db.flush()
        # Um preset da Mixagem que sai libera o lugar; o que ficou sobe para o 1.
        self._compact_slots()
        self.db.commit()
        logger.info("Preset %r excluído", row.name)

    def set_mixing(self, data: PresetMixing) -> list[PresetOut]:
        rows = {row.id: row for row in self.db.scalars(select(MixPresetModel))}
        if len(data.ids) != len(set(data.ids)):
            raise InvalidInputError(
                "preset_mixing_invalid", "Um preset aparece uma vez só na Mixagem."
            )
        chosen = []
        for preset_id in data.ids:
            row = rows.get(preset_id)
            if row is None:
                raise NotFoundError("preset_not_found", "Preset não encontrado.")
            if row.mixing_slot == ORIGINAL_SLOT:
                raise _original_fixed()
            chosen.append(row)
        for row in rows.values():
            if row.mixing_slot not in (None, ORIGINAL_SLOT):
                row.mixing_slot = None
        # Solta os lugares antes de ocupar de novo: a coluna é única.
        self.db.flush()
        for slot, row in enumerate(chosen, start=1):
            row.mixing_slot = slot
        self.db.commit()
        return self.list_all()

    def _compact_slots(self) -> None:
        pinned = self.db.scalars(
            select(MixPresetModel)
            .where(MixPresetModel.mixing_slot > ORIGINAL_SLOT)
            .order_by(MixPresetModel.mixing_slot)
        ).all()
        if [r.mixing_slot for r in pinned] == list(range(1, len(pinned) + 1)):
            return
        for row in pinned:
            row.mixing_slot = None
        self.db.flush()
        for slot, row in enumerate(pinned, start=1):
            row.mixing_slot = slot

    def _get_row(self, preset_id: uuid.UUID) -> MixPresetModel:
        row = self.db.get(MixPresetModel, preset_id)
        if row is None:
            raise NotFoundError("preset_not_found", "Preset não encontrado.")
        return row

    def _ensure_name_free(self, name: str, except_id: uuid.UUID | None = None) -> None:
        # Sem diferenciar caixa: "bateria baixa" e "Bateria baixa" confundiriam no seletor.
        query = select(MixPresetModel.id).where(func.lower(MixPresetModel.name) == name.lower())
        if except_id is not None:
            query = query.where(MixPresetModel.id != except_id)
        if self.db.scalar(query) is not None:
            raise _name_taken()


def _stems_json(stems: dict[Stem, PresetStem]) -> dict[str, Any]:
    return {stem.value: stems[stem].model_dump() for stem in STEMS}


def _out(row: MixPresetModel) -> dict[str, object]:
    return {
        "id": row.id,
        "name": row.name,
        "position": row.position,
        "mixing_slot": row.mixing_slot,
        "stems": row.stems,
        "click": row.click or {},
    }
