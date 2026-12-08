"""Ajustes do app no banco (`app_settings`, chave → valor JSON). Sem commit: quem chama decide."""

from typing import Any

from sqlalchemy.orm import Session

from app.db.models import AppSettingModel
from app.db.types import utcnow
from app.domain.cloud import (
    DEFAULT_LOCAL_BUDGET_BYTES,
    SETTING_BUDGET_SUSPENDED,
    SETTING_LOCAL_BUDGET,
)


def get_setting(db: Session, key: str, default: Any = None) -> Any:
    row = db.get(AppSettingModel, key)
    return default if row is None else row.value


def set_setting(db: Session, key: str, value: Any) -> None:
    row = db.get(AppSettingModel, key)
    if row is None:
        db.add(AppSettingModel(key=key, value=value))
    else:
        row.value = value
        row.updated_at = utcnow()
    db.flush()


def local_budget(db: Session) -> int:
    """Quanto o PC pode guardar de originais e stems (ADR 0030): padrão 2 GiB."""
    value = get_setting(db, SETTING_LOCAL_BUDGET, DEFAULT_LOCAL_BUDGET_BYTES)
    if isinstance(value, bool) or not isinstance(value, int) or value < 0:
        return DEFAULT_LOCAL_BUDGET_BYTES
    return value


def budget_suspended(db: Session) -> bool:
    """ "Trazer tudo para o PC" suspende o orçamento (o `cloud_evict` não libera nada)."""
    return get_setting(db, SETTING_BUDGET_SUSPENDED, False) is True
