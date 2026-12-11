"""Baterias sintéticas para os testes do andamento (#212): kick, caixa e chimbal em colcheias."""

from collections.abc import Callable
from pathlib import Path

import numpy as np
import soundfile as sf

from app.pipeline.tempo import SAMPLE_RATE


def _hit(rng: np.random.Generator, kind: str) -> np.ndarray:
    n = int(0.15 * SAMPLE_RATE)
    t = np.arange(n) / SAMPLE_RATE
    if kind == "kick":
        return np.sin(2 * np.pi * (60 + 80 * np.exp(-t * 40)) * t) * np.exp(-t * 25)
    if kind == "snare":
        return rng.standard_normal(n) * np.exp(-t * 30) * 0.7
    return rng.standard_normal(n) * np.exp(-t * 90) * 0.3


def drums(
    seconds: float,
    bpm_at: Callable[[float], float],
    seed: int = 1,
    onsets: list[float] | None = None,
    bar_accent: bool = False,
) -> np.ndarray:
    """Kick nas batidas pares, caixa nas ímpares e chimbal nas colcheias; `bpm_at(t)` dá o
    andamento no instante `t` (um andamento fixo ou que oscila). Se `onsets` vier, recebe o
    instante exato de cada batida (a verdade para os testes de alinhamento do clique, #214);
    `bar_accent` faz o bumbo da primeira batida de cada compasso (4/4) bem mais forte."""
    rng = np.random.default_rng(seed)
    out = np.zeros(int(seconds * SAMPLE_RATE) + SAMPLE_RATE)
    t, beat = 0.0, 0
    while t < seconds:
        period = 60.0 / bpm_at(t)
        for sub in (0.0, 0.5):
            start = int((t + sub * period) * SAMPLE_RATE)
            kind = ("kick" if beat % 2 == 0 else "snare") if sub == 0 else "hat"
            hit = _hit(rng, kind)
            if bar_accent and sub == 0 and beat % 4 == 0:
                hit = hit * 2.5
            out[start : start + len(hit)] += hit[: len(out) - start]
        if onsets is not None:
            onsets.append(t)
        t += period
        beat += 1
    return out


def to_pcm(signal: np.ndarray) -> bytes:
    """Mono s16le a `SAMPLE_RATE`, normalizado, como o `Ffmpeg.decode_mono_pcm` entrega."""
    peak = float(np.max(np.abs(signal))) or 1.0
    return (signal / peak * 0.8 * 32767).astype("<i2").tobytes()


def write_wav(path: Path, signal: np.ndarray) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    peak = float(np.max(np.abs(signal))) or 1.0
    sf.write(path, signal / peak * 0.8, SAMPLE_RATE, format="WAV")
    return path
