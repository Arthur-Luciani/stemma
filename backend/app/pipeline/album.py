"""Capa do álbum (ADR 0025): MusicBrainz para achar o álbum, Cover Art Archive para a imagem.

HTTP externo só daqui, sempre com timeout. Nada aqui levanta para quem chama: uma falha vira
`None` e um aviso no log, e o job segue com a thumb.

- **MusicBrainz**: 1 requisição por segundo por IP e User-Agent próprio. O `RateLimiter` é um
  só no processo (o job e o Trocar capa dividem); um 503 (limite estourado) tenta mais uma vez.
- **Cover Art Archive**: sem limite publicado; pede a miniatura de 250 px (o painel tem 48).
- **iTunes Search** (fallback, sem chave): quando o MusicBrainz falha (503, timeout, rede) ou não
  traz capa, busca por artista + título limpo e só aceita se os dois baterem.
"""

import json
import logging
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from app import __version__
from app.domain.text import (
    clean_search_title,
    normalize_artist,
    normalize_text,
    search_tokens,
)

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
# Sem estúdio, vale o álbum oficial ao vivo ou a coletânea (ex.: Bongo Fury); outros
# secundários (remix, demo, trilha...) não.
_FALLBACK_SECONDARY = frozenset({"live", "compilation"})
# Quantos discos candidatos tentar no CAA (cada um custa 1 req ao MusicBrainz) até achar capa.
MAX_GROUP_ATTEMPTS = 3
ITUNES_ARTWORK_SIZE = "600x600bb"
ITUNES_PREFIX = "itunes:"
ITUNES_LIMIT = 10
# Crédito composto ("Frank Zappa & The Mothers of Invention", "Zappa / Beefheart").
_CREDIT_SPLIT_RE = re.compile(
    r"\s*(?:&|/|\+|,|;|\band\b|\bwith\b|\bfeat\.?|\bfeaturing\b)\s*", re.IGNORECASE
)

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
    # Versão do buscador que gerou o resultado; sem ela (cache de antes da #233) vale 0.
    version: int = field(default=0, compare=False)

    def to_json(self) -> dict[str, Any]:
        return {
            "release_group": self.release_group,
            "releases": [{"id": r.id, "label": r.label} for r in self.releases],
            "version": self.version,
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
        raw = data.get("version")
        version = raw if isinstance(raw, int) else 0
        return cls(data.get("release_group"), releases, version)

    @property
    def stale(self) -> bool:
        """Resultado vazio de um buscador mais velho: vale buscar de novo (#233)."""
        return self.found is None and self.version < SEARCH_VERSION

    @property
    def found(self) -> AlbumRelease | None:
        return self.releases[0] if self.releases else None


# Sobe quando o buscador melhora (#231, #232...): "não achou" guardado por uma versão menor é
# rebuscado ao abrir o Trocar capa. Capas achadas não são tocadas.
SEARCH_VERSION = 1

NOT_FOUND = AlbumSearch(None, (), SEARCH_VERSION)


class AlbumCovers:
    def __init__(
        self,
        *,
        musicbrainz_url: str = "https://musicbrainz.org",
        coverart_url: str = "https://coverartarchive.org",
        itunes_url: str = "https://itunes.apple.com",
        min_score: int = 90,
        timeout: float = REQUEST_TIMEOUT_S,
        fetch: Fetch = http_get,
        limiter: RateLimiter = MUSICBRAINZ_LIMITER,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self.musicbrainz_url = musicbrainz_url.rstrip("/")
        self.coverart_url = coverart_url.rstrip("/")
        self.itunes_url = itunes_url.rstrip("/")
        self.min_score = min_score
        self.timeout = timeout
        self._fetch = fetch
        self._limiter = limiter
        self._sleep = sleep

    # --- MusicBrainz -------------------------------------------------------------

    def search(self, artist: str, title: str) -> AlbumSearch | None:
        """Álbum da música: MusicBrainz primeiro; sem capa ou fora do ar, iTunes. `None` = não
        deu para buscar (rede, limite, resposta estranha): tente de novo outra hora."""
        result = self._search_musicbrainz(artist, title)
        if result is not None and result.found is not None:
            return result
        release = self._search_itunes(artist, title)
        if release is None:
            return result
        group = result.release_group if result is not None else None
        return AlbumSearch(group, (release,), SEARCH_VERSION)

    def _search_musicbrainz(self, artist: str, title: str) -> AlbumSearch | None:
        try:
            data = self._search_recordings(artist, title)
            groups = rank_release_groups(data, artist, self.min_score)
            if not groups:
                logger.info("Capa do álbum: nada confiável para %s — %s", artist, title)
                return NOT_FOUND
            # O mais provável pode não ter capa no CAA (homônimo obscuro): tenta os próximos.
            for group in groups:
                releases = self._musicbrainz(
                    "release", {"release-group": group, "limit": "100", "fmt": "json"}
                )
                editions = releases_with_front(releases)
                if editions:
                    # A automática é a capa que a comunidade escolheu para o disco no CAA; as
                    # edições (reedições, países, variações de encarte) ficam como "outras capas".
                    main = AlbumRelease(
                        f"{GROUP_PREFIX}{group}", f"{editions[0].label[:4]} · principal"
                    )
                    return AlbumSearch(group, (main, *editions[: MAX_RELEASES - 1]), SEARCH_VERSION)
            return AlbumSearch(groups[0], (), SEARCH_VERSION)
        except (*_FETCH_ERRORS, KeyError, TypeError) as exc:
            logger.warning("Capa do álbum: busca no MusicBrainz falhou (%s)", exc)
            return None

    def _search_recordings(self, artist: str, title: str) -> Any:
        """Gravações candidatas: busca exata (título limpo entre aspas) e, se voltar vazia,
        uma busca flexível por palavras."""
        clean = clean_search_title(title)
        suffix = " AND primarytype:album AND status:official"
        queries = [f'recording:"{_escape(clean)}" AND artist:"{_escape(artist)}"{suffix}']
        words, artist_words = search_tokens(clean).split(), search_tokens(artist).split()
        if words and artist_words:
            queries.append(
                f"recording:({' AND '.join(words)}) AND artist:({' AND '.join(artist_words)})"
                f"{suffix}"
            )
        data: Any = {}
        for query in queries:
            data = self._musicbrainz(
                "recording", {"query": query, "limit": str(SEARCH_LIMIT), "fmt": "json"}
            )
            if data.get("recordings"):
                break
        return data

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
        if release_id.startswith(ITUNES_PREFIX):
            return self._itunes_front(release_id.removeprefix(ITUNES_PREFIX))
        url = f"{self.coverart_url}/{entity}/{urllib.parse.quote(mbid)}/front-250"
        try:
            return self._fetch(url, self.timeout)
        except _FETCH_ERRORS as exc:
            logger.warning("Capa do álbum: Cover Art Archive falhou (%s)", exc)
            return None

    # --- iTunes Search -----------------------------------------------------------

    def _search_itunes(self, artist: str, title: str) -> AlbumRelease | None:
        clean = clean_search_title(title)
        if not clean or not normalize_artist(artist):
            return None
        query = urllib.parse.urlencode(
            {"term": f"{artist} {clean}", "entity": "song", "limit": str(ITUNES_LIMIT)}
        )
        try:
            data = json.loads(self._fetch(f"{self.itunes_url}/search?{query}", self.timeout))
            return pick_itunes_release(data, artist, clean)
        except (*_FETCH_ERRORS, KeyError, TypeError, AttributeError) as exc:
            logger.warning("Capa do álbum: busca no iTunes falhou (%s)", exc)
            return None

    def _itunes_front(self, collection_id: str) -> bytes | None:
        """Capa do álbum do iTunes (o id guardado é só o número; a URL vem de uma consulta)."""
        if not collection_id.isdigit():
            return None
        try:
            data = json.loads(
                self._fetch(f"{self.itunes_url}/lookup?id={collection_id}", self.timeout)
            )
            art = str(data["results"][0]["artworkUrl100"])
            return self._fetch(itunes_artwork_url(art), self.timeout)
        except (*_FETCH_ERRORS, KeyError, IndexError, TypeError) as exc:
            logger.warning("Capa do álbum: iTunes falhou (%s)", exc)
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
    # Crédito composto num nome só ("Frank Zappa & The Mothers of Invention"): vale se o
    # artista é um dos integrantes. "Frank Zappa Tribute Band" não é.
    parts = [part for n in names for part in _CREDIT_SPLIT_RE.split(n)]
    return any(normalize_artist(n) == wanted for n in [*names, joined, *parts] if n)


def _is_studio_album(release: dict[str, Any]) -> bool:
    group = release.get("release-group") or {}
    return (
        str(group.get("primary-type") or "").lower() == _ALBUM
        and not group.get("secondary-types")
        and str(release.get("status") or "").lower() == "official"
    )


def _album_tier(release: dict[str, Any]) -> int | None:
    """0 = álbum de estúdio oficial; 1 = álbum oficial ao vivo/coletânea; `None` = não serve."""
    if _is_studio_album(release):
        return 0
    group = release.get("release-group") or {}
    secondary = {str(t).lower() for t in group.get("secondary-types") or []}
    if (
        str(group.get("primary-type") or "").lower() == _ALBUM
        and str(release.get("status") or "").lower() == "official"
        and secondary <= _FALLBACK_SECONDARY
    ):
        return 1
    return None


def rank_release_groups(
    data: dict[str, Any], artist: str, min_score: int, limit: int = MAX_GROUP_ATTEMPTS
) -> list[str]:
    """Release groups candidatos entre as gravações com nota alta e artista batendo.

    Só a melhor categoria: álbuns de estúdio oficiais; sem nenhum, os oficiais ao vivo ou
    coletânea. Dentro dela, o mais citado pelas gravações primeiro (o homônimo obscuro de 1972
    aparece em uma, o álbum de verdade em várias), depois a nota e a data mais antiga."""
    stats: dict[str, list[Any]] = {}  # id -> [gravações, melhor nota, data mais antiga, categoria]
    for rec in data.get("recordings") or []:
        score = int(rec.get("score") or 0)
        if score < min_score or not artist_matches(artist, rec.get("artist-credit") or []):
            continue
        seen: set[str] = set()
        for rel in rec.get("releases") or []:
            tier = _album_tier(rel)
            gid = str((rel.get("release-group") or {}).get("id") or "")
            if tier is None or not gid:
                continue
            date = str(rel.get("date") or "9999")
            entry = stats.setdefault(gid, [0, 0, date, tier])
            if gid not in seen:
                seen.add(gid)
                entry[0] += 1
            entry[1] = max(entry[1], score)
            entry[2] = min(entry[2], date)
            entry[3] = min(entry[3], tier)
    if not stats:
        return []
    best = min(entry[3] for entry in stats.values())
    ranked = sorted(
        (gid for gid, entry in stats.items() if entry[3] == best),
        key=lambda gid: (-stats[gid][0], -stats[gid][1], stats[gid][2], gid),
    )
    return ranked[:limit]


def pick_release_group(data: dict[str, Any], artist: str, min_score: int) -> str | None:
    """O release group mais provável (o primeiro de `rank_release_groups`)."""
    ranked = rank_release_groups(data, artist, min_score, limit=1)
    return ranked[0] if ranked else None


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


def itunes_artwork_url(artwork_url_100: str) -> str:
    """`.../100x100bb.jpg` -> versão de 600 px."""
    return re.sub(r"/\d+x\d+(bb)?\.", f"/{ITUNES_ARTWORK_SIZE}.", artwork_url_100)


def pick_itunes_release(data: dict[str, Any], artist: str, clean_title: str) -> AlbumRelease | None:
    """Primeiro resultado do iTunes cujo artista **e** título batem com os da música."""
    wanted = normalize_text(clean_title)
    for item in data.get("results") or []:
        if not item.get("collectionId") or not item.get("artworkUrl100"):
            continue
        if not artist_matches(artist, [{"name": str(item.get("artistName") or "")}]):
            continue
        if normalize_text(clean_search_title(str(item.get("trackName") or ""))) != wanted:
            continue
        year = str(item.get("releaseDate") or "")[:4]
        label = " · ".join(p for p in (year, "iTunes") if p)
        return AlbumRelease(f"{ITUNES_PREFIX}{item['collectionId']}", label)
    return None
