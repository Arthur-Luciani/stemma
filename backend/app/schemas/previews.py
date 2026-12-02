from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field


class PreviewCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # O `source_url` de um resultado da busca.
    source_url: Annotated[str, Field(min_length=1, max_length=2000)]


class PreviewOut(BaseModel):
    """Prévia pronta: o áudio fica em `GET /api/previews/{id}/audio`."""

    id: str
