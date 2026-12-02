"""Capa do álbum (ADR 0025): MusicBrainz para achar o álbum, Cover Art Archive para a imagem.

HTTP externo só daqui, sempre com timeout. Nada aqui levanta para quem chama: uma falha vira
`None` e um aviso no log, e o job segue com a thumb.

- **MusicBrainz**: 1 requisição por segundo por IP e User-Agent próprio. O `RateLimiter` é um
  só no processo (o job e o Trocar capa dividem); um 503 (limite estourado) tenta mais uma vez.
- **Cover Art Archive**: sem limite publicado; pede a miniatura de 250 px (o painel tem 48).
"""

import json
import logging
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from app import __version__
from app.domain.text import normalize_artist

logger = logging.getLogger(__name__)

USER_AGENT = f"Stemma/{__version__} ( app pessoal )"
MIN_INTERVAL_S = 1.1
# 503 do MusicBrainz: quase sempre o servidor de busca descartando carga ("search-shed",
# `Retry-After: 1`), não o nosso limite. Tenta de novo algumas vezes, esperando o que ele pede.
RETRY_AFTER_S = 2.0
MAX_RETRY_AFTER_S = 5.0
ATTEMPTS = 4
REQUEST_TIMEOUT_S = 10.0
MAX_IMAGE_BYTES = 2 * 1024 * 1024
MAX_RELEASES = 6
# Músicas conhecidas têm centenas de gravações (ao vivo, bootlegs): a busca já filtra álbum
# oficial e traz bastante para o de estúdio mais antigo aparecer.
SEARCH_LIMIT = 100
# Release group de "álbum de estúdio": tipo Album, sem secundário (coletânea, ao vivo...).
_ALBUM = "album"

Fetch = Callable[[str, float], bytes]
# `AlbumRelease.id` da capa principal do disco (a do release group no CAA).
GROUP_PREFIX = "group:"


class RateLimiter:
    """Espaça as chamadas em `interval` segundos, entre threads do mesmo processo."""

    def __init__(
        self,
        interval: float = MIN_INTERVAL_S,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self.interval = interval
        self._clock = clock
        self._sleep = sleep
        self._lock = threading.Lock()
        self._last: float | None = None

    def wait(self) -> None:
        with self._lock:
            now = self._clock()
            if self._last is not None:
                delay = self._last + self.interval - now
                if delay > 0:
                    self._sleep(delay)
                    now = self._clock()
            self._last = now


# Um só no processo: o job e o Trocar capa respeitam o mesmo 1 req/s.
MUSICBRAINZ_LIMITER = RateLimiter()


def http_get(url: str, timeout: float) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        data: bytes = response.read(MAX_IMAGE_BYTES + 1)
    if len(data) > MAX_IMAGE_BYTES:
        raise ValueError("resposta grande demais")
    return data


_FETCH_ERRORS = (urllib.error.URLError, TimeoutError, OSError, ValueError)


@dataclass(frozen=True)
class AlbumRelease:
    id: str
    label: str


@dataclass(frozen=True)
class AlbumSearch:
    """O que a busca achou. `releases` vazio: buscou e não achou (não se busca de novo)."""

    release_group: str | None
    releases: tuple[AlbumRelease, ...]

    def to_json(self) -> dict[str, Any]:
        return {
            "release_group": self.release_group,
            "releases": [{"id": r.id, "label": r.label} for r in self.releases],
        }

    @classmethod
    def from_json(cls, data: dict[str, Any] | None) -> "AlbumSearch | None":
        if not data:
            return None
        releases = tuple(
            AlbumRelease(str(r["id"]), str(r.get("label", "")))
            for r in data.get("releases") or []
            if isinstance(r, dict) and r.get("id")
        )
        return cls(data.get("release_group"), releases)

    @property
    def found(self) -> AlbumRelease | None:
        return self.releases[0] if self.releases else None


NOT_FOUND = AlbumSearch(None, ())


class AlbumCovers:
    def __init__(
        self,
        *,
        musicbrainz_url: str = "https://musicbrainz.org",
        coverart_url: str = "https://coverartarchive.org",
        min_score: int = 90,
        timeout: float = REQUEST_TIMEOUT_S,
        fetch: Fetch = http_get,
        limiter: RateLimiter = MUSICBRAINZ_LIMITER,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self.musicbrainz_url = musicbrainz_url.rstrip("/")
        self.coverart_url = coverart_url.rstrip("/")
        self.min_score = min_score
        self.timeout = timeout
        self._fetch = fetch
        self._limiter = limiter
        self._sleep = sleep

    # --- MusicBrainz -------------------------------------------------------------

    def search(self, artist: str, title: str) -> AlbumSearch | None:
        """Álbum da música, com nota alta e artista batendo. `None` = não deu para buscar
        (rede, limite, resposta estranha): tente de novo outra hora."""
        try:
            query = (
                f'recording:"{_escape(title)}" AND artist:"{_escape(artist)}"'
                " AND primarytype:album AND status:official"
            )
            data = self._musicbrainz(
                "recording", {"query": query, "limit": str(SEARCH_LIMIT), "fmt": "json"}
            )
            group = pick_release_group(data, artist, self.min_score)
            if group is None:
                logger.info("Capa do álbum: nada confiável para %s — %s", artist, title)
                return NOT_FOUND
            releases = self._musicbrainz(
                "release", {"release-group": group, "limit": "100", "fmt": "json"}
            )
            editions = releases_with_front(releases)
            if not editions:
                return AlbumSearch(group, ())
            # A automática é a capa que a comunidade escolheu para o disco no CAA; as edições
            # (reedições, países, variações de encarte) ficam como "outras capas".
            main = AlbumRelease(f"{GROUP_PREFIX}{group}", f"{editions[0].label[:4]} · principal")
            return AlbumSearch(group, (main, *editions[: MAX_RELEASES - 1]))
        except (*_FETCH_ERRORS, KeyError, TypeError) as exc:
            logger.warning("Capa do álbum: busca no MusicBrainz falhou (%s)", exc)
            return None

    def _musicbrainz(self, entity: str, params: dict[str, str]) -> Any:
        url = f"{self.musicbrainz_url}/ws/2/{entity}?{urllib.parse.urlencode(params)}"
        for attempt in range(1, ATTEMPTS + 1):
            self._limiter.wait()
            try:
                return json.loads(self._fetch(url, self.timeout))
            except urllib.error.HTTPError as exc:
                if exc.code == 503 and attempt < ATTEMPTS:
                    self._sleep(_retry_after(exc))
                    continue
                raise
        raise AssertionError("inalcançável")  # pragma: no cover

    # --- Cover Art Archive -------------------------------------------------------

    def front(self, release_id: str) -> bytes | None:
        """Capa de 250 px do lançamento (ou do disco, `group:<id>`); `None` se não deu."""
        entity, mbid = (
            ("release-group", release_id.removeprefix(GROUP_PREFIX))
            if release_id.startswith(GROUP_PREFIX)
            else ("release", release_id)
        )
        url = f"{self.coverart_url}/{entity}/{urllib.parse.quote(mbid)}/front-250"
        try:
            return self._fetch(url, self.timeout)
        except _FETCH_ERRORS as exc:
            logger.warning("Capa do álbum: Cover Art Archive falhou (%s)", exc)
            return None


# --- funções puras (testáveis sem rede) -------------------------------------------


def _retry_after(exc: urllib.error.HTTPError) -> float:
    try:
        seconds = float(exc.headers.get("Retry-After") or RETRY_AFTER_S) if exc.headers else 0
    except ValueError:
        seconds = RETRY_AFTER_S
    return min(MAX_RETRY_AFTER_S, max(RETRY_AFTER_S, seconds))


def _escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace('"', '\\"')


def artist_matches(artist: str, credits: list[dict[str, Any]]) -> bool:
    """O artista da música bate com o crédito: com o crédito inteiro ("Simon & Garfunkel")
    ou com um dos nomes dele (feat. e afins ficam de fora pela normalização)."""
    wanted = normalize_artist(artist)
    if not wanted:
        return False
    names = [str(c.get("name") or c.get("artist", {}).get("name") or "") for c in credits]
    joined = "".join(str(c.get("name") or "") + str(c.get("joinphrase") or "") for c in credits)
    return any(normalize_artist(n) == wanted for n in [*names, joined] if n)


def _is_studio_album(release: dict[str, Any]) -> bool:
    group = release.get("release-group") or {}
    return (
        str(group.get("primary-type") or "").lower() == _ALBUM
        and not group.get("secondary-types")
        and str(release.get("status") or "").lower() == "official"
    )


def pick_release_group(data: dict[str, Any], artist: str, min_score: int) -> str | None:
    """Release group do álbum da música entre as gravações com nota alta e artista batendo:
    o álbum de estúdio oficial mais antigo. Sem um (só ao vivo, coletânea, bootleg), nenhum:
    melhor a thumb que a capa de outro disco."""
    accepted = [
        rec
        for rec in data.get("recordings") or []
        if int(rec.get("score") or 0) >= min_score
        and artist_matches(artist, rec.get("artist-credit") or [])
    ]
    releases = [rel for rec in accepted for rel in rec.get("releases") or []]
    studio = [rel for rel in releases if _is_studio_album(rel)]
    if not studio:
        return None
    best = min(studio, key=lambda rel: str(rel.get("date") or "9999"))
    return str(best["release-group"]["id"])


def release_label(release: dict[str, Any]) -> str:
    parts = [
        str(release.get("date") or "")[:4],
        str(release.get("country") or ""),
        str(release.get("disambiguation") or ""),
    ]
    return " · ".join(p for p in parts if p) or str(release.get("title") or "Álbum")


def releases_with_front(data: dict[str, Any]) -> tuple[AlbumRelease, ...]:
    """Lançamentos do release group com capa no CAA: os oficiais mais antigos primeiro."""
    with_front = [
        rel
        for rel in data.get("releases") or []
        if (rel.get("cover-art-archive") or {}).get("front") and rel.get("id")
    ]
    with_front.sort(
        key=lambda rel: (
            str(rel.get("status") or "").lower() != "official",
            str(rel.get("date") or "9999"),
        )
    )
    return tuple(AlbumRelease(str(r["id"]), release_label(r)) for r in with_front[:MAX_RELEASES])
