"""Avaliação da tentativa com batidas sintéticas, já com o horário corrigido (issues #295 e #329,
ADRs 0039 e 0040)."""

from collections.abc import Callable

import pytest

from app.domain.practice.align import Hit
from app.domain.practice.analysis import AttemptResult, ForceMeasurement, PerformanceEvaluator
from app.domain.practice.constants import MIN_NOTES, MIN_PLAIN_HITS
from app.domain.practice.grid import ExpectedNote, expected_notes
from app.domain.rudiments import RUDIMENTS, Rudiment

PARADIDDLE = RUDIMENTS[15]
FLAM = RUDIMENTS[19]
SINGLE = RUDIMENTS[0]
BOUNCE = RUDIMENTS[3]
BPM = 80
BARS = 4
FULL = 1e9


def _right_force(e: ExpectedNote) -> float:
    return 0.9 if e.accent else 0.4


def play(
    rud: Rudiment = PARADIDDLE,
    *,
    bpm: int = BPM,
    bars: int = BARS,
    deviation: Callable[[ExpectedNote], float] = lambda e: 0.0,
    force: Callable[[ExpectedNote], float | None] = _right_force,
    skip: Callable[[ExpectedNote], bool] = lambda e: False,
    grace_ms: float | None = 25.0,
    extras: list[Hit] | None = None,
    force_is: ForceMeasurement = "measured",
    played_ms: float = FULL,
) -> AttemptResult:
    hits: list[Hit] = []
    for e in expected_notes(rud, bpm, bars, played_ms):
        if skip(e):
            continue
        t = e.t + deviation(e)
        f = force(e)
        hits.append(Hit(t=t, force=f, piece="snare" if f is not None else None))
        if e.grace and grace_ms is not None:
            for g in range(e.grace):
                hits.append(Hit(t=t - grace_ms - 8 * g, force=None if f is None else 0.2))
    hits.extend(extras or [])
    return PerformanceEvaluator(rud, bpm, bars, played_ms).evaluate(hits, force_is)


def test_grade_esperada_do_paradiddle() -> None:
    expected = expected_notes(PARADIDDLE, BPM, BARS, FULL)

    assert len(expected) == 64  # 4 compassos de 4 tempos, 4 semicolcheias cada
    assert [e.t for e in expected[:3]] == [0.0, 187.5, 375.0]
    assert expected[16].bar == 2 and expected[16].beat == 1
    assert expected[-1].bar == 4 and expected[-1].beat == 4
    assert expected[3].index == 3 and expected[3].hand == "R"


def test_ciclo_que_nao_fecha_no_compasso_para_no_fim_do_ultimo() -> None:
    # Seventeen Stroke Roll: ciclo de 6 tempos; em 1 compasso (4 tempos) o ciclo fica pela metade.
    seventeen = next(r for r in RUDIMENTS if r.name == "Seventeen Stroke Roll")
    expected = expected_notes(seventeen, BPM, 1, FULL)

    assert expected and all(e.t < 4 * 750 for e in expected)
    assert len(expected) == sum(1 for n in seventeen.notes if n.pos < 4 * seventeen.grid)
    assert len(expected) < len(seventeen.notes)


def test_tentativa_perfeita_fica_limpa() -> None:
    r = play()
    t = r.totals

    assert (t.notes, t.hits, t.missed, t.extras) == (64, 64, 0, 0)
    assert t.pct_in_time == 100.0
    assert t.accents == 16 and t.accents_strong == 16 and t.strong_misplaced == 0
    assert t.clean
    assert r.facts.timing.code == "on_click"
    assert r.facts.dynamics.code == "all"
    assert r.facts.hands.escaping is None
    assert r.facts.notes.bars_with_errors == []
    assert r.facts.reason == []
    assert r.measured.force == "measured" and r.measured.where_hit
    assert [c.time_ok and c.force_ok for c in r.bars] == [True] * 4


def test_adiantada_sai_do_clique_e_o_motivo_diz_quanto() -> None:
    r = play(deviation=lambda e: -30.0)
    t = r.totals

    assert t.pct_in_time == 0.0
    assert t.mean_ms == -30.0 and t.median_ms == -30.0
    assert not t.clean
    assert r.facts.timing.code == "ahead"
    [reason] = r.facts.reason
    assert (reason.code, reason.missing_pct, reason.cause, reason.ms) == (
        "time",
        90,
        "ahead",
        30.0,
    )


def test_pouco_adiantada_continua_limpa() -> None:
    r = play(deviation=lambda e: -20.0)

    assert r.totals.clean
    assert r.facts.timing.code == "ahead"  # o selo aponta, mas o critério passa


def test_atraso_que_sobrou_conta_como_atraso() -> None:
    """O horário das batidas é tomado como certo: nada é centrado."""
    r = play(deviation=lambda e: 40.0)

    assert r.totals.mean_ms == 40.0 and r.totals.pct_in_time == 0.0
    assert (r.facts.timing.code, r.facts.timing.side) == ("behind", "behind")
    assert r.totals.accents_strong == r.totals.accents


def test_mais_de_meia_casa_fora_nao_se_encaixa_pelos_acentos() -> None:
    """A 60 BPM a casa tem 250 ms: 150 ms depois, cada batida cai mais perto da nota seguinte, e
    os acentos vão junto. Quem acerta isso é o ClockSync, antes."""
    r = play(bpm=60, deviation=lambda e: 150.0)
    t = r.totals

    assert t.mean_ms == -100.0 and t.missed == 1
    assert t.accents_strong == 0 and t.strong_misplaced == t.accents


def test_acelerando_mostra_a_aceleracao_em_quartos() -> None:
    # Começa 15 ms atrasado e termina 30 ms adiantado.
    r = play(deviation=lambda e: 15.0 - e.k * 45.0 / 63)
    t = r.totals

    q = t.quarters_ms
    assert q[0] is not None and q[3] is not None and q[0] > q[3]
    assert t.drift_ms is not None and t.drift_ms < -8
    assert r.facts.timing.code == "rushed_end"
    assert not t.clean
    assert r.facts.reason[0].cause == "rushed"


def _some_weak(*weak: int) -> Callable[[ExpectedNote], float]:
    """Os acentos dessas repetições do ciclo saem na força das outras notas."""
    return lambda e: 0.4 if e.accent and e.k // 4 in weak else _right_force(e)


def test_um_acento_fraco_em_16_continua_limpa() -> None:
    """90% dos acentos bastam (#359); a nota e o compasso continuam apontando o erro."""
    r = play(force=_some_weak(0))

    assert r.totals.accents_strong == 15
    assert r.totals.force_ok is True and r.totals.clean
    assert r.facts.reason == []
    assert r.facts.dynamics.code == "weak" and r.facts.dynamics.weak == 1
    assert r.bars[0].force_ok is False and r.bars[1].force_ok is True
    assert r.facts.notes.bars_with_errors == [1]
    assert r.notes[0].accent and r.notes[0].strong is False


def test_dois_acentos_fracos_em_16_derrubam_a_limpa() -> None:
    r = play(force=_some_weak(0, 9))

    assert r.totals.pct_in_time == 100.0
    assert r.totals.accents_strong == 14
    assert r.totals.force_ok is False and not r.totals.clean
    assert [(m.code, m.count, m.total) for m in r.facts.reason] == [("weak_accents", 2, 16)]
    assert r.facts.notes.bars_with_errors == [1, 3]


def test_acento_moderado_que_se_destaca_e_forte() -> None:
    """Como no teste da #346: normais em volta de 0,25 e acentos a partir de 0,54, abaixo do corte
    fixo de antes (0,66)."""
    r = play(force=lambda e: 0.54 + 0.02 * (e.k % 5) if e.accent else 0.2 + 0.02 * (e.k % 7))

    assert r.totals.strong_threshold == pytest.approx(1.7 * 0.26)
    assert r.totals.accents_strong == 16 and r.totals.strong_misplaced == 0
    assert r.facts.dynamics.code == "all"
    assert r.totals.clean


def test_forca_no_corte_da_tentativa_e_forte() -> None:
    r = play(force=lambda e: 0.68 if e.accent else 0.4)
    assert r.totals.strong_threshold == 0.68
    assert r.totals.accents_strong == 16 and r.totals.clean

    below = play(force=lambda e: 0.67 if e.accent else 0.4)
    assert below.totals.accents_strong == 0 and not below.totals.clean


@pytest.mark.parametrize("force", [0.25, 0.6, 1.0])
def test_tudo_na_mesma_forca_nao_tem_acento(force: float) -> None:
    """Fraco ou forte, sem contraste não há acento. Com tudo forte o corte passa de 1."""
    r = play(force=lambda e: force)

    assert r.totals.accents_strong == 0 and r.totals.strong_misplaced == 0
    assert not r.totals.clean
    assert [(m.code, m.count) for m in r.facts.reason] == [("weak_accents", 16)]


def test_ate_10_por_cento_das_normais_podem_sair_fortes() -> None:
    """São 48 notas sem acento: 4 cabem nos 10%, 5 não."""
    plain = [e.k for e in expected_notes(PARADIDDLE, BPM, BARS, FULL) if not e.accent]

    def played(n: int) -> AttemptResult:
        stray = set(plain[: n * 9 : 9])
        return play(force=lambda e: 0.9 if e.accent or e.k in stray else 0.4)

    four = played(4)
    assert four.totals.strong_misplaced == 4
    assert four.totals.force_ok is True and four.totals.clean and four.facts.reason == []
    assert four.facts.dynamics.code == "extra_strong"

    five = played(5)
    assert five.totals.strong_misplaced == 5
    assert five.totals.force_ok is False and not five.totals.clean
    assert [(m.code, m.count) for m in five.facts.reason] == [("strong_misplaced", 5)]


def test_com_poucas_notas_sem_acento_a_forca_nao_e_julgada() -> None:
    """Sem 4 notas para comparar não dá para dizer o que é forte."""

    def played(kept: int) -> AttemptResult:
        plain = [e.k for e in expected_notes(PARADIDDLE, BPM, BARS, FULL) if not e.accent]
        return play(skip=lambda e: e.k in plain[kept:])

    few = played(3)
    assert few.totals.strong_threshold is None and few.totals.force_ok is None
    assert few.totals.accents_strong is None and few.totals.strong_misplaced is None
    assert few.measured.force is None and few.facts.dynamics.code == "not_measured"
    assert not few.totals.clean  # com tantas faltas, o tempo já não passa

    enough = played(4)
    assert enough.totals.strong_threshold == 0.68 and enough.totals.accents_strong == 16


def test_a_menor_tentativa_de_todo_rudimento_tem_com_o_que_comparar() -> None:
    """`MIN_PLAIN_HITS` é o que as 8 notas da menor tentativa pedem, no rudimento que pede menos."""
    fewest = min(
        sum(not e.accent for e in expected_notes(rud, BPM, BARS, FULL)[:MIN_NOTES])
        for rud in RUDIMENTS
    )
    assert fewest == MIN_PLAIN_HITS


def test_falta_conta_como_fora_do_tempo() -> None:
    r = play(skip=lambda e: e.k in (5, 6, 7, 40, 41, 42, 43))
    t = r.totals

    assert t.missed == 7 and t.hits == 57
    assert t.pct_in_time == round(57 / 64 * 100, 1)
    assert not t.clean
    assert r.notes[5].deviation_ms is None and not r.notes[5].in_time
    assert r.facts.reason[0].cause == "missed" and r.facts.reason[0].count == 7
    assert r.facts.notes.bars_with_errors == [1, 3]
    pos = r.positions[5]
    assert pos.missed == 1 and pos.hits == 7


def test_uma_falta_so_ainda_fica_limpa() -> None:
    r = play(skip=lambda e: e.k == 10)

    assert r.totals.missed == 1
    assert r.totals.clean


def test_batida_a_mais_e_contada_sem_tomar_o_lugar_da_nota() -> None:
    # Uma batida extra entre duas semicolcheias, mais perto do meio do que de qualquer nota.
    r = play(extras=[Hit(t=187.5 * 10 + 90.0, force=0.3), Hit(t=187.5 * 30 + 5.0)])
    t = r.totals

    assert t.extras == 2 and t.hits == 64 and t.missed == 0
    assert t.pct_in_time == 100.0
    assert t.clean  # batida a mais não entra no critério
    assert [x.bar for x in r.extras] == [1, 2]


def test_contagem_e_depois_do_fim_ficam_de_fora() -> None:
    r = play(extras=[Hit(t=-750.0), Hit(t=-1500.0), Hit(t=4 * 3000 + 400.0)])

    assert r.totals.extras == 0


def test_flam_acha_o_enfeite_e_mede_a_distancia() -> None:
    r = play(FLAM)
    t = r.totals

    assert t.notes == 16 and t.missed == 0 and t.extras == 0
    assert t.graces_expected == 16 and t.graces_found == 16 and t.graces_flat == 0
    assert t.mean_grace_ms == 25.0
    assert t.pct_in_time == 100.0  # o tempo que conta é o da principal
    assert r.notes[0].grace is not None and r.notes[0].grace.distance_ms == 25.0
    assert t.clean  # o Flam não tem acento na folha da PAS


def test_flam_atrasado_nao_troca_a_principal_pelo_enfeite() -> None:
    # A principal 20 ms atrasada e o enfeite 4 ms adiantado: o enfeite está mais perto do clique,
    # mas a principal é a segunda batida.
    r = play(FLAM, deviation=lambda e: 20.0, grace_ms=24.0)

    assert r.notes[0].deviation_ms == 20.0
    assert r.totals.graces_found == 16 and r.totals.extras == 0


def test_flam_aberto_mede_a_distancia_e_passa_de_60_ms_vira_extra() -> None:
    open_flam = play(FLAM, grace_ms=55.0)
    assert open_flam.totals.graces_found == 16
    assert open_flam.totals.mean_grace_ms == 55.0

    wide = play(FLAM, grace_ms=80.0)
    assert wide.totals.graces_found == 0
    assert wide.totals.extras == 16
    assert wide.totals.pct_in_time == 100.0


def test_flam_chapado_e_sem_enfeite() -> None:
    flat = play(FLAM, grace_ms=2.0)
    assert flat.totals.graces_found == 16
    assert flat.totals.graces_flat == 16
    assert flat.notes[0].grace is not None and flat.notes[0].grace.flat
    assert flat.totals.extras == 0

    without = play(FLAM, grace_ms=None)
    assert without.totals.graces_found == 0
    assert without.totals.mean_grace_ms is None
    assert without.notes[0].grace is not None and without.notes[0].grace.found == 0
    assert without.totals.pct_in_time == 100.0


def test_drag_acha_as_duas_notas_do_enfeite() -> None:
    drag = next(r for r in RUDIMENTS if r.name == "Drag")
    r = play(drag, grace_ms=20.0)

    assert r.totals.graces_found == r.totals.graces_expected
    assert r.totals.extras == 0
    assert r.notes[0].grace is not None and r.notes[0].grace.distance_ms == 28.0


def test_entrada_sem_forca_so_o_tempo_decide() -> None:
    r = play(force=lambda e: None, force_is="estimated")
    t = r.totals

    assert r.measured.force is None and not r.measured.where_hit
    assert t.accents_strong is None and t.strong_misplaced is None and t.contrast is None
    assert r.notes[0].force is None and r.notes[0].strong is None
    assert all(c.force_ok is None for c in r.bars)
    assert r.facts.dynamics.code == "not_measured"
    assert t.clean


def test_forca_estimada_fica_dita_no_resultado() -> None:
    r = play(force_is="estimated", force=lambda e: 0.4)

    assert r.measured.force == "estimated"
    assert r.totals.accents_strong == 0
    assert not r.totals.clean


def test_no_microfone_o_corte_continua_fixo() -> None:
    """5 dB acima do toque é forte (0,67), seja qual for a força das outras notas."""
    r = play(force_is="estimated", force=lambda e: 0.67 if e.accent else 0.6)
    assert r.totals.strong_threshold == 0.66
    assert r.totals.accents_strong == 16 and r.totals.clean

    weak = play(force_is="estimated", force=lambda e: 0.6 if e.accent else 0.2)
    assert weak.totals.accents_strong == 0 and not weak.totals.clean


def test_nota_que_escapa_e_esquerda_contra_direita() -> None:
    # A 4ª nota do ciclo (o segundo R do RR) chega 15 ms atrasada em todas as repetições.
    r = play(deviation=lambda e: 15.0 if e.index == 3 else 0.0)

    assert r.facts.hands.escaping is not None
    assert (r.facts.hands.escaping.index, r.facts.hands.escaping.hand) == (3, "R")
    assert r.facts.hands.escaping.mean_deviation_ms == 15.0
    assert r.totals.right.mean_ms is not None and r.totals.right.mean_ms > 0
    assert r.totals.left.mean_ms == 0.0
    assert r.positions[3].escaped == 0  # 15 ms ainda está no tempo


def test_motivo_pela_nota_que_escapa() -> None:
    # Metade das notas da posição 6 (L) escapam 30 ms adiantadas: 7 de 64 fora, 89% no tempo.
    def deviation(e: ExpectedNote) -> float:
        if e.index == 6 and e.cycle < 7:
            return -30.0
        return 0.0

    r = play(deviation=deviation)

    assert r.totals.in_time == 57
    [reason] = r.facts.reason
    assert reason.cause == "note"
    assert (reason.index, reason.hand) == (6, "L")
    assert reason.ms is not None and reason.ms < -9
    assert reason.missing_pct == 1


def test_porcentagem_arredonda_como_o_prototipo() -> None:
    # 179 de 200 no tempo é 89,5%, que arredonda para 90%.
    single = SINGLE
    expected = expected_notes(single, BPM, 1, FULL)
    assert len(expected) == 16
    r = play(single, bars=12, deviation=lambda e: 30.0 if e.k % 10 == 0 and e.k < 192 else 0.0)
    assert r.totals.notes == 192
    assert r.totals.pct_in_time == pytest.approx(89.6)
    assert r.totals.clean


def test_rudimento_sem_acento_tocado_forte_por_igual_fica_limpo() -> None:
    """O que conta é uma nota se destacar das outras, não a força de todas."""
    r = play(SINGLE, force=lambda e: 0.9)

    assert r.totals.accents == 0 and r.totals.strong_misplaced == 0
    assert r.facts.dynamics.code == "no_accents"
    assert r.totals.clean


def test_rudimento_sem_acento_com_notas_que_se_destacam_tem_fortes_fora() -> None:
    r = play(SINGLE, force=lambda e: 0.9 if e.index % 8 == 0 else 0.4)

    assert r.totals.strong_misplaced == 8
    assert r.facts.dynamics.code == "extra_strong"
    assert not r.totals.clean

    # A nota comum mais forte do teste da #346 chegou a 1,64 vez a mediana: não é acento.
    natural = play(SINGLE, force=lambda e: 0.4 * 1.64 if e.k == 21 else 0.4)
    assert natural.totals.strong_misplaced == 0


def test_rudimento_sem_acento_fica_sem_acentos() -> None:
    r = play(SINGLE)

    assert r.facts.dynamics.code == "no_accents"
    assert r.totals.clean


def test_rebotes_do_rufo_nao_sao_batidas_a_mais() -> None:
    rebounds = [
        Hit(t=e.t + d, force=0.3)
        for e in expected_notes(BOUNCE, BPM, BARS, FULL)
        for d in (40.0, 70.0)
    ]
    r = play(BOUNCE, extras=rebounds)

    assert r.totals.extras == 0
    assert r.totals.pct_in_time == 100.0


def test_parar_no_meio_mede_so_o_que_passou() -> None:
    # Parou no meio do 2º compasso: 24 semicolcheias (0 a 23) passaram.
    r = play(played_ms=187.5 * 23)

    assert r.totals.notes == 24
    assert [c.bar for c in r.bars] == [1, 2]
    assert r.totals.clean


def test_rotulos_das_abas_do_resultado() -> None:
    # #296: a tela recebe o código do rótulo, sem repetir os limiares.
    clean = play()
    assert (clean.facts.timing.side, clean.facts.timing.firmness, clean.facts.timing.ending) == (
        "on_click",
        "firm",
        "same",
    )
    assert clean.facts.hands.sides == "same"
    assert clean.facts.hands.levels == ["ok"] * len(PARADIDDLE.notes)
    assert clean.facts.dynamics.soft == "even"
    assert clean.positions[0].strong == 8 and clean.positions[1].strong == 0
    assert clean.positions[0].force_sd == 0.0

    early = play(deviation=lambda e: -12.0 if e.hand == "L" else 0.0)
    assert early.facts.timing.side == "ahead"
    assert early.facts.hands.sides == "left_early"
    assert early.facts.hands.levels[1] == "loose"

    escaping = play(deviation=lambda e: 20.0 if e.index == 3 else 0.0)
    assert escaping.facts.hands.levels[3] == "escapes"

    sped_up = play(deviation=lambda e: 15.0 - e.k * 45.0 / 63)
    assert sped_up.facts.timing.ending == "rushed"


def test_firmeza_e_notas_fracas_que_variam() -> None:
    # Desvios alternando ±12 ms: firmeza de 12 ms, "ainda solto".
    loose = play(deviation=lambda e: 12.0 if e.k % 2 else -12.0)
    assert loose.facts.timing.firmness == "loose"
    spread = play(deviation=lambda e: 20.0 if e.k % 2 else -20.0)
    assert spread.facts.timing.firmness == "spread"

    varying = play(force=lambda e: 0.9 if e.accent else (0.25 if e.k % 2 else 0.55))
    assert varying.facts.dynamics.soft == "uneven"


def test_sem_forca_os_rotulos_de_forca_ficam_vazios() -> None:
    r = play(force=lambda e: None)

    assert r.facts.dynamics.soft is None
    assert all(p.strong is None and p.force_sd is None for p in r.positions)
