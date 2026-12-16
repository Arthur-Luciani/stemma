"""Busca de fontes (Descobrir): texto ou link, via yt-dlp."""

from typing import Protocol

from app.pipeline.download import SearchResult
from app.schemas.search import SearchResultOut


class SearchClient(Protocol):
    """O `YtDlpClient` (real) ou o `FakeSearchClient` (pipeline falso)."""

    def search(self, query: str) -> list[SearchResult]: ...


class SearchService:
    def __init__(self, client: SearchClient) -> None:
        self.client = client

    def search(self, query: str) -> list[SearchResultOut]:
        """Lista vazia = nenhum resultado; YouTube fora do ar levanta `youtube_unavailable`."""
        return [SearchResultOut.model_validate(r) for r in self.client.search(query)]
