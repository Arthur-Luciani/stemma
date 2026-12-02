"""Capa gerada da música (ADR 0025): o painel de LED desenhado com a energia de cada stem.

Porte do componente "Painel de LED" do painel Impresso (página "Capas geradas"). Um nº de
1 a 9999 escolhe o estilo (10) e os parâmetros (giro, espelho, amplitude, ordem dos stems,
largura, vão, fase, bloco); a mesma música com o mesmo nº dá sempre a mesma grade, então o
banco guarda só o nº. Funções puras: a energia vem dos peaks que o pipeline já grava.

Diferença de propósito em relação ao painel: os parâmetros são sorteados uma vez só, iguais
para o ícone (16x16) e o painel (48x48); no painel, cada tamanho sorteava os seus.
"""

import json
import math
import uuid
from collections.abc import Sequence
from dataclasses import dataclass

from app.domain.covers import GENERATED_STYLES, STEM_LED_RGB, valid_seed
from app.domain.enums import STEMS
from app.pipeline.cover import ICON_SIZE, CoverGrids
from app.storage import Storage

PANEL_SIZE = 48
# Janelas da energia ao longo da música (média dos peaks em cada uma).
ENERGY_WINDOWS = 64
# A energia é relativa: o percentil 95 das janelas do stem mais forte vira 1.
_REFERENCE_PERCENTILE = 0.95
_COLORS: tuple[tuple[int, int, int], ...] = tuple(STEM_LED_RGB[s] for s in STEMS)
_CREAM = (243, 236, 220)  # topo das barras do Equalizador (tinta do tema escuro)
_MODULUS = 2147483647

Rgb = tuple[int, int, int]


class StemEnergy:
    """Energia de cada stem (na ordem de `STEMS`) ao longo da música, 0–1."""

    def __init__(self, windows: Sequence[Sequence[float]]) -> None:
        if len(windows) != len(STEMS) or any(len(w) < 2 for w in windows):
            raise ValueError("energia precisa de 4 stems com 2+ janelas")
        self.windows = [list(w) for w in windows]

    @classmethod
    def from_peaks(cls, peaks: Sequence[Sequence[float]]) -> "StemEnergy":
        windows = [_windowed(p) for p in peaks]
        reference = max(
            (sorted(w)[int((len(w) - 1) * _REFERENCE_PERCENTILE)] for w in windows), default=0.0
        )
        if reference <= 0:
            return cls([[0.0] * ENERGY_WINDOWS for _ in STEMS])
        return cls([[min(1.0, v / reference) for v in w] for w in windows])

    def at(self, t: float) -> list[float]:
        t = min(1.0, max(0.0, t))
        out = []
        for w in self.windows:
            pos = t * (len(w) - 1)
            i = min(int(pos), len(w) - 2)
            frac = pos - i
            out.append(w[i] * (1 - frac) + w[i + 1] * frac)
        return out


def _windowed(peaks: Sequence[float]) -> list[float]:
    values = [abs(float(v)) for v in peaks] or [0.0]
    out = []
    for k in range(ENERGY_WINDOWS):
        a = k * len(values) // ENERGY_WINDOWS
        b = max(a + 1, (k + 1) * len(values) // ENERGY_WINDOWS)
        chunk = values[a : min(b, len(values))] or [values[-1]]
        out.append(sum(chunk) / len(chunk))
    return out


def load_energy(storage: Storage, session_id: uuid.UUID) -> StemEnergy | None:
    """Energia a partir dos `{stem}.peaks.json`; `None` se algum não existir ou estiver ruim."""
    peaks: list[list[float]] = []
    for stem in STEMS:
        path = storage.resolve(Storage.stem_peaks(session_id, stem.value))
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            peaks.append([float(v) for v in data["peaks"]])
        except (OSError, ValueError, KeyError, TypeError):
            return None
    return StemEnergy.from_peaks(peaks)


# --- sorteio ------------------------------------------------------------------------


class _Random:
    """Park–Miller, como no painel: o mesmo nº dá a mesma sequência."""

    def __init__(self, seed: int) -> None:
        self.state = (abs(seed) * 2654435761 % _MODULUS) or 1

    def __call__(self) -> float:
        self.state = (self.state * 16807) % _MODULUS
        return self.state / _MODULUS


@dataclass(frozen=True)
class _Params:
    style: int
    rot: int
    flip: bool
    amp: float
    order: tuple[int, ...]
    bar_width: int  # só no painel grande; no ícone é 1
    gap: int  # idem; no ícone é 0
    phase: float
    block: int  # idem; no ícone é 2
    dim: float


def _params(rnd: _Random, style: int | None) -> _Params:
    chosen = math.floor(rnd() * 10)
    rot = math.floor(rnd() * 4)
    flip = rnd() < 0.5
    amp = 0.85 + rnd() * 0.5
    order = [2, 1, 3, 0]
    if rnd() < 0.5:
        for i in range(3, 0, -1):
            j = math.floor(rnd() * (i + 1))
            order[i], order[j] = order[j], order[i]
    bar_width = 1 + math.floor(rnd() * 4)
    gap = 1 if rnd() < 0.7 else 0
    phase = rnd()
    block = (3, 4, 6)[math.floor(rnd() * 3)]
    dim = 0.55 + rnd() * 0.3
    return _Params(
        style=chosen if style is None else style % len(GENERATED_STYLES),
        rot=rot,
        flip=flip,
        amp=amp,
        order=tuple(order),
        bar_width=bar_width,
        gap=gap,
        phase=phase,
        block=block,
        dim=dim,
    )


def style_index(seed: int) -> int:
    return _params(_Random(seed), None).style


def style_name(seed: int) -> str:
    return GENERATED_STYLES[style_index(seed)]


# --- desenho ------------------------------------------------------------------------


def _round(v: float) -> int:
    return max(0, min(255, math.floor(v + 0.5)))


def _draw(energy: StemEnergy, seed: int, n: int, p: _Params, rnd: _Random) -> list[Rgb | None]:
    big = n >= 32
    bw = p.bar_width if big else 1
    gap = p.gap if big else 0
    block = p.block if big else 2
    out: list[Rgb | None] = [None] * (n * n)

    def energy_at(t: float) -> list[float]:
        return [min(1.0, max(0.0, v * p.amp)) for v in energy.at(t)]

    def dom(e: list[float]) -> int:
        d = 0
        for i, v in enumerate(e):
            if v > e[d]:
                d = i
        return d

    def put(x: float, y: float, col: Rgb, k: float = 1.0) -> None:
        xi, yi = int(x), int(y)
        if xi != x or yi != y or xi < 0 or yi < 0 or xi >= n or yi >= n:
            return
        out[yi * n + xi] = (_round(col[0] * k), _round(col[1] * k), _round(col[2] * k))

    def stack_at(e: list[float], pos: float) -> int:
        acc = 0.0
        for si in p.order:
            acc += e[si]
            if pos < acc:
                return si
        return -1

    half = n / 2
    cx = (n - 1) / 2
    style = p.style

    if style == 0:  # Espelhada
        for c in range(n):
            e = energy_at(c / (n - 1))
            for r in range(math.ceil(half)):
                si = stack_at(e, r / half * 4 / 1.05)
                if si >= 0:
                    k = 0.75 + 0.25 * (1 - r / half)
                    put(c, math.floor(half) + r, _COLORS[si], k)
                    put(c, math.ceil(half) - 1 - r, _COLORS[si], k)
    elif style == 1:  # Equalizador
        for c0 in range(0, n, bw + gap):
            e = energy_at((c0 + bw / 2) / (n - 1))
            top = -1
            for r in range(n):
                si = stack_at(e, r / n * 4 / 0.95)
                if si >= 0:
                    top = r
                    for k in range(bw):
                        put(c0 + k, n - 1 - r, _COLORS[si], 0.85)
            if big and top >= 0 and top + 1 < n:
                for k in range(bw):
                    put(c0 + k, n - 2 - top, _CREAM, 0.9)
    elif style == 2:  # Anéis
        rings = math.ceil(n / 2)
        ph = p.phase * math.pi * 2
        for y in range(n):
            for x in range(n):
                dx, dy = x - cx, y - cx
                rr = math.sqrt(dx * dx + dy * dy)
                if rr > rings:
                    continue
                e = energy_at(min(rings - 1, math.floor(rr)) / (rings - 1))
                tot = sum(e) / 2.6
                ang = ((math.atan2(dy, dx) + ph) / (math.pi * 2) + 1) % 1
                if ang < min(1.0, tot):
                    d = dom(e)
                    put(x, y, _COLORS[d], 0.6 + 0.4 * e[d])
    elif style == 3:  # Quadros: anéis quadrados
        rings = math.ceil(n / 2)
        for y in range(n):
            for x in range(n):
                ri = math.floor(max(abs(x - cx), abs(y - cx)))
                e = energy_at(ri / (rings - 1))
                per = max(1, ri * 8)
                if y <= cx - ri + 0.5:
                    k_pos = x - (cx - ri)
                elif x >= cx + ri - 0.5:
                    k_pos = 2 * ri + (y - (cx - ri))
                elif y >= cx + ri - 0.5:
                    k_pos = 4 * ri + ((cx + ri) - x)
                else:
                    k_pos = 6 * ri + ((cx + ri) - y)
                f = math.fmod(k_pos / per + p.phase, 1)
                tot = sum(e) / 4 * 0.8
                if f < tot:
                    si = stack_at(e, f / tot * sum(e))
                    if si >= 0:
                        put(x, y, _COLORS[si], 0.85)
    elif style == 4:  # Espiral quadrada, do centro para fora
        x, y = math.floor(cx), math.floor(cx)
        dx, dy, length, k, steps, turn = 1, 0, 1, 0, 0, 0
        total = n * n
        while k < total:
            if 0 <= x < n and 0 <= y < n:
                e = energy_at(k / (total - 1))
                tot = sum(e) / 4 * (0.7 if big else 1.05)
                h = (math.fmod(math.sin((x * 12.9898 + y * 78.233 + seed) * 43758.5453), 1) + 1) % 1
                if h < tot:
                    d = dom(e)
                    put(x, y, _COLORS[d], 0.65 + 0.35 * e[d])
                k += 1
            x += dx
            y += dy
            steps += 1
            if steps == length:
                steps = 0
                dx, dy = -dy, dx
                turn += 1
                if turn % 2 == 0:
                    length += 1
            if abs(x) > 3 * n:
                break
    elif style == 5:  # Caleidoscópio: um quarto espelhado nos quatro
        h = math.ceil(half)
        for qx in range(h):
            e = energy_at(qx / (h - 1))
            for r in range(h):
                si = stack_at(e, r / h * 4 / 1.1)
                if si >= 0:
                    for a, b in (
                        (qx, r),
                        (n - 1 - qx, r),
                        (qx, n - 1 - r),
                        (n - 1 - qx, n - 1 - r),
                    ):
                        put(a, b, _COLORS[si], 0.85)
    elif style == 6:  # Constelação: pontos soltos
        for y in range(n):
            for x in range(n):
                e = energy_at(x / (n - 1))
                tot = sum(e)
                if rnd() < tot / 4 * (0.55 if big else 0.75):
                    si = stack_at(e, rnd() * tot)
                    if si >= 0:
                        put(x, y, _COLORS[si], 0.6 + rnd() * 0.4)
    elif style == 7:  # Faixas: uma por stem, como as faixas do mixer
        bh = n / 4
        for b, si in enumerate(p.order):
            for c in range(n):
                v = energy_at(c / (n - 1))[si]
                hh = v * (bh - (2 if big else 0.6)) / 2
                mid = b * bh + bh / 2
                for y in range(math.floor(b * bh), math.floor((b + 1) * bh)):
                    if abs(y + 0.5 - mid) <= max(0.5, hh):
                        put(c, y, _COLORS[si], 0.9 if v > 0.08 else p.dim * 0.5)
    elif style == 8:  # Diagonal: uma fita que engrossa com a energia
        for y in range(n):
            for x in range(n):
                e = energy_at((x + y) / (2 * (n - 1)))
                tot = sum(e) / 4 * 0.55
                u = (x - y) / (2 * (n - 1)) + 0.5
                dist = abs(u - 0.5)
                if dist < tot / 2:
                    si = stack_at(e, (u - 0.5 + tot / 2) / tot * sum(e))
                    if si >= 0:
                        put(x, y, _COLORS[si], 0.9 - dist)
    else:  # Blocos: a Espelhada em pixels grandes
        m = math.ceil(n / block)
        hm = m / 2
        shift = block // 2 if m % 2 else 0
        for c in range(m):
            e = energy_at(c / (m - 1))
            r = 0
            while r < hm:
                si = stack_at(e, (r + 0.5) / hm * 4 / 1.05)
                if si >= 0:
                    k = 0.8 + 0.2 * (1 - r / hm)
                    for yy in range(block):
                        for xx in range(block):
                            put(
                                c * block + xx,
                                math.floor(hm + r) * block + yy - shift,
                                _COLORS[si],
                                k,
                            )
                            put(
                                c * block + xx,
                                (math.ceil(hm) - 1 - r) * block + yy - shift,
                                _COLORS[si],
                                k,
                            )
                r += 1

    # Giro e espelho.
    res: list[Rgb | None] = [None] * (n * n)
    for y in range(n):
        for x in range(n):
            gx, gy = (n - 1 - x if p.flip else x), y
            for _ in range(p.rot):
                gx, gy = n - 1 - gy, gx
            res[gy * n + gx] = out[y * n + x]
    return res


def generate_grid(energy: StemEnergy, seed: int, n: int, *, style: int | None = None) -> bytes:
    """Grade nxn (RGB, linha a linha); LED apagado = preto. `style` força o estilo (testes,
    tabela de estilos), mantendo a sequência do sorteio."""
    if not valid_seed(seed):
        raise ValueError("nº da capa gerada fora de 1–9999")
    rnd = _Random(seed)
    params = _params(rnd, style)
    cells = _draw(energy, seed, n, params, rnd)
    return b"".join(bytes(c) if c is not None else b"\x00\x00\x00" for c in cells)


def generate_cover(energy: StemEnergy, seed: int, *, style: int | None = None) -> CoverGrids:
    return CoverGrids(
        icon=generate_grid(energy, seed, ICON_SIZE, style=style),
        panel=generate_grid(energy, seed, PANEL_SIZE, style=style),
        panel_cols=PANEL_SIZE,
        panel_rows=PANEL_SIZE,
    )
