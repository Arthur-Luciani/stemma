"""Detecção do BPM de uma música (#212, ADR 0033).

Roda uma vez por música, sobre o stem da bateria (ou qualquer áudio mono em s16le), e o resultado
fica no banco. A análise é pura (amostras → `TempoResult`) e leve (centenas de ms para uma
música de 4 min); decodificar o arquivo é trabalho do `Ffmpeg` (subprocess, com timeout).

Método: fluxo espectral (quanto o espectro cresce de um quadro para o seguinte) → envelope de
ataques → autocorrelação. O período candidato soma o pico do compasso e dos seus múltiplos (uma
batida pesa mais que a subdivisão em colcheias) e leva um viés suave para perto de 110 BPM, que
resolve a ambiguidade de oitava (60 contra 120). O período é refinado no pico de 8 batidas, que tem
oito vezes a resolução de um pico de uma batida.

A confiança vem de duas medidas: a força da periodicidade (o pico da autocorrelação) e a
estabilidade (a música inteira e seus trechos concordam no andamento).
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING

from app.domain.enums import TempoStatus
from app.domain.errors import AppError
from app.pipeline.audio import Ffmpeg
from app.pipeline.beats import Beats, track_beats
from app.pipeline.proc import Attachable

if TYPE_CHECKING:
    import numpy as np
    import numpy.typing as npt

logger = logging.getLogger(__name__)

SAMPLE_RATE = 11_025
_FFT = 1024
_HOP = 128
_FRAME_RATE = SAMPLE_RATE / _HOP
_MIN_BPM = 50.0
_MAX_BPM = 200.0
# Dobrar o andamento (achar a batida dentro do período de 2 batidas) só até aqui.
_MAX_DOUBLE_BPM = 150.0
_DOUBLE_RATIO = 0.5
# Viés suave (em oitavas) para perto do andamento mais comum; só desempata oitavas.
_PRIOR_BPM = 100.0
_PRIOR_OCTAVES = 1.0
# Abaixo disto, não há música para medir.
MIN_SECONDS = 8.0
# Força mínima da periodicidade (autocorrelação normalizada) para dizer um andamento.
_MIN_STRENGTH = 0.12
_HIGH_STRENGTH = 0.28
# Fração dos trechos que precisam concordar com o andamento global.
_HIGH_STABILITY = 0.75
_MIN_STABILITY = 0.4
_SEGMENTS = 5
_AGREE = 0.03
_REFINE_BEATS = 8


@dataclass(frozen=True)
class TempoResult:
    status: TempoStatus
    bpm: float | None
    strength: float = 0.0
    stability: float = 0.0
    # As batidas reais (#214); `None` quando o andamento não saiu ou o rastreio não achou.
    beats: Beats | None = None


NO_TEMPO = TempoResult(TempoStatus.NONE, None)


def detect_tempo(pcm: bytes) -> TempoResult:
    """BPM de um áudio mono PCM s16le a `SAMPLE_RATE`. `NONE` quando não há batida clara
    (silêncio, ruído, ritmo livre); `MEDIUM` com o BPM aproximado quando o andamento oscila."""
    import numpy as np

    samples = np.frombuffer(pcm[: len(pcm) - len(pcm) % 2], dtype="<i2").astype(np.float32)
    if len(samples) < MIN_SECONDS * SAMPLE_RATE:
        return NO_TEMPO
    samples /= 32768.0
    if float(np.sqrt(np.mean(samples**2))) < 1e-4:
        return NO_TEMPO

    envelope, beat_envelope = _onset_envelope(samples)
    if len(envelope) < MIN_SECONDS * _FRAME_RATE:
        return NO_TEMPO

    estimate = _estimate(envelope, _FRAME_RATE)
    if estimate is None:
        return NO_TEMPO
    bpm, strength = estimate
    stability = _stability(envelope, _FRAME_RATE, bpm)
    logger.debug("Andamento: %.1f BPM, força %.2f, estabilidade %.2f", bpm, strength, stability)

    if strength < _MIN_STRENGTH or stability < _MIN_STABILITY:
        return TempoResult(TempoStatus.NONE, None, strength, stability)
    status = (
        TempoStatus.HIGH
        if strength >= _HIGH_STRENGTH and stability >= _HIGH_STABILITY
        else TempoStatus.MEDIUM
    )
    beats = track_beats(beat_envelope, _FRAME_RATE, bpm)
    return TempoResult(status, round(bpm, 1), strength, stability, beats)


def detect_beats(pcm: bytes, bpm: float) -> Beats | None:
    """As batidas de um áudio mono PCM s16le para um andamento já conhecido (o BPM informado à
    mão, ou o de uma música medida antes do clique, #214). `None` se não achou batidas."""
    import numpy as np

    samples = np.frombuffer(pcm[: len(pcm) - len(pcm) % 2], dtype="<i2").astype(np.float32)
    if len(samples) < MIN_SECONDS * SAMPLE_RATE:
        return None
    samples /= 32768.0
    if float(np.sqrt(np.mean(samples**2))) < 1e-4:
        return None
    return track_beats(_onset_envelope(samples)[1], _FRAME_RATE, bpm)


# Faixas do envelope das batidas (#214): o bumbo (até ~215 Hz) e o corpo da caixa e dos tons (até
# ~3,5 kHz). O chimbal (agudo, uma colcheia entre as batidas) fica de fora: soma tantas faixas
# que, com ele, o rastreio cai na contratempo.
_LOW_BINS = 20
_MID_BINS = 325
_MID_WEIGHT = 0.5


def _onset_envelope(
    samples: npt.NDArray[np.float32],
) -> tuple[npt.NDArray[np.float32], npt.NDArray[np.float32]]:
    """Fluxo espectral: soma, por quadro, do quanto cada faixa de frequência cresceu. Devolve o
    envelope de ataques do andamento (todas as faixas) e o das batidas (bumbo e caixa)."""
    import numpy as np

    window = np.hanning(_FFT).astype(np.float32)
    pad = _FFT // 2
    padded = np.pad(samples, (pad, pad))
    frames = 1 + (len(padded) - _FFT) // _HOP
    flux = np.zeros((3, frames), dtype=np.float32)
    previous: npt.NDArray[np.float32] | None = None
    chunk = 2048
    for start in range(0, frames, chunk):
        stop = min(start + chunk, frames)
        index = np.arange(start, stop)[:, None] * _HOP + np.arange(_FFT)[None, :]
        magnitude = np.abs(np.fft.rfft(padded[index] * window, axis=1)).astype(np.float32)
        compressed = np.log1p(20.0 * magnitude)
        stacked = compressed if previous is None else np.vstack([previous[None, :], compressed])
        diff = np.maximum(np.diff(stacked, axis=0), 0.0)
        at = start + (0 if previous is not None else 1)
        flux[0, at:stop] = diff.sum(axis=1)
        flux[1, at:stop] = diff[:, :_LOW_BINS].sum(axis=1)
        flux[2, at:stop] = diff[:, _LOW_BINS:_MID_BINS].sum(axis=1)
        previous = compressed[-1]

    full, low, mid = (_detrend(row) for row in flux)
    return full, (low + _MID_WEIGHT * mid).astype(np.float32)


def _detrend(flux: npt.NDArray[np.float32]) -> npt.NDArray[np.float32]:
    """Tira a tendência (média móvel de ~1 s) e normaliza: só os picos acima do entorno contam."""
    import numpy as np

    window_len = max(3, round(_FRAME_RATE))
    kernel = np.ones(window_len, dtype=np.float32) / window_len
    trend = np.convolve(flux, kernel, mode="same")
    onset = np.maximum(flux - trend, 0.0)
    scale = float(onset.std())
    if scale <= 0:
        return np.zeros_like(onset)
    return (onset / scale).astype(np.float32)


def _autocorrelation(envelope: npt.NDArray[np.float32]) -> npt.NDArray[np.float64]:
    import numpy as np

    centered = envelope.astype(np.float64) - float(envelope.mean())
    size = 1 << (2 * len(centered) - 1).bit_length()
    spectrum = np.fft.rfft(centered, size)
    ac = np.fft.irfft(spectrum * np.conj(spectrum), size)[: len(centered)]
    if ac[0] <= 0:
        return np.zeros(len(centered))
    # Compensa o encurtamento da sobreposição em lags longos.
    ac = ac / (len(centered) - np.arange(len(centered)))
    return np.asarray(ac / ac[0])


def _estimate(envelope: npt.NDArray[np.float32], frame_rate: float) -> tuple[float, float] | None:
    """(BPM, força) do melhor período, ou `None` se a autocorrelação não tem o que medir."""
    import numpy as np

    ac = _autocorrelation(envelope)
    lag_min = int(np.floor(60.0 * frame_rate / _MAX_BPM))
    lag_max = int(np.ceil(60.0 * frame_rate / _MIN_BPM))
    if lag_max * 4 >= len(ac) or lag_min < 2:
        return None

    lags = np.arange(lag_min, lag_max + 1)
    bpms = 60.0 * frame_rate / lags
    # O pico da batida mais os de 2, 3 e 4 períodos (o compasso): a subdivisão em colcheias e
    # os períodos que não fecham compasso não ganham da batida.
    score = _comb_score(ac, lags)
    prior = np.exp(-0.5 * (np.log2(bpms / _PRIOR_BPM) / _PRIOR_OCTAVES) ** 2)
    best = int(np.argmax(score * prior))
    lag = int(lags[best])
    # A força é a da periodicidade da música, antes de procurar a batida dentro dela.
    strength = float(ac[lag])
    # Um período de 2 batidas (kick num lado, caixa no outro) ganha da batida com facilidade.
    # Se a metade do período também tem sustentação, a batida é a metade.
    half = lag // 2
    if half >= lag_min and 60.0 * frame_rate / half <= _MAX_DOUBLE_BPM:
        half_score = float(_comb_score(ac, np.array([half]))[0])
        if half_score >= _DOUBLE_RATIO * float(score[best]):
            lag = half
    if strength <= 0:
        return None

    refined = _refine_lag(ac, lag)
    return 60.0 * frame_rate / refined, strength


def _comb_score(ac: npt.NDArray[np.float64], lags: npt.NDArray[np.int_]) -> npt.NDArray[np.float64]:
    """Soma o pico de cada período com os de 2, 3 e 4 períodos (o compasso)."""
    import numpy as np

    score = np.zeros(len(lags))
    for k, weight in ((1, 1.0), (2, 0.5), (3, 0.33), (4, 0.25)):
        score += weight * _dilate(ac, 1 + k // 2)[lags * k]
    return score


def _dilate(ac: npt.NDArray[np.float64], radius: int) -> npt.NDArray[np.float64]:
    """Máximo numa janela de ±`radius` lags: um período que cai entre dois lags não perde o pico."""
    import numpy as np

    padded = np.pad(ac, radius, mode="edge")
    windows = np.lib.stride_tricks.sliding_window_view(padded, 2 * radius + 1)
    return np.asarray(windows.max(axis=1))


def _refine_lag(ac: npt.NDArray[np.float64], lag: int) -> float:
    """Período fino: o pico de `_REFINE_BEATS` batidas (interpolado) dividido por elas."""
    import numpy as np

    for beats in (_REFINE_BEATS, 4, 2):
        centre = lag * beats
        radius = max(2, round(centre * 0.03))
        low, high = centre - radius, centre + radius + 1
        if high + 1 >= len(ac):
            continue
        peak = low + int(np.argmax(ac[low:high]))
        if peak <= 0 or peak + 1 >= len(ac):
            continue
        left, mid, right = ac[peak - 1], ac[peak], ac[peak + 1]
        denominator = left - 2 * mid + right
        shift = 0.0 if denominator >= 0 else 0.5 * (left - right) / denominator
        return (peak + float(np.clip(shift, -1.0, 1.0))) / beats
    return float(lag)


def _stability(envelope: npt.NDArray[np.float32], frame_rate: float, bpm: float) -> float:
    """Fração dos trechos em que o andamento (medido sozinho) bate com o global (±3%)."""
    segment = len(envelope) // _SEGMENTS
    if segment < 6.0 * frame_rate:
        return 1.0  # curto demais para repartir: vale a medida global
    agree = measured = 0
    for i in range(_SEGMENTS):
        part = envelope[i * segment : (i + 1) * segment]
        if float(part.std()) <= 1e-6:
            continue
        estimate = _estimate(part, frame_rate)
        measured += 1
        if estimate is not None and abs(estimate[0] / bpm - 1.0) <= _AGREE:
            agree += 1
    return agree / measured if measured else 0.0


def measure_tempo(
    ffmpeg: Ffmpeg, src: Path, *, ctx: Attachable | None = None
) -> TempoResult | None:
    """Decodifica `src` (o stem da bateria) e mede o andamento. `None` quando a análise não
    rodou (ffmpeg ou numpy falharam): fica "não medido" e a próxima abertura do Treino tenta de
    novo. `NO_TEMPO` só quando ela rodou e não achou batida."""
    try:
        pcm = ffmpeg.decode_mono_pcm(src, SAMPLE_RATE, ctx=ctx)
        return detect_tempo(pcm)
    except (AppError, OSError, ImportError, ValueError) as exc:
        logger.warning("Andamento de %s não foi medido: %s", src.name, exc)
        return None


def measure_beats(
    ffmpeg: Ffmpeg, src: Path, bpm: float, *, ctx: Attachable | None = None
) -> Beats | None:
    """Decodifica `src` (o stem da bateria) e acha as batidas para `bpm`. `None` quando rodou e
    não achou batidas claras. Falha de decodificação sobe (`AppError`, `OSError`): a análise não
    rodou e o chamador não grava nada."""
    return detect_beats(ffmpeg.decode_mono_pcm(src, SAMPLE_RATE, ctx=ctx), bpm)
