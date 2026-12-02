from pydantic import BaseModel, ConfigDict

from app.domain.enums import VideoKind


class SearchResultOut(BaseModel):
    """Um resultado da busca. Os campos casam com o `SessionCreate` (rascunho), menos o `kind`."""

    model_config = ConfigDict(from_attributes=True)

    source_url: str
    source_title: str
    source_channel: str | None
    duration_s: float | None
    thumbnail_url: str | None
    # Sugestões tiradas do título do vídeo/canal; o usuário confirma.
    artist: str
    title: str
    # Tipo provável do vídeo (#79), pelo título e pelo canal: a etiqueta do resultado.
    kind: VideoKind


class SearchOut(BaseModel):
    items: list[SearchResultOut]
