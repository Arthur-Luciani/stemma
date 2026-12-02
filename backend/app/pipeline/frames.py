"""Quadros do vídeo para o Trocar capa (ADR 0025): os 3 automáticos do YouTube.

São imagens pequenas (480x360 com faixas pretas, cortadas pelo `trim_black`), mas o painel só
precisa de 48x48. Baixadas pelo backend, com timeout; falha = quadro que não aparece.
"""

import logging
import re
import urllib.parse
from collections.abc import Callable

from app.pipeline.album import REQUEST_TIMEOUT_S, http_get

logger = logging.getLogger(__name__)

FRAMES = ("1", "2", "3")
_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
_FETCH_ERRORS = (OSError, ValueError)


def youtube_video_id(url: str) -> str | None:
    """Id de 11 letras de um link do YouTube (watch, youtu.be, shorts, music); senão `None`."""
    parsed = urllib.parse.urlparse(url)
    host = (parsed.hostname or "").lower().removeprefix("www.").removeprefix("m.")
    candidate: str | None = None
    if host == "youtu.be":
        candidate = parsed.path.strip("/").split("/")[0]
    elif host == "youtube.com" or host.endswith(".youtube.com"):
        if parsed.path == "/watch":
            values = urllib.parse.parse_qs(parsed.query).get("v")
            candidate = values[0] if values else None
        else:
            parts = parsed.path.strip("/").split("/")
            if len(parts) >= 2 and parts[0] in {"shorts", "embed", "live", "v"}:
                candidate = parts[1]
    return candidate if candidate and _ID_RE.match(candidate) else None


class VideoFrames:
    def __init__(
        self,
        *,
        base_url: str = "https://i.ytimg.com",
        timeout: float = REQUEST_TIMEOUT_S,
        fetch: Callable[[str, float], bytes] = http_get,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout
        self._fetch = fetch

    def frame(self, source_url: str, which: str) -> bytes | None:
        video_id = youtube_video_id(source_url)
        if video_id is None or which not in FRAMES:
            return None
        try:
            return self._fetch(f"{self.base_url}/vi/{video_id}/hq{which}.jpg", self.timeout)
        except _FETCH_ERRORS as exc:
            logger.warning("Quadro %s do vídeo não veio (%s)", which, exc)
            return None
