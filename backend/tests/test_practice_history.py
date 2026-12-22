"""Agregados do histórico e do Seu treino (#297): funções puras, com tentativas montadas à mão."""

import uuid
from datetime import UTC, date, datetime, timedelta

from app.domain.practice.history import (
    AttemptSummary,
    clean_bpm,
    clean_bpm_marks,
    history_trends,
    local_day,
    month_gain,
    summarize,
)
from app.domain.rudiments import RUDIMENTS

PARADIDDLE = RUDIMENTS[15]
SINGLE_STROKE_ROLL = RUDIMENTS[0]
BRASILIA = timedelta(hours=-3)
# Quinta, 17/12/2026, 21h em Brasília (meia-noite do dia 18 em UTC).
NOW = datetime(2026, 12, 18, 0, 0, tzinfo=UTC)


def t(
    day: str,
    bpm: int,
    clean: bool,
    n: int = 16,
    hour: int = 20,
    played_ms: float = 12000.0,
    firmness: float | None = 8.0,
    right: float | None = 0.0,
    left: float | None = 0.0,
    accents: int = 8,
    strong: int | None = 8,
    misplaced: int | None = 0,
) -> AttemptSummary:
    """Uma tentativa no dia `dd/mm` de 2026, às `hour` em Brasília."""
    dd, mm = (int(x) for x in day.split("/"))
    at = datetime(2026, mm, dd, hour, 0, tzinfo=UTC) - BRASILIA
    return AttemptSummary(
        id=uuid.uuid4(),
        rudiment=n,
        bpm=bpm,
        input="midi",
        at=at,
        clean=clean,
        played_ms=played_ms,
        pct_in_time=95.0 if clean else 70.0,
        firmness_ms=firmness,
        right_ms=right,
        left_ms=left,
        accents=accents,
        accents_strong=strong,
        strong_misplaced=misplaced,
    )


# ---------------------------------------------------------------------------- BPM limpo


def test_degraus_do_bpm_limpo_e_marcas_de_bpm_limpo_novo() -> None:
    ts = [
        t("10/11", 62, True),
        t("14/11", 66, False),
        t("14/11", 64, True, hour=21),
        t("22/11", 70, False),
        t("26/11", 70, True),
        t("05/12", 72, True),
        t("09/12", 74, True),
        t("13/12", 76, True),
        t("15/12", 74, True),
    ]
    new_marks = clean_bpm_marks(ts)
    assert [x.bpm for x in ts if x.id in new_marks] == [62, 64, 70, 72, 74, 76]
    assert clean_bpm(ts) == 76
    assert clean_bpm([t("10/11", 62, False)]) is None


def test_marcas_contam_por_rudimento() -> None:
    a = t("10/11", 80, True, n=1)
    b = t("11/11", 60, True, n=16)
    c = t("12/11", 70, True, n=1)
    assert clean_bpm_marks([a, b, c]) == {a.id, b.id}


def test_dia_local_usa_o_fuso_do_aparelho() -> None:
    # 01h de 18/12 em UTC ainda é dia 17 em Brasília.
    assert local_day(datetime(2026, 12, 18, 1, 0, tzinfo=UTC), BRASILIA) == date(2026, 12, 17)


# ---------------------------------------------------------------------------- ganho no mês


def test_ganho_com_limpa_antiga() -> None:
    since = date(2026, 11, 17)
    ts = [t("10/11", 62, True), t("14/11", 64, True), t("26/11", 70, True), t("15/12", 78, True)]
    # Hoje 78, o maior antes de 17/11 foi 64: +14.
    assert month_gain(ts, since, BRASILIA) == (14, 1)


def test_ganho_sem_limpa_antiga_conta_da_primeira_limpa_do_mes() -> None:
    since = date(2026, 11, 17)
    ts = [t("10/11", 60, False), t("26/11", 76, True), t("09/12", 84, True)]
    assert month_gain(ts, since, BRASILIA) == (8, 1)


def test_ganho_soma_rudimentos_e_ignora_quem_nao_subiu() -> None:
    since = date(2026, 11, 17)
    ts = [
        t("10/11", 80, True, n=1),
        t("05/12", 92, True, n=1),
        t("10/11", 64, True, n=16),
        t("05/12", 60, True, n=16),  # mais devagar: não subiu
        t("05/12", 70, False, n=7),  # sem limpa: fora
    ]
    assert month_gain(ts, since, BRASILIA) == (12, 1)


def test_ganho_so_com_uma_limpa_no_mes_e_zero() -> None:
    assert month_gain([t("05/12", 70, True)], date(2026, 11, 17), BRASILIA) == (0, 0)


# ---------------------------------------------------------------------------- Seu treino


def test_resumo_mapa_por_dia_semana_e_mes() -> None:
    ts = [
        t("01/10", 60, True, n=1),  # antes do mapa e do mês
        t("10/11", 62, True),  # no mapa (começa em 02/11), antes do mês
        t("14/12", 70, False, played_ms=30000),  # segunda desta semana
        t("16/12", 72, True, n=7, played_ms=30000),
        t("16/12", 74, True, n=7, hour=21, played_ms=30000),
        t("17/12", 76, True, hour=23, played_ms=30000),  # 02h de 18/12 em UTC: dia 17
    ]
    r = summarize(ts, NOW, BRASILIA)

    assert r.today == date(2026, 12, 17)
    assert r.map_start == date(2026, 11, 2)
    assert [(d.day, d.attempts) for d in r.days] == [
        (date(2026, 11, 10), 1),
        (date(2026, 12, 14), 1),
        (date(2026, 12, 16), 2),
        (date(2026, 12, 17), 1),
    ]
    assert r.days_this_week == 3
    assert r.played_ms_week == 120000
    assert r.played_ms_map == 132000
    assert r.gain.since == date(2026, 11, 17)
    assert r.attempts_in_month == 4 and r.clean_in_month == 3
    assert r.rudiments_played == 3
    assert r.recent_rudiments == [16, 7, 1]
    # Paradiddle: 76 hoje contra 62 antes de 17/11 (+14); nº 7: 74 contra a primeira limpa do
    # mês, 72 (+2); nº 1: nenhuma limpa nova.
    assert (r.gain.bpm, r.gain.rudiments) == (16, 2)


def test_resumo_sem_tentativas() -> None:
    r = summarize([], NOW, BRASILIA)
    assert r.days == [] and r.days_this_week == 0 and r.rudiments_played == 0
    assert (r.gain.bpm, r.gain.rudiments) == (0, 0)
    assert r.played_ms_map == 0


# ---------------------------------------------------------------------------- tendências


def test_tempo_compara_3_primeiras_com_3_ultimas() -> None:
    sd = [14, 12, 13, 11, 9, 8, 7]
    tt = history_trends(PARADIDDLE, [t("10/11", 60, False, firmness=x) for x in sd], [])
    assert tt.timing is not None
    # (14 + 12 + 13) / 3 = 13 contra (9 + 8 + 7) / 3 = 8: mais firme, 5 ms.
    assert (tt.timing.code, tt.timing.ms) == ("firmer", 5.0)

    worst = history_trends(PARADIDDLE, [t("10/11", 60, False, firmness=x) for x in sd[::-1]], [])
    assert worst.timing is not None and worst.timing.code == "looser"

    steady = [10, 10, 10, 10.5, 10, 9.5]
    same = history_trends(PARADIDDLE, [t("10/11", 60, False, firmness=x) for x in steady], [])
    assert same.timing is not None and same.timing.code == "same"


def test_tempo_com_poucas_tentativas_diz_so_se_esta_firme() -> None:
    firm = history_trends(PARADIDDLE, [t("10/11", 60, True, firmness=9), t("11/11", 62, True)], [])
    assert firm.timing is not None and firm.timing.code == "firm"
    loose = history_trends(PARADIDDLE, [t("10/11", 60, False, firmness=14)], [])
    assert loose.timing is not None and (loose.timing.code, loose.timing.ms) == ("loose", 14.0)


def test_maos_se_igualando_iguais_e_fora() -> None:
    def h(gaps: list[float]) -> list[AttemptSummary]:
        return [t("10/11", 60, True, right=0.0, left=-g) for g in gaps]

    conv = history_trends(PARADIDDLE, h([12, 11, 10, 9, 8, 7]), []).hands
    assert conv is not None and (conv.code, conv.ms) == ("converging", 8.0)
    same = history_trends(PARADIDDLE, h([12, 11, 10, 5, 4, 3]), []).hands
    assert same is not None and same.code == "same"
    apart = history_trends(PARADIDDLE, h([7, 7, 7, 8, 8, 8]), []).hands
    assert apart is not None and (apart.code, apart.ms) == ("apart", 8.0)


def test_dinamica_nas_ultimas_3() -> None:
    ts = [
        t("10/11", 60, False, strong=5),
        t("11/11", 60, True),
        t("12/11", 60, True, misplaced=2),
        t("13/11", 60, True),
    ]
    d = history_trends(PARADIDDLE, ts, []).dynamics
    assert (d.code, d.missing, d.total) == ("missing", 1, 3)
    ok = history_trends(PARADIDDLE, ts[1:2] + ts[3:], []).dynamics
    assert ok.code == "ok"
    no_force = history_trends(PARADIDDLE, [t("10/11", 60, True, strong=None, misplaced=None)], [])
    assert no_force.dynamics.code == "not_measured"
    # O Single Stroke Roll não tem acento.
    roll = history_trends(SINGLE_STROKE_ROLL, [t("10/11", 60, True, n=1, accents=0)], [])
    assert roll.dynamics.code == "no_accents"


def test_notas_a_que_escapa_nas_ultimas_5() -> None:
    # Paradiddle: R L R R L R L L. A 4ª (o segundo R) chega atrasada em quase todas.
    base: list[float | None] = [0, -2, 1, 0, 0, 1, -1, 2]
    deviations: list[list[float | None]] = []
    for extra in [3, 12, 14, 11, 16, 13]:
        d = list(base)
        d[3] = float(extra)
        deviations.append(d)
    tn = history_trends(PARADIDDLE, [t("10/11", 60, True)], deviations).notes
    assert tn is not None
    # Só as 5 últimas: 12, 14, 11, 16, 13 → 13,2 ms; todas passaram de 9 ms.
    assert tn.attempts == 5 and tn.escaping == 3
    fourth = tn.positions[3]
    assert (fourth.hand, fourth.mean_deviation_ms, fourth.out, fourth.level) == (
        "R",
        13.2,
        5,
        "loose",
    )
    assert tn.positions[0].level == "ok" and tn.positions[0].out == 0


def test_notas_sem_nota_que_escapa() -> None:
    tn = history_trends(PARADIDDLE, [t("10/11", 60, True)], [[1, 2, -3, 4, 0, 1, 7, -2]]).notes
    assert tn is not None and tn.escaping is None
    assert history_trends(PARADIDDLE, [t("10/11", 60, True)], []).notes is None
