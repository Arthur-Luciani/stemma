"""Agregados do histórico e do Seu treino (#297): funções puras, com tentativas montadas à mão."""

import uuid
from datetime import UTC, date, datetime, timedelta

from app.domain.practice.history import (
    TentativaResumo,
    bpm_limpo,
    dia_local,
    ganho_no_mes,
    marcas_de_limpo,
    resumo,
    tendencias,
)
from app.domain.rudiments import RUDIMENTS

PARADIDDLE = RUDIMENTS[15]
SINGLE_STROKE_ROLL = RUDIMENTS[0]
BRASILIA = timedelta(hours=-3)
# Quinta, 17/12/2026, 21h em Brasília (meia-noite do dia 18 em UTC).
AGORA = datetime(2026, 12, 18, 0, 0, tzinfo=UTC)


def t(
    dia: str,
    bpm: int,
    limpa: bool,
    n: int = 16,
    hora: int = 20,
    tocado_ms: float = 12000.0,
    firmeza: float | None = 8.0,
    direita: float | None = 0.0,
    esquerda: float | None = 0.0,
    acentos: int = 8,
    fortes: int | None = 8,
    fora: int | None = 0,
) -> TentativaResumo:
    """Uma tentativa no dia `dd/mm` de 2026, às `hora` em Brasília."""
    dd, mm = (int(x) for x in dia.split("/"))
    quando = datetime(2026, mm, dd, hora, 0, tzinfo=UTC) - BRASILIA
    return TentativaResumo(
        id=uuid.uuid4(),
        rudimento=n,
        bpm=bpm,
        entrada="midi",
        quando=quando,
        limpa=limpa,
        tocado_ms=tocado_ms,
        pct_no_tempo=95.0 if limpa else 70.0,
        firmeza_ms=firmeza,
        direita_ms=direita,
        esquerda_ms=esquerda,
        acentos=acentos,
        acentos_fortes=fortes,
        fortes_fora=fora,
    )


# ---------------------------------------------------------------------------- BPM limpo


def test_degraus_do_bpm_limpo_e_marcas_de_bpm_limpo_novo() -> None:
    ts = [
        t("10/11", 62, True),
        t("14/11", 66, False),
        t("14/11", 64, True, hora=21),
        t("22/11", 70, False),
        t("26/11", 70, True),
        t("05/12", 72, True),
        t("09/12", 74, True),
        t("13/12", 76, True),
        t("15/12", 74, True),
    ]
    novas = marcas_de_limpo(ts)
    assert [x.bpm for x in ts if x.id in novas] == [62, 64, 70, 72, 74, 76]
    assert bpm_limpo(ts) == 76
    assert bpm_limpo([t("10/11", 62, False)]) is None


def test_marcas_contam_por_rudimento() -> None:
    a = t("10/11", 80, True, n=1)
    b = t("11/11", 60, True, n=16)
    c = t("12/11", 70, True, n=1)
    assert marcas_de_limpo([a, b, c]) == {a.id, b.id}


def test_dia_local_usa_o_fuso_do_aparelho() -> None:
    # 01h de 18/12 em UTC ainda é dia 17 em Brasília.
    assert dia_local(datetime(2026, 12, 18, 1, 0, tzinfo=UTC), BRASILIA) == date(2026, 12, 17)


# ---------------------------------------------------------------------------- ganho no mês


def test_ganho_com_limpa_antiga() -> None:
    desde = date(2026, 11, 17)
    ts = [t("10/11", 62, True), t("14/11", 64, True), t("26/11", 70, True), t("15/12", 78, True)]
    # Hoje 78, o maior antes de 17/11 foi 64: +14.
    assert ganho_no_mes(ts, desde, BRASILIA) == (14, 1)


def test_ganho_sem_limpa_antiga_conta_da_primeira_limpa_do_mes() -> None:
    desde = date(2026, 11, 17)
    ts = [t("10/11", 60, False), t("26/11", 76, True), t("09/12", 84, True)]
    assert ganho_no_mes(ts, desde, BRASILIA) == (8, 1)


def test_ganho_soma_rudimentos_e_ignora_quem_nao_subiu() -> None:
    desde = date(2026, 11, 17)
    ts = [
        t("10/11", 80, True, n=1),
        t("05/12", 92, True, n=1),
        t("10/11", 64, True, n=16),
        t("05/12", 60, True, n=16),  # mais devagar: não subiu
        t("05/12", 70, False, n=7),  # sem limpa: fora
    ]
    assert ganho_no_mes(ts, desde, BRASILIA) == (12, 1)


def test_ganho_so_com_uma_limpa_no_mes_e_zero() -> None:
    assert ganho_no_mes([t("05/12", 70, True)], date(2026, 11, 17), BRASILIA) == (0, 0)


# ---------------------------------------------------------------------------- Seu treino


def test_resumo_mapa_por_dia_semana_e_mes() -> None:
    ts = [
        t("01/10", 60, True, n=1),  # antes do mapa e do mês
        t("10/11", 62, True),  # no mapa (começa em 02/11), antes do mês
        t("14/12", 70, False, tocado_ms=30000),  # segunda desta semana
        t("16/12", 72, True, n=7, tocado_ms=30000),
        t("16/12", 74, True, n=7, hora=21, tocado_ms=30000),
        t("17/12", 76, True, hora=23, tocado_ms=30000),  # 02h de 18/12 em UTC: dia 17
    ]
    r = resumo(ts, AGORA, BRASILIA)

    assert r.hoje == date(2026, 12, 17)
    assert r.inicio_mapa == date(2026, 11, 2)
    assert [(d.dia, d.tentativas) for d in r.dias] == [
        (date(2026, 11, 10), 1),
        (date(2026, 12, 14), 1),
        (date(2026, 12, 16), 2),
        (date(2026, 12, 17), 1),
    ]
    assert r.dias_nesta_semana == 3
    assert r.tocado_ms_semana == 120000
    assert r.tocado_ms_mapa == 132000
    assert r.ganho.desde == date(2026, 11, 17)
    assert r.tentativas_no_mes == 4 and r.limpas_no_mes == 3
    assert r.rudimentos_tocados == 3
    assert r.rudimentos_recentes == [16, 7, 1]
    # Paradiddle: 76 hoje contra 62 antes de 17/11 (+14); nº 7: 74 contra a primeira limpa do
    # mês, 72 (+2); nº 1: nenhuma limpa nova.
    assert (r.ganho.bpm, r.ganho.rudimentos) == (16, 2)


def test_resumo_sem_tentativas() -> None:
    r = resumo([], AGORA, BRASILIA)
    assert r.dias == [] and r.dias_nesta_semana == 0 and r.rudimentos_tocados == 0
    assert (r.ganho.bpm, r.ganho.rudimentos) == (0, 0)
    assert r.tocado_ms_mapa == 0


# ---------------------------------------------------------------------------- tendências


def test_tempo_compara_3_primeiras_com_3_ultimas() -> None:
    sd = [14, 12, 13, 11, 9, 8, 7]
    tt = tendencias(PARADIDDLE, [t("10/11", 60, False, firmeza=x) for x in sd], [])
    assert tt.tempo is not None
    # (14 + 12 + 13) / 3 = 13 contra (9 + 8 + 7) / 3 = 8: mais firme, 5 ms.
    assert (tt.tempo.codigo, tt.tempo.ms) == ("firmer", 5.0)

    pior = tendencias(PARADIDDLE, [t("10/11", 60, False, firmeza=x) for x in sd[::-1]], [])
    assert pior.tempo is not None and pior.tempo.codigo == "looser"

    igual = [10, 10, 10, 10.5, 10, 9.5]
    same = tendencias(PARADIDDLE, [t("10/11", 60, False, firmeza=x) for x in igual], [])
    assert same.tempo is not None and same.tempo.codigo == "same"


def test_tempo_com_poucas_tentativas_diz_so_se_esta_firme() -> None:
    firme = tendencias(PARADIDDLE, [t("10/11", 60, True, firmeza=9), t("11/11", 62, True)], [])
    assert firme.tempo is not None and firme.tempo.codigo == "firm"
    solto = tendencias(PARADIDDLE, [t("10/11", 60, False, firmeza=14)], [])
    assert solto.tempo is not None and (solto.tempo.codigo, solto.tempo.ms) == ("loose", 14.0)


def test_maos_se_igualando_iguais_e_fora() -> None:
    def h(gaps: list[float]) -> list[TentativaResumo]:
        return [t("10/11", 60, True, direita=0.0, esquerda=-g) for g in gaps]

    conv = tendencias(PARADIDDLE, h([12, 11, 10, 9, 8, 7]), []).maos
    assert conv is not None and (conv.codigo, conv.ms) == ("converging", 8.0)
    same = tendencias(PARADIDDLE, h([12, 11, 10, 5, 4, 3]), []).maos
    assert same is not None and same.codigo == "same"
    apart = tendencias(PARADIDDLE, h([7, 7, 7, 8, 8, 8]), []).maos
    assert apart is not None and (apart.codigo, apart.ms) == ("apart", 8.0)


def test_dinamica_nas_ultimas_3() -> None:
    ts = [
        t("10/11", 60, False, fortes=5),
        t("11/11", 60, True),
        t("12/11", 60, True, fora=2),
        t("13/11", 60, True),
    ]
    d = tendencias(PARADIDDLE, ts, []).dinamica
    assert (d.codigo, d.faltou, d.de) == ("missing", 1, 3)
    ok = tendencias(PARADIDDLE, ts[1:2] + ts[3:], []).dinamica
    assert ok.codigo == "ok"
    sem_forca = tendencias(PARADIDDLE, [t("10/11", 60, True, fortes=None, fora=None)], [])
    assert sem_forca.dinamica.codigo == "not_measured"
    # O Single Stroke Roll não tem acento.
    roll = tendencias(SINGLE_STROKE_ROLL, [t("10/11", 60, True, n=1, acentos=0)], [])
    assert roll.dinamica.codigo == "no_accents"


def test_notas_a_que_escapa_nas_ultimas_5() -> None:
    # Paradiddle: R L R R L R L L. A 4ª (o segundo R) chega atrasada em quase todas.
    base: list[float | None] = [0, -2, 1, 0, 0, 1, -1, 2]
    desvios: list[list[float | None]] = []
    for extra in [3, 12, 14, 11, 16, 13]:
        d = list(base)
        d[3] = float(extra)
        desvios.append(d)
    tn = tendencias(PARADIDDLE, [t("10/11", 60, True)], desvios).notas
    assert tn is not None
    # Só as 5 últimas: 12, 14, 11, 16, 13 → 13,2 ms; todas passaram de 9 ms.
    assert tn.tentativas == 5 and tn.escapa == 3
    quarta = tn.posicoes[3]
    assert (quarta.mao, quarta.desvio_medio_ms, quarta.fora, quarta.nivel) == (
        "R",
        13.2,
        5,
        "loose",
    )
    assert tn.posicoes[0].nivel == "ok" and tn.posicoes[0].fora == 0


def test_notas_sem_nota_que_escapa() -> None:
    tn = tendencias(PARADIDDLE, [t("10/11", 60, True)], [[1, 2, -3, 4, 0, 1, 7, -2]]).notas
    assert tn is not None and tn.escapa is None
    assert tendencias(PARADIDDLE, [t("10/11", 60, True)], []).notas is None
