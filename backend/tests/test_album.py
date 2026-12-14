"""Busca da capa do álbum (ADR 0025) com um MusicBrainz falso: nada de rede."""

import email.message
import io
import json
import urllib.error
import urllib.parse
from collections.abc import Callable
from typing import Any

import pytest

from app.pipeline.album import (
    NOT_FOUND,
    SEARCH_VERSION,
    USER_AGENT,
    AlbumCovers,
    AlbumRelease,
    AlbumSearch,
    RateLimiter,
    artist_matches,
    rank_release_groups,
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

    def __init__(
        self,
        recordings: list[dict[str, Any]],
        *,
        fail: Callable[[], None] | None = None,
        pages: list[list[dict[str, Any]]] | None = None,
        releases: dict[str, dict[str, Any]] | None = None,
        itunes: list[dict[str, Any]] | None = None,
    ):
        self.itunes = itunes or []  # resultados do iTunes (vazio: não achou)
        self.recordings = recordings
        self.fail = fail
        self.pages = pages  # uma resposta de gravações por busca (exata, flexível)
        self.releases = releases  # lançamentos por release group
        self.urls: list[str] = []
        self.itunes_fail: Exception | None = None

    @property
    def recording_queries(self) -> list[str]:
        return [
            urllib.parse.parse_qs(urllib.parse.urlparse(u).query)["query"][0]
            for u in self.urls
            if "/ws/2/recording" in u
        ]

    @property
    def release_groups(self) -> list[str]:
        return [
            urllib.parse.parse_qs(urllib.parse.urlparse(u).query)["release-group"][0]
            for u in self.urls
            if "/ws/2/release?" in u
        ]

    def __call__(self, url: str, timeout: float) -> bytes:
        self.urls.append(url)
        assert timeout > 0
        if "itunes.apple.com/search" in url:
            if self.itunes_fail is not None:
                raise self.itunes_fail
            return json.dumps({"results": self.itunes}).encode()
        if "itunes.apple.com/lookup" in url:
            return json.dumps({"results": [ITUNES_ITEM]}).encode()
        if "mzstatic" in url:
            assert "600x600bb" in url
            return b"itunes-jpeg"
        if self.fail is not None:
            self.fail()
        if "/ws/2/recording" in url:
            if self.pages is not None:
                n = len(self.recording_queries) - 1
                return json.dumps({"recordings": self.pages[min(n, len(self.pages) - 1)]}).encode()
            return json.dumps({"recordings": self.recordings}).encode()
        if "/ws/2/release" in url:
            if self.releases is not None:
                group = self.release_groups[-1]
                return json.dumps(self.releases.get(group, {"releases": []})).encode()
            return json.dumps(RELEASES).encode()
        if "front-250" in url:
            return b"jpeg"
        raise AssertionError(url)


ITUNES_ITEM = {
    "artistName": "Genesis",
    "trackName": "Invisible Touch",
    "collectionId": 12345,
    "releaseDate": "1986-06-09T07:00:00Z",
    "artworkUrl100": "https://is1-ssl.mzstatic.com/image/x/Music/a/100x100bb.jpg",
}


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
            # A principal é a do disco no CAA; as edições vêm depois.
            AlbumRelease(f"group:{RG}", "1986 · principal"),
            AlbumRelease("rel-1986", "1986 · GB"),
            AlbumRelease("rel-2007", "2007 · XE · remaster"),
        ),
    )
    assert "query=recording" in fetch.urls[0]
    assert "release-group=rg-invisible-touch" in fetch.urls[1]


def test_recusa_por_nota_baixa() -> None:
    fetch = FakeMusicBrainz([recording(70, "Genesis")])

    assert covers(fetch).search("Genesis", "Invisible Touch") == NOT_FOUND
    assert fetch.release_groups == []  # nem pede os lançamentos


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


def _shed(retry_after: str | None = None) -> urllib.error.HTTPError:
    """503 do MusicBrainz descartando carga na busca ("search-shed")."""
    headers = email.message.Message()
    if retry_after is not None:
        headers["Retry-After"] = retry_after
    return urllib.error.HTTPError("u", 503, "busy", headers, io.BytesIO())


def test_503_tenta_de_novo_esperando_o_retry_after() -> None:
    calls = {"n": 0}
    waits: list[float] = []

    def busy_twice() -> None:
        calls["n"] += 1
        if calls["n"] == 1:
            raise _shed("1")  # pede 1 s: espera o mínimo de 2 s
        if calls["n"] == 2:
            raise _shed("4")

    fetch = FakeMusicBrainz([recording(100, "Genesis")], fail=busy_twice)
    album = AlbumCovers(fetch=fetch, limiter=NoWait(), sleep=waits.append)

    result = album.search("Genesis", "Invisible Touch")

    assert result is not None and result.found is not None
    assert waits == [2.0, 4.0]


def test_503_sem_parar_desiste_depois_de_4_tentativas() -> None:
    def busy() -> None:
        raise _shed("60")

    waits: list[float] = []
    fetch = FakeMusicBrainz([], fail=busy)
    album = AlbumCovers(fetch=fetch, limiter=NoWait(), sleep=waits.append)

    assert album.search("Genesis", "X") is None
    assert len([u for u in fetch.urls if "musicbrainz" in u]) == 4
    assert waits == [5.0, 5.0, 5.0]  # o Retry-After longo é limitado


def test_busca_filtra_album_oficial() -> None:
    fetch = FakeMusicBrainz([recording(100, "Genesis")])

    covers(fetch).search("Genesis", "Invisible Touch")

    query = urllib.parse.parse_qs(urllib.parse.urlparse(fetch.urls[0]).query)
    assert query["query"] == [
        'recording:"Invisible Touch" AND artist:"Genesis" AND primarytype:album AND status:official'
    ]
    assert query["limit"] == ["100"]


def test_outros_tipos_secundarios_nao_acham() -> None:
    """Remix, demo etc. não valem nem como último recurso: melhor a thumb que outro disco."""
    fetch = FakeMusicBrainz(
        [
            recording(100, "Yes", group="rg-remix", **{"secondary-types": ["Remix"]}),
            recording(100, "Yes", group="rg-demo", **{"secondary-types": ["Live", "Demo"]}),
            recording(100, "Yes", group="rg-single", primary="Single"),
        ]
    )

    assert covers(fetch).search("Yes", "Roundabout") == NOT_FOUND


def test_resposta_estranha_nao_levanta() -> None:
    def garbage(url: str, timeout: float) -> bytes:
        return b"<html>"

    album = AlbumCovers(fetch=garbage, limiter=NoWait())
    assert album.search("Genesis", "X") is None


def test_front_pede_a_miniatura_de_250() -> None:
    fetch = FakeMusicBrainz([])

    assert covers(fetch).front("rel-1986") == b"jpeg"
    assert covers(fetch).front(f"group:{RG}") == b"jpeg"
    assert fetch.urls == [
        "https://coverartarchive.org/release/rel-1986/front-250",
        f"https://coverartarchive.org/release-group/{RG}/front-250",
    ]


def test_disco_sem_edicao_com_capa_nao_tem_capa() -> None:
    fetch = FakeMusicBrainz([recording(100, "Genesis")])
    original = dict(RELEASES)
    RELEASES["releases"] = [{"id": "x", "cover-art-archive": {"front": False}}]
    try:
        result = covers(fetch).search("Genesis", "Invisible Touch")
    finally:
        RELEASES.update(original)

    assert result == AlbumSearch(RG, ())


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


# --- #231: ranking, fallback de capa, título limpo, ao vivo/coletânea e crédito composto ---


def rec(
    artist: str | list[dict[str, Any]],
    *groups: tuple[str, str],
    score: int = 100,
    secondary: tuple[str, ...] = (),
) -> dict[str, Any]:
    """Gravação com um lançamento oficial por (release group, data)."""
    credit = [{"name": artist}] if isinstance(artist, str) else artist
    group_extra: dict[str, Any] = {"secondary-types": list(secondary)} if secondary else {}
    return {
        "score": score,
        "artist-credit": credit,
        "releases": [
            {
                "id": f"rel-{gid}",
                "status": "Official",
                "date": date,
                "release-group": {"id": gid, "primary-type": "Album", **group_extra},
            }
            for gid, date in groups
        ],
    }


def with_cover(*group_ids: str) -> dict[str, dict[str, Any]]:
    return {
        gid: {
            "releases": [
                {
                    "id": f"rel-{gid}",
                    "status": "Official",
                    "date": "1983",
                    "cover-art-archive": {"front": True},
                }
            ]
        }
        for gid in group_ids
    }


def test_homonimo_sem_capa_cai_no_proximo_candidato() -> None:
    """Genesis — Mama: a banda colombiana (1972) é mais citada e não tem capa no CAA."""
    recordings = [
        rec("Génesis", ("rg-1972", "1972")),
        rec("Génesis", ("rg-1972", "1972")),
        rec("Genesis", ("rg-1983", "1983")),
    ]
    fetch = FakeMusicBrainz(recordings, releases=with_cover("rg-1983"))

    result = covers(fetch).search("Genesis", "Mama")

    assert result is not None and result.release_group == "rg-1983"
    assert result.found == AlbumRelease("group:rg-1983", "1983 · principal")
    assert fetch.release_groups == ["rg-1972", "rg-1983"]


def test_tenta_no_maximo_3_candidatos_e_depois_desiste() -> None:
    recordings = [rec("Genesis", (f"rg-{n}", f"19{70 + n}")) for n in range(5)]
    fetch = FakeMusicBrainz(recordings, releases={})

    result = covers(fetch).search("Genesis", "Mama")

    assert result == AlbumSearch("rg-0", ())  # buscou e não achou: não busca de novo
    assert fetch.release_groups == ["rg-0", "rg-1", "rg-2"]


def test_ranking_prefere_o_mais_citado_e_desempata_pela_data() -> None:
    data = {
        "recordings": [
            rec("Genesis", ("rg-antigo", "1972")),
            rec("Genesis", ("rg-novo", "1983"), ("rg-reedicao", "1990")),
            rec("Genesis", ("rg-novo", "1984"), ("rg-reedicao", "1991")),
            rec("Genesis", ("rg-empate", "1980")),
            rec("Genesis", ("rg-abaixo-da-nota", "1960"), score=50),
        ]
    }

    # Mais citados primeiro (2 gravações), desempate pela data mais antiga; a nota baixa fica fora.
    assert rank_release_groups(data, "Genesis", 90, limit=10) == [
        "rg-novo",
        "rg-reedicao",
        "rg-antigo",
        "rg-empate",
    ]


def test_estudio_vem_antes_de_ao_vivo_mesmo_menos_citado() -> None:
    data = {
        "recordings": [
            rec("Yes", ("rg-ao-vivo", "2025"), secondary=("Live",)),
            rec("Yes", ("rg-ao-vivo", "2025"), secondary=("Live",)),
            rec("Yes", ("rg-estudio", "1971")),
        ]
    }

    assert rank_release_groups(data, "Yes", 90) == ["rg-estudio"]


def test_sem_estudio_aceita_ao_vivo_e_coletanea() -> None:
    """Muffin Man (Bongo Fury, marcado Live) por Frank Zappa."""
    recordings = [
        rec("Frank Zappa", ("rg-bongo", "1975"), secondary=("Live",)),
        rec("Frank Zappa", ("rg-bongo", "1975"), secondary=("Live",)),
        rec("Frank Zappa", ("rg-best", "1991"), secondary=("Compilation",)),
    ]
    fetch = FakeMusicBrainz(recordings, releases=with_cover("rg-bongo", "rg-best"))

    result = covers(fetch).search("Frank Zappa", "Muffin Man")

    assert result is not None and result.release_group == "rg-bongo"
    assert fetch.release_groups == ["rg-bongo"]


def test_bootleg_ou_nao_oficial_continua_de_fora() -> None:
    data = {"recordings": [rec("Frank Zappa", ("rg-x", "1975"))]}
    data["recordings"][0]["releases"][0]["status"] = "Bootleg"

    assert rank_release_groups(data, "Frank Zappa", 90) == []


def test_titulo_com_ruido_e_limpo_na_busca() -> None:
    fetch = FakeMusicBrainz([recording(100, "Genesis")])

    covers(fetch).search("Genesis", "Mama (2007 Remaster)")

    assert fetch.recording_queries == [
        'recording:"Mama" AND artist:"Genesis" AND primarytype:album AND status:official'
    ]


def test_busca_exata_vazia_tenta_a_flexivel() -> None:
    fetch = FakeMusicBrainz(
        [],
        pages=[[], [recording(100, "Genesis")]],
        releases=with_cover(RG),
    )

    result = covers(fetch).search("Genesis", "Mama [Live at Wembley]")

    assert result is not None and result.release_group == RG
    assert fetch.recording_queries == [
        'recording:"Mama" AND artist:"Genesis" AND primarytype:album AND status:official',
        "recording:(mama) AND artist:(genesis) AND primarytype:album AND status:official",
    ]


def test_busca_exata_com_resultado_nao_faz_a_flexivel() -> None:
    fetch = FakeMusicBrainz([recording(100, "Genesis")])

    covers(fetch).search("Genesis", "Invisible Touch")

    assert len(fetch.recording_queries) == 1


def test_busca_flexivel_tambem_vazia_nao_acha() -> None:
    fetch = FakeMusicBrainz([], pages=[[], []])

    assert covers(fetch).search("Genesis", "Mama") == NOT_FOUND
    assert len(fetch.recording_queries) == 2
    assert fetch.release_groups == []


def test_credito_composto_do_zappa_acha_o_disco() -> None:
    recordings = [
        rec("Frank Zappa & The Mothers of Invention", ("rg-freak", "1966")),
        rec(
            [
                {"name": "Frank Zappa", "joinphrase": " & "},
                {"name": "The Mothers of Invention"},
            ],
            ("rg-freak", "1966"),
        ),
        rec("Zappa / Beefheart / Mothers", ("rg-bongo", "1975"), secondary=("Live",)),
    ]
    fetch = FakeMusicBrainz(recordings, releases=with_cover("rg-freak"))

    result = covers(fetch).search("Frank Zappa", "Trouble Every Day")

    assert result is not None and result.release_group == "rg-freak"
    # "Zappa / Beefheart / Mothers" só bate para quem busca por "Zappa".
    assert rank_release_groups({"recordings": recordings}, "Zappa", 90) == ["rg-bongo"]


@pytest.mark.parametrize(
    "credit",
    ["Frank Zappa Tribute Band", "The Zappa Project & Friends", "Beefheart & The Magic Band"],
)
def test_credito_de_outro_artista_ou_tributo_nao_vale(credit: str) -> None:
    fetch = FakeMusicBrainz([rec(credit, ("rg-tributo", "2001"))])

    assert covers(fetch).search("Frank Zappa", "Trouble Every Day") == NOT_FOUND
    assert fetch.release_groups == []


def test_credito_composto_em_artist_matches() -> None:
    credit = [{"name": "Frank Zappa & The Mothers of Invention"}]
    assert artist_matches("Frank Zappa", credit)
    assert artist_matches("The Mothers of Invention", credit)
    assert not artist_matches("Frank", credit)
    assert not artist_matches("Frank Zappa", [{"name": "Frank Zappa Tribute Band"}])


# --- #232: fallback via iTunes Search ---


def http_503() -> None:
    raise urllib.error.HTTPError("u", 503, "shed", email.message.Message(), io.BytesIO(b""))


def test_musicbrainz_503_cai_no_itunes() -> None:
    fetch = FakeMusicBrainz([], itunes=[ITUNES_ITEM], fail=http_503)
    # o 503 só vale para o MusicBrainz: o iTunes responde antes do `fail`
    result = covers(fetch).search("Genesis", "Invisible Touch (Official Video)")

    assert result == AlbumSearch(None, (AlbumRelease("itunes:12345", "1986 · iTunes"),))
    assert any("itunes.apple.com/search" in u for u in fetch.urls)
    assert "Official" not in next(u for u in fetch.urls if "itunes" in u)


def test_musicbrainz_sem_capa_cai_no_itunes() -> None:
    fetch = FakeMusicBrainz([recording(70, "Genesis")], itunes=[ITUNES_ITEM])

    result = covers(fetch).search("Genesis", "Invisible Touch")

    assert result is not None and result.found == AlbumRelease("itunes:12345", "1986 · iTunes")


def test_grupo_sem_capa_no_caa_guarda_o_grupo_e_usa_itunes() -> None:
    fetch = FakeMusicBrainz(
        [recording(100, "Genesis")], releases={RG: {"releases": []}}, itunes=[ITUNES_ITEM]
    )

    result = covers(fetch).search("Genesis", "Invisible Touch")

    assert result is not None and result.release_group == RG
    assert result.found == AlbumRelease("itunes:12345", "1986 · iTunes")


def test_musicbrainz_com_capa_nao_consulta_o_itunes() -> None:
    fetch = FakeMusicBrainz([recording(100, "Genesis")], itunes=[ITUNES_ITEM])

    result = covers(fetch).search("Genesis", "Invisible Touch")

    assert result is not None and result.found is not None
    assert not result.found.id.startswith("itunes:")
    assert not any("itunes" in u for u in fetch.urls)


@pytest.mark.parametrize(
    "override",
    [{"artistName": "Genesis Tribute Band"}, {"trackName": "Land of Confusion"}],
)
def test_itunes_rejeita_artista_ou_titulo_diferente(override: dict[str, Any]) -> None:
    fetch = FakeMusicBrainz([], itunes=[{**ITUNES_ITEM, **override}])

    assert covers(fetch).search("Genesis", "Invisible Touch") == NOT_FOUND


def test_musicbrainz_fora_e_itunes_sem_resultado_tenta_depois() -> None:
    fetch = FakeMusicBrainz([], fail=http_503)

    assert covers(fetch).search("Genesis", "Invisible Touch") is None


def test_itunes_com_erro_nao_derruba_a_busca() -> None:
    fetch = FakeMusicBrainz([])
    fetch.itunes_fail = urllib.error.URLError("sem rede")

    assert covers(fetch).search("Genesis", "Invisible Touch") == NOT_FOUND


def test_front_do_itunes_baixa_a_versao_grande() -> None:
    fetch = FakeMusicBrainz([])

    assert covers(fetch).front("itunes:12345") == b"itunes-jpeg"
    assert covers(fetch).front("itunes:../x") is None


def test_versao_do_cache_marca_nao_achou_antigo() -> None:
    old = AlbumSearch.from_json({"release_group": None, "releases": []})
    assert old is not None and old.version == 0 and old.stale  # sem versão: de antes
    legacy = AlbumSearch.from_json({"release_group": "rg", "releases": [], "x": 1})
    assert legacy is not None and legacy.version == 0 and legacy.stale
    assert not NOT_FOUND.stale
    assert NOT_FOUND.to_json()["version"] == SEARCH_VERSION
    found = AlbumSearch("rg", (AlbumRelease("a", "1986"),), 0)
    assert not found.stale  # com capa nunca é rebuscado
