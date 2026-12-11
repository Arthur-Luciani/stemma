"""As batidas reais da música (#214): onde cada batida cai, em segundos, para o clique.

O clique do Treino não usa um BPM fixo: uma banda de verdade varia de andamento, e uma grade
fixa escorregaria da música. Este módulo recebe o envelope de ataques da bateria (o mesmo da
detecção do BPM, `tempo.py`) e o andamento já medido, e acha o caminho de batidas que cai nos
ataques mais fortes mantendo o espaçamento perto do período (programação dinâmica, como no
rastreador de batidas de Ellis, 2007). O andamento medido só dá o período-alvo; o caminho pode
se afastar dele quando a música acelera ou desacelera.

Também escolhe qual batida do compasso é a "um" (4/4): a das 4 fases que mais cai em ataques
fortes (o bumbo). Só serve para o clique acentuar o início do compasso.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    import numpy as np
    import numpy.typing as npt

# Batidas por compasso (4/4; o protótipo mostra "4/4").
BEATS_PER_BAR = 4
# Quanto o espaçamento pode se afastar do período: a penalidade é `TIGHTNESS * log²(razão)`.
_TIGHTNESS = 100.0
# O fluxo espectral sobe antes do ataque (a janela de 1024 amostras já "vê" o ataque chegando):
# o pico cai ~29 ms antes do instante real (medido com ataques de tempo conhecido, nos testes
# de `test_beats.py`). Somado a cada batida para o clique cair em cima do ataque.
ONSET_LEAD_S = 0.029
# Um caminho com menos batidas que isto não vale um clique.
_MIN_BEATS = 8


@dataclass(frozen=True)
class Beats:
    """As batidas (s, ordem crescente) e qual delas, módulo 4, abre o compasso."""

    times: tuple[float, ...]
    phase: int


def beats_fields(beats: Beats | None, *, ran: bool = True) -> dict[str, object]:
    """Os campos da sessão (`beats`, `has_beats`) para gravar o resultado da análise. `ran` falso
    = ela não chegou a rodar (ffmpeg falhou): volta a "nunca analisada" e tenta de novo depois."""
    if beats is None:
        return {"beats": None, "has_beats": False if ran else None}
    return {"beats": {"times": list(beats.times), "phase": beats.phase}, "has_beats": True}


def track_beats(envelope: npt.NDArray[np.float32], frame_rate: float, bpm: float) -> Beats | None:
    """O caminho de batidas para o andamento `bpm`, ou `None` se não achou batidas suficientes."""
    import numpy as np

    period = 60.0 * frame_rate / bpm
    n = len(envelope)
    if period < 3 or n < _MIN_BEATS * period:
        return None
    score = _smooth(envelope)
    lo, hi = max(1, round(period / 2)), max(2, round(2 * period))
    lags = np.arange(lo, hi + 1)
    penalty = -_TIGHTNESS * np.log(lags / period) ** 2  # indexado por `lag - lo`

    cumulative = np.zeros(n)
    back = np.full(n, -1, dtype=np.int64)
    for i in range(n):
        start, stop = i - hi, i - lo  # predecessores em [i - hi, i - lo]
        if stop < 0:
            cumulative[i] = score[i]
            continue
        predecessors = np.arange(max(start, 0), stop + 1)
        candidates = cumulative[predecessors] + penalty[i - predecessors - lo]
        best = int(np.argmax(candidates))
        # O melhor predecessor só vale se ajuda; começar do zero também é uma opção.
        if candidates[best] > 0:
            cumulative[i] = score[i] + candidates[best]
            back[i] = predecessors[best]
        else:
            cumulative[i] = score[i]

    frames = _backtrace(cumulative, back)
    if len(frames) < _MIN_BEATS:
        return None
    times = tuple(round(f / frame_rate + ONSET_LEAD_S, 3) for f in frames)
    return Beats(times=times, phase=_downbeat_phase(envelope, frames))


def _smooth(envelope: npt.NDArray[np.float32]) -> npt.NDArray[np.float64]:
    """O envelope suavizado em ~2 quadros: um ataque que cai entre dois quadros não se perde."""
    import numpy as np

    kernel = np.array([0.25, 0.5, 0.25])
    return np.convolve(envelope.astype(np.float64), kernel, mode="same")


def _backtrace(cumulative: npt.NDArray[np.float64], back: npt.NDArray[np.int64]) -> list[int]:
    """Do melhor fim (um máximo local forte) volta pelos predecessores até o começo."""
    import numpy as np

    peaks = np.flatnonzero(
        (cumulative[1:-1] > cumulative[:-2]) & (cumulative[1:-1] >= cumulative[2:])
    )
    if len(peaks) == 0:
        return []
    peaks = peaks + 1
    threshold = 0.5 * float(np.median(cumulative[peaks]))
    strong = peaks[cumulative[peaks] >= threshold]
    last = int(strong[-1]) if len(strong) else int(peaks[-1])
    path = [last]
    while back[path[-1]] >= 0:
        path.append(int(back[path[-1]]))
    path.reverse()
    return path


def _downbeat_phase(envelope: npt.NDArray[np.float32], frames: list[int]) -> int:
    """A fase (0–3) cujas batidas, em média, mais caem em ataques fortes."""
    import numpy as np

    strength = np.array([float(envelope[f]) for f in frames])
    means = [
        float(strength[phase::BEATS_PER_BAR].mean()) if len(strength) > phase else 0.0
        for phase in range(BEATS_PER_BAR)
    ]
    return int(np.argmax(means))
