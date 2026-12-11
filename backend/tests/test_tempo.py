"""Detecção do BPM (#212, ADR 0033): andamento firme, oscilando, sem batida e curto demais."""

import numpy as np
import pytest

from app.domain.enums import TempoStatus
from app.pipeline.tempo import SAMPLE_RATE, detect_tempo
from tests.tempo_fixtures import drums, to_pcm

SECONDS = 60.0


@pytest.mark.parametrize("bpm", [80, 100, 120, 132, 140])
def test_andamento_firme_vem_com_confianca_alta(bpm: int) -> None:
    result = detect_tempo(to_pcm(drums(SECONDS, lambda _t: float(bpm))))
    assert result.status is TempoStatus.HIGH
    assert result.bpm == pytest.approx(bpm, abs=1.0)


def test_musica_longa_continua_medindo() -> None:
    result = detect_tempo(to_pcm(drums(240.0, lambda _t: 132.0)))
    assert result.status is TempoStatus.HIGH
    assert result.bpm == pytest.approx(132, abs=1.0)


def test_andamento_que_oscila_vira_confianca_media_e_bpm_aproximado() -> None:
    # ±3% de oscilação lenta (um baterista humano ou uma banda ao vivo).
    signal = drums(SECONDS, lambda t: 120 * (1 + 0.03 * np.sin(2 * np.pi * t / 25)))
    result = detect_tempo(to_pcm(signal))
    assert result.status is TempoStatus.MEDIUM
    assert result.bpm == pytest.approx(120, rel=0.06)


def test_andamento_que_sobe_sem_parar_nao_tem_bpm() -> None:
    result = detect_tempo(to_pcm(drums(SECONDS, lambda t: 90 + 0.9 * t)))
    assert result.status is TempoStatus.NONE
    assert result.bpm is None


def test_ruido_sem_batida_nao_tem_bpm() -> None:
    noise = np.random.default_rng(3).standard_normal(int(SECONDS * SAMPLE_RATE))
    result = detect_tempo(to_pcm(noise))
    assert result.status is TempoStatus.NONE
    assert result.bpm is None


def test_silencio_nao_tem_bpm() -> None:
    result = detect_tempo(bytes(2 * int(SECONDS * SAMPLE_RATE)))
    assert result.status is TempoStatus.NONE
    assert result.bpm is None


def test_trecho_curto_demais_nao_tem_bpm() -> None:
    result = detect_tempo(to_pcm(drums(4.0, lambda _t: 120.0)))
    assert result.status is TempoStatus.NONE


def test_bpm_vem_com_uma_casa() -> None:
    result = detect_tempo(to_pcm(drums(SECONDS, lambda _t: 120.0)))
    assert result.bpm is not None
    assert result.bpm == round(result.bpm, 1)
