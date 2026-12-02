"""Busca da capa do álbum (ADR 0025) com um MusicBrainz falso: nada de rede."""

import io
import json
import urllib.error
from collections.abc import Callable
from typing import Any

import pytest

from app.pipeline.album import (
    NOT_FOUND,
    USER_AGENT,
    AlbumCovers,
    AlbumRelease,
    AlbumSearch,
    RateLimiter,
    artist_matches,
)

RG = "rg-invisible-touch"


def recording(
    score: int, artist: str, *, group: str = RG, primary: str = "Album", **extra: Any
) -> dict[str, Any]:
    return {
        "score": score,
        "artist-credit": [{"name": artist, "joinphrase": ""}],
        "releases": [
            {
                "id": "rel-x",
                "status": "Official",
                "date": "1986-06-09",
                "release-group": {"id": group, "primary-type": primary, **extra},
            }
        ],
    }


RELEASES = {
    "releases": [
        {
            "id": "rel-2007",
            "status": "Official",
            "date": "2007-04-02",
            "country": "XE",
            "disambiguation": "remaster",
            "cover-art-archive": {"front": True},
        },
        {"id": "rel-sem-capa", "date": "1990", "cover-art-archive": {"front": False}},
        {
            "id": "rel-1986",
            "status": "Official",
            "date": "1986-06-09",
            "country": "GB",
            "cover-art-archive": {"front": True},
        },
    ]
}


class FakeMusicBrainz:
    """Faz o papel do `http_get`: responde pela URL e conta as chamadas."""

    def __init__(self, recordings: list[dict[str, Any]], *, fail: Callable[[], None] | None = None):
        self.recordings = recordings
        self.fail = fail
        self.urls: list[str] = []

    def __call__(self, url: str, timeout: float) -> bytes:
        self.urls.append(url)
        assert timeout > 0
        if self.fail is not None:
            self.fail()
        if "/ws/2/recording" in url:
            return json.dumps({"recordings": self.recordings}).encode()
        if "/ws/2/release" in url:
            return json.dumps(RELEASES).encode()
        if "front-250" in url:
            return b"jpeg"
        raise AssertionError(url)


class NoWait(RateLimiter):
    def __init__(self) -> None:
        super().__init__(interval=0)


def covers(fetch: FakeMusicBrainz, **kwargs: Any) -> AlbumCovers:
    return AlbumCovers(fetch=fetch, limiter=NoWait(), sleep=lambda _s: None, **kwargs)


def test_aceita_com_nota_alta_e_artista_batendo() -> None:
    fetch = FakeMusicBrainz([recording(100, "Genesis")])

    result = covers(fetch).search("Genesis", "Invisible Touch")

    assert result == AlbumSearch(
        RG,
        (
            AlbumRelease("rel-1986", "1986 · GB"),
            AlbumRelease("rel-2007", "2007 · XE · remaster"),
        ),
    )
    assert "query=recording" in fetch.urls[0]
    assert "release-group=rg-invisible-touch" in fetch.urls[1]


def test_recusa_por_nota_baixa() -> None:
    fetch = FakeMusicBrainz([recording(70, "Genesis")])

    assert covers(fetch).search("Genesis", "Invisible Touch") == NOT_FOUND
    assert len(fetch.urls) == 1  # nem pede os lançamentos


def test_recusa_por_artista_diferente() -> None:
    fetch = FakeMusicBrainz([recording(100, "Genesis Tribute Band")])

    assert covers(fetch).search("Genesis", "Invisible Touch") == NOT_FOUND


def test_nota_minima_configuravel() -> None:
    fetch = FakeMusicBrainz([recording(85, "Genesis")])

    assert covers(fetch).search("Genesis", "Invisible Touch") == NOT_FOUND
    result = covers(fetch, min_score=80).search("Genesis", "Invisible Touch")
    assert result is not None and result.found is not None


def test_prefere_o_album_de_estudio_a_coletanea() -> None:
    fetch = FakeMusicBrainz(
        [
            recording(100, "Genesis", group="rg-coletanea", **{"secondary-types": ["Compilation"]}),
            recording(98, "Genesis"),
        ]
    )

    result = covers(fetch).search("Genesis", "Invisible Touch")

    assert result is not None and result.release_group == RG


def test_timeout_nao_levanta() -> None:
    def timeout() -> None:
        raise TimeoutError("lento")

    assert covers(FakeMusicBrainz([], fail=timeout)).search("Genesis", "X") is None


def test_rede_fora_nao_levanta() -> None:
    def offline() -> None:
        raise urllib.error.URLError("sem rede")

    fetch = FakeMusicBrainz([], fail=offline)
    assert covers(fetch).search("Genesis", "X") is None
    assert covers(fetch).front("rel-1986") is None


def test_503_tenta_mais_uma_vez() -> None:
    calls = {"n": 0}
    waits: list[float] = []

    def busy_once() -> None:
        calls["n"] += 1
        if calls["n"] == 1:
            raise urllib.error.HTTPError("u", 503, "busy", {}, io.BytesIO())  # type: ignore[arg-type]

    fetch = FakeMusicBrainz([recording(100, "Genesis")], fail=busy_once)
    album = AlbumCovers(fetch=fetch, limiter=NoWait(), sleep=waits.append)

    result = album.search("Genesis", "Invisible Touch")

    assert result is not None and result.found is not None
    assert waits == [2.0]


def test_503_duas_vezes_desiste() -> None:
    def busy() -> None:
        raise urllib.error.HTTPError("u", 503, "busy", {}, io.BytesIO())  # type: ignore[arg-type]

    assert covers(FakeMusicBrainz([], fail=busy)).search("Genesis", "X") is None


def test_resposta_estranha_nao_levanta() -> None:
    def garbage(url: str, timeout: float) -> bytes:
        return b"<html>"

    album = AlbumCovers(fetch=garbage, limiter=NoWait())
    assert album.search("Genesis", "X") is None


def test_front_pede_a_miniatura_de_250() -> None:
    fetch = FakeMusicBrainz([])

    assert covers(fetch).front("rel-1986") == b"jpeg"
    assert fetch.urls == ["https://coverartarchive.org/release/rel-1986/front-250"]


def test_limitador_espaca_as_chamadas() -> None:
    now = {"t": 100.0}
    slept: list[float] = []

    def sleep(seconds: float) -> None:
        slept.append(seconds)
        now["t"] += seconds

    limiter = RateLimiter(interval=1.1, clock=lambda: now["t"], sleep=sleep)
    limiter.wait()
    limiter.wait()
    now["t"] += 5
    limiter.wait()

    assert slept == [pytest.approx(1.1)]


def test_user_agent_sem_dado_pessoal() -> None:
    assert USER_AGENT.startswith("Stemma/")
    assert "@" not in USER_AGENT and "github" not in USER_AGENT.lower()


@pytest.mark.parametrize(
    ("artist", "credit", "ok"),
    [
        ("Genesis", [{"name": "Genesis"}], True),
        ("genesis", [{"name": "Génesis"}], True),
        (
            "Simon & Garfunkel",
            [{"name": "Simon", "joinphrase": " & "}, {"name": "Garfunkel"}],
            True,
        ),
        ("Daft Punk", [{"name": "Daft Punk", "joinphrase": " feat. "}, {"name": "Pharrell"}], True),
        ("Yes", [{"name": "Genesis"}], False),
        ("", [{"name": ""}], False),
    ],
)
def test_artista_batendo(artist: str, credit: list[dict[str, Any]], ok: bool) -> None:
    assert artist_matches(artist, credit) is ok


def test_resultado_vai_e_volta_do_banco() -> None:
    search = AlbumSearch(RG, (AlbumRelease("a", "1986"),))

    assert AlbumSearch.from_json(search.to_json()) == search
    assert AlbumSearch.from_json(None) is None
    assert AlbumSearch.from_json(NOT_FOUND.to_json()) == NOT_FOUND
