"""As batidas reais do clique (#214, ADR 0034): alinhamento com os ataques, andamento que varia e
a fase do compasso."""

from collections.abc import Callable

import numpy as np
import numpy.typing as npt
import pytest

from app.pipeline.beats import BEATS_PER_BAR, track_beats
from app.pipeline.tempo import SAMPLE_RATE, TempoResult, detect_beats, detect_tempo
from tests.tempo_fixtures import drums, to_pcm

SECONDS = 60.0


def _errors_ms(found: tuple[float, ...], truth: list[float]) -> npt.NDArray[np.float64]:
    """Erro (com sinal) de cada batida achada para o ataque real mais perto, em ms. Só conta o
    miolo: as pontas da música podem ter uma batida a mais ou a menos."""
    real = np.array(truth)
    inside = [t for t in found if 2.0 <= t <= SECONDS - 2.0]
    assert len(inside) > 20
    return np.array([float((t - real[np.argmin(np.abs(real - t))]) * 1000) for t in inside])


def _tempo_com_batidas(
    bpm_at: Callable[[float], float], *, bar_accent: bool = False
) -> tuple[TempoResult, list[float]]:
    truth: list[float] = []
    result = detect_tempo(to_pcm(drums(SECONDS, bpm_at, onsets=truth, bar_accent=bar_accent)))
    assert result.beats is not None
    return result, truth


@pytest.mark.parametrize("bpm", [80, 100, 120, 140])
def test_batidas_caem_em_cima_dos_ataques_com_andamento_firme(bpm: int) -> None:
    result, truth = _tempo_com_batidas(lambda _t: float(bpm))
    assert result.beats is not None
    errors = _errors_ms(result.beats.times, truth)
    # O erro médio (com sinal) pega o viés do detector, que o desvio sozinho esconderia.
    assert abs(errors.mean()) < 8
    assert np.abs(errors).max() < 25


def test_batidas_seguem_um_andamento_que_oscila_sem_escorregar() -> None:
    # ±3% de oscilação lenta: uma grade fixa em 120 BPM escorregaria mais de 100 ms da música.
    def bpm_at(t: float) -> float:
        return float(120 * (1 + 0.03 * np.sin(2 * np.pi * t / 25)))

    result, truth = _tempo_com_batidas(bpm_at)
    assert result.beats is not None
    errors = _errors_ms(result.beats.times, truth)
    assert abs(errors.mean()) < 8
    assert np.abs(errors).max() < 30

    fixed = np.arange(0, SECONDS, 0.5) + result.beats.times[0]
    drift = max(
        abs(fixed[i] - min(truth, key=lambda x: abs(x - fixed[i]))) for i in range(len(fixed))
    )
    assert drift > 0.1  # a grade fixa mesmo erraria: o rastreio é o que acompanha


def test_batidas_nao_vao_para_a_colcheia_do_chimbal() -> None:
    # O fixture tem um chimbal em cada colcheia: a batida é o bumbo e a caixa, não o chimbal.
    result, truth = _tempo_com_batidas(lambda _t: 100.0)
    assert result.beats is not None
    assert np.abs(_errors_ms(result.beats.times, truth)).max() < 25


def test_fase_do_compasso_acha_o_bumbo_forte() -> None:
    result, truth = _tempo_com_batidas(lambda _t: 120.0, bar_accent=True)
    assert result.beats is not None
    # O instante real da "um" mais perto de cada batida achada com a fase escolhida.
    ones = truth[::BEATS_PER_BAR]
    first = result.beats.times[result.beats.phase]
    assert min(abs(first - one) for one in ones) < 0.03


def test_bpm_informado_refaz_as_batidas_no_novo_andamento() -> None:
    truth: list[float] = []
    pcm = to_pcm(drums(SECONDS, lambda _t: 170.0, onsets=truth))
    doubled = detect_beats(pcm, 170.0)
    halved = detect_beats(pcm, 85.0)
    assert doubled is not None and halved is not None
    # 170 → 85 (a correção de oitava): metade das batidas, e todas em ataques de verdade.
    assert len(halved.times) == pytest.approx(len(doubled.times) / 2, rel=0.1)
    errors = _errors_ms(halved.times, truth)
    assert np.abs(errors).max() < 30


def test_sem_andamento_nao_ha_batidas() -> None:
    noise = np.random.default_rng(3).standard_normal(int(SECONDS * SAMPLE_RATE))
    result = detect_tempo(to_pcm(noise))
    assert result.beats is None


def test_musica_curta_demais_nao_tem_batidas() -> None:
    assert detect_beats(to_pcm(drums(4.0, lambda _t: 120.0)), 120.0) is None


def test_track_beats_recusa_envelope_curto() -> None:
    assert track_beats(np.zeros(100, dtype=np.float32), 86.0, 120.0) is None
