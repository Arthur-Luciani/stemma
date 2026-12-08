import uuid
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

from app.domain.setlists import MAX_SETLIST_ITEMS, MAX_SETLIST_NAME
from app.schemas.sessions import SessionOut

# Os espaços saem antes de conferir o tamanho: "   " é vazio.
SetlistName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_SETLIST_NAME)
]


def _no_repeats(value: list[uuid.UUID]) -> list[uuid.UUID]:
    if len(set(value)) != len(value):
        raise ValueError("a mesma música aparece mais de uma vez")
    return value


class SetlistSave(BaseModel):
    """Repertório inteiro de uma vez (o Salvar do editor): nome e músicas na ordem do show."""

    model_config = ConfigDict(extra="forbid")

    name: SetlistName
    session_ids: Annotated[list[uuid.UUID], Field(max_length=MAX_SETLIST_ITEMS)] = []

    _ids = field_validator("session_ids")(_no_repeats)


class SetlistOut(BaseModel):
    id: uuid.UUID
    name: str
    # Quantas músicas tem.
    count: int
    # "Deixar o repertório no PC" (#175): as músicas dele nunca saem do PC.
    keep_local: bool = False
    # Com `session_id` na listagem: se essa música está nele (o "Adicionar a repertório").
    contains: bool | None = None


class SetlistKeepLocal(BaseModel):
    model_config = ConfigDict(extra="forbid")

    keep_local: bool


class SetlistListOut(BaseModel):
    items: list[SetlistOut]
    # Músicas na biblioteca inteira, sem filtro ("Todas as músicas · N").
    library_total: int


class SetlistDetailOut(BaseModel):
    """Repertório com as músicas na ordem do show (o editor)."""

    id: uuid.UUID
    name: str
    keep_local: bool = False
    sessions: list[SessionOut]
