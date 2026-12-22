"""Som por Bluetooth: o atraso calculado pelas batidas (adendo de 19/12 da ADR 0039).

As sequências sintéticas reproduzem o que foi medido no celular do Arthur com o som indo por
Bluetooth para a TD-07: o atraso anda dentro da tentativa (de ~70 a ~200 ms e volta a ~110) e
muda de uma tentativa para outra, enquanto a calibração descontou um número só.
"""

import random

from app.domain.practice.align import Hit
from app.domain.practice.analysis import AttemptResult, analyze
from app.domain.practice.constants import AudioOutput
from app.domain.practice.grid import expected_notes
from app.domain.rudiments import RUDIMENTS, Rudiment

PARADIDDLE = RUDIMENTS[15]
FLAM = RUDIMENTS[19]
BPM = 80
BARS = 8
FULL = 1e9
# O que a calibração descontou (ms).
LATENCY = 140.0


def drift(t: float, total: float, a: float = 70.0, b: float = 200.0, c: float = 110.0) -> float:
    """O atraso do som em `t` (ms): de `a` a `b` na primeira metade, de `b` a `c` na segunda."""
    half = total / 2
    if t <= half:
        return a + (b - a) * t / half
    return b + (c - b) * (t - half) / half


def play(
    rud: Rudiment = PARADIDDLE,
    *,
    output: AudioOutput,
    delay: float | None = None,
    offset: float = 0.0,
    human_ms: float = 10.0,
    seed: int = 1,
) -> AttemptResult:
    """Uma tentativa com a mão variando `human_ms` e o som atrasando pela deriva (+ `offset`),
    menos a latência da calibração. `delay` fixo troca a deriva por um número só."""
    rng = random.Random(seed)
    expected = expected_notes(rud, BPM, BARS, FULL)
    total = expected[-1].t
    hits: list[Hit] = []
    for e in expected:
        sound = delay if delay is not None else drift(e.t, total) + offset
        t = e.t + sound - LATENCY + rng.gauss(0, human_ms)
        hits.append(Hit(t=t, force=0.9 if e.accent else 0.4, piece="snare"))
        for g in range(e.grace):
            hits.append(Hit(t=t - 25 - 8 * g, force=0.2))
    return analyze(rud, BPM, BARS, FULL, hits, "midi", output=output, latency_ms=LATENCY)


def test_deriva_dentro_da_tentativa_volta_a_medir_a_mao() -> None:
    before = play(output="speaker")
    after = play(output="bluetooth")

    # Pela calibração só, a deriva joga a maior parte das notas para fora de ±25 ms.
    assert before.totals.pct_in_time < 50
    # Em volta do atraso calculado, sobra a mão (±10 ms): quase tudo dentro.
    assert after.totals.pct_in_time >= 90
    assert after.totals.firmness_ms is not None and after.totals.firmness_ms < 13
    assert after.sound.output == "bluetooth"
    assert after.sound.delay_min_ms is not None and after.sound.delay_max_ms is not None
    # O atraso mostrado acompanha a deriva (70 → 200 ms), com a borda da janela de 2 compassos.
    assert 60 <= after.sound.delay_min_ms <= 110
    assert 170 <= after.sound.delay_max_ms <= 210


def test_deslocamento_entre_tentativas_nao_pesa() -> None:
    for offset in (-27.0, 27.0):
        before = play(output="speaker", delay=LATENCY + offset, seed=3)
        after = play(output="bluetooth", delay=LATENCY + offset, seed=3)

        assert before.totals.pct_in_time < 75
        assert after.totals.pct_in_time >= 90
        assert after.sound.delay_ms is not None
        assert abs(after.sound.delay_ms - (LATENCY + offset)) < 5


def test_com_bluetooth_nao_diz_adiantado_nem_atrasado() -> None:
    before = play(output="speaker", delay=LATENCY + 40, human_ms=4)
    after = play(output="bluetooth", delay=LATENCY + 40, human_ms=4)

    assert before.facts.timing.side == "behind"
    assert before.facts.timing.code == "behind"
    assert after.facts.timing.side == "on_click"
    assert after.facts.timing.code in ("on_click", "loose")
    assert all(m.cause not in ("ahead", "behind") for m in after.facts.reason)


def test_alto_falante_continua_igual() -> None:
    default = play(output="speaker", seed=7)
    assert default.sound.output == "speaker"
    assert default.sound.delay_ms is None


def test_flam_com_deriva_ainda_acha_os_enfeites() -> None:
    after = play(FLAM, output="bluetooth")

    assert after.totals.pct_in_time >= 90
    assert after.totals.graces_found == after.totals.graces_expected


def test_numeros_antes_e_depois_nas_sementes() -> None:
    """Média de 20 tentativas com a deriva e o deslocamento entre elas (±27 ms)."""
    before: list[float] = []
    after: list[float] = []
    rng = random.Random(42)
    for s in range(20):
        offset = rng.uniform(-27, 27)
        before.append(play(output="speaker", offset=offset, seed=s).totals.pct_in_time)
        after.append(play(output="bluetooth", offset=offset, seed=s).totals.pct_in_time)
    assert sum(before) / 20 < 50
    assert sum(after) / 20 >= 90


def _one_slot_late(
    output: AudioOutput, *, delay: float, count_in: bool, right_accents: bool = True
) -> AttemptResult:
    """Single Paradiddle a 60 BPM (semicolcheias a 250 ms), com as batidas chegando `delay` ms
    depois do que a calibração previa: mais de meia casa, cada uma cairia na nota seguinte."""
    rng = random.Random(5)
    bpm, bars = 60, 4
    expected = expected_notes(PARADIDDLE, bpm, bars, FULL)
    total = expected[-1].t
    bar_ms = 4 * 60000.0 / bpm
    sequence = [(e.t, e) for e in expected]
    if count_in:
        # Tocando junto com o rudimento do compasso de contagem (#310).
        sequence = [(e.t - bar_ms, e) for e in expected_notes(PARADIDDLE, bpm, 1, FULL)] + (
            sequence
        )
    hits: list[Hit] = []
    for t, e in sequence:
        strong = e.accent if right_accents else not e.accent
        sound = delay + 40 * (t / total)
        hits.append(Hit(t=t + sound + rng.gauss(0, 10), force=0.9 if strong else 0.4))
    return analyze(PARADIDDLE, bpm, bars, FULL, hits, "midi", output=output, latency_ms=100)


def test_atraso_de_mais_de_meia_casa_nao_joga_os_acentos_na_nota_seguinte() -> None:
    for delay in (140.0, 200.0, 250.0):
        for count_in in (True, False):
            r = _one_slot_late("bluetooth", delay=delay, count_in=count_in)

            assert r.sound.slots == 1
            assert r.totals.accents_strong == r.totals.accents == 16
            assert r.totals.pct_in_time >= 90
            # O atraso mostrado é o de verdade: a calibração (100 ms), mais o que chegou depois
            # (com a casa puxada incluída), mais a metade da deriva de 40 ms.
            assert r.sound.delay_ms is not None
            assert abs(r.sound.delay_ms - (100 + delay + 20)) < 30
            assert all(m.code != "weak_accents" for m in r.facts.reason)


def test_acento_certo_nao_mexe_no_encaixe() -> None:
    r = _one_slot_late("bluetooth", delay=60.0, count_in=True)
    assert r.sound.slots == 0
    assert r.totals.accents_strong == 16


def test_no_alto_falante_o_encaixe_corrigido_fica_no_resultado() -> None:
    r = _one_slot_late("speaker", delay=250.0, count_in=True)
    assert r.sound.slots == 1
    assert r.totals.accents_strong == 16


def test_sem_acentos_nao_ha_como_desempatar() -> None:
    # Single Stroke Roll: sem acento, o encaixe fica o de sempre.
    rng = random.Random(2)
    rud = RUDIMENTS[0]
    hits = [Hit(t=e.t + 250 + rng.gauss(0, 8), force=0.5) for e in expected_notes(rud, 60, 4, FULL)]
    r = analyze(rud, 60, 4, FULL, hits, "midi", output="bluetooth", latency_ms=100)
    assert r.sound.slots == 0
