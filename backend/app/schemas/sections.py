import uuid
from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.domain.sections import MAX_SECTION_NAME

SectionName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_SECTION_NAME)
]
Seconds = Annotated[float, Field(ge=0)]


class SectionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: SectionName
    start_s: Seconds
    end_s: Seconds


class SectionUpdate(BaseModel):
    """Só os campos enviados mudam (renomear, ajustar A ou B)."""

    model_config = ConfigDict(extra="forbid")

    name: SectionName | None = None
    start_s: Seconds | None = None
    end_s: Seconds | None = None


class SectionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    start_s: float
    end_s: float
    created_at: datetime
    updated_at: datetime


class SectionListOut(BaseModel):
    items: list[SectionOut]
