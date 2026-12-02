"""Capa em painel de LED (ADR 0021): da thumb do YouTube às grades de cor.

A thumb é decodificada pelo ffmpeg (subprocess, como o resto do pipeline) já reduzida para
`DECODE_WIDTH` de largura em RGB bruto. Daqui para baixo é Python puro, testável sem ffmpeg:

1. corta as faixas pretas das bordas (laterais nos vídeos "Topic", em cima e embaixo no
   `hqdefault.jpg` 4:3);
2. ícone: recorte quadrado central → 16x16 por média de área;
3. painel grande (porta, #68): 48x48 do quadrado central, ou 60x34 se a imagem for larga.

As grades guardam a **cor média crua** (sRGB, 3 bytes por LED, linha a linha). O tratamento de
LED (cor reforçada, 7 níveis, apagado, cinza) é do frontend, para que mudar o visual não peça
gerar tudo de novo.
"""

import base64
import json
import tempfile
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from app.domain.enums import CoverSource
from app.domain.errors import AppError
from app.pipeline.audio import Ffmpeg
from app.pipeline.proc import Attachable
from app.storage import Storage

DECODE_WIDTH = 192
ICON_SIZE = 16
PANEL_SQUARE = (48, 48)
PANEL_WIDE = (60, 34)
# A partir desta proporção (largura/altura), o painel grande é o 60x34.
WIDE_RATIO = 1.5
# Pixel "preto" de faixa: luminância abaixo disto (o JPEG deixa ruído perto do zero).
DARK_LUMA = 24.0
# Uma linha/coluna de borda é faixa se ao menos esta fração dos pixels for preta.
DARK_SHARE = 0.95
# Faixas são simétricas: as duas de um eixo diferem no máximo nesta fração do lado.
SYMMETRY_TOLERANCE = 0.04
# Menos que isto de cada lado não é faixa (só a borda do JPEG).
MIN_BAR_SHARE = 0.02


@dataclass(frozen=True)
class Image:
    width: int
    height: int
    rgb: bytes  # width * height * 3, linha a linha

    def __post_init__(self) -> None:
        if self.width <= 0 or self.height <= 0 or len(self.rgb) != self.width * self.height * 3:
            raise ValueError("imagem com tamanho inválido")

    def pixel(self, x: int, y: int) -> tuple[int, int, int]:
        i = (y * self.width + x) * 3
        return self.rgb[i], self.rgb[i + 1], self.rgb[i + 2]


@dataclass(frozen=True)
class CoverGrids:
    icon: bytes  # ICON_SIZE² * 3
    panel: bytes  # panel_cols * panel_rows * 3
    panel_cols: int
    panel_rows: int

    @property
    def icon_b64(self) -> str:
        return base64.b64encode(self.icon).decode("ascii")

    def panel_dict(self) -> dict[str, object]:
        return {
            "cols": self.panel_cols,
            "rows": self.panel_rows,
            "rgb": base64.b64encode(self.panel).decode("ascii"),
        }

    def panel_json(self) -> str:
        return json.dumps(self.panel_dict())

    def to_json(self) -> str:
        """Ícone e painel juntos (`cover.auto.json`, `cover.upload.json`)."""
        return json.dumps({"icon": self.icon_b64, "panel": self.panel_dict()})

    @classmethod
    def from_json(cls, text: str) -> "CoverGrids":
        data = json.loads(text)
        panel = data["panel"]
        grids = cls(
            icon=base64.b64decode(data["icon"]),
            panel=base64.b64decode(panel["rgb"]),
            panel_cols=int(panel["cols"]),
            panel_rows=int(panel["rows"]),
        )
        if len(grids.icon) != ICON_SIZE * ICON_SIZE * 3 or len(grids.panel) != (
            grids.panel_cols * grids.panel_rows * 3
        ):
            raise ValueError("grade da capa com tamanho inválido")
        return grids


# --- funções puras -------------------------------------------------------------


def luma(r: int, g: int, b: int) -> float:
    return 0.299 * r + 0.587 * g + 0.114 * b


def crop(image: Image, x: int, y: int, width: int, height: int) -> Image:
    rows = []
    for row in range(y, y + height):
        start = (row * image.width + x) * 3
        rows.append(image.rgb[start : start + width * 3])
    return Image(width, height, b"".join(rows))


def _dark_share(pixels: list[tuple[int, int, int]]) -> float:
    return sum(1 for p in pixels if luma(*p) < DARK_LUMA) / len(pixels)


def _row_share(image: Image, y: int) -> float:
    return _dark_share([image.pixel(x, y) for x in range(image.width)])


def _col_share(image: Image, x: int) -> float:
    return _dark_share([image.pixel(x, y) for y in range(image.height)])


def _bars(length: int, share_at: Callable[[int], float]) -> tuple[int, int]:
    """Tamanho das faixas pretas nas duas pontas de um eixo (nunca mais que um terço)."""
    limit = length // 3
    start = 0
    while start < limit and share_at(start) >= DARK_SHARE:
        start += 1
    end = 0
    while end < limit and share_at(length - 1 - end) >= DARK_SHARE:
        end += 1
    return start, end


def _is_bar_pair(start: int, end: int, length: int) -> bool:
    # Chegou no limite: o escuro continua para dentro (imagem escura), não é faixa.
    if max(start, end) >= length // 3:
        return False
    if min(start, end) < length * MIN_BAR_SHARE:
        return False
    return abs(start - end) <= length * SYMMETRY_TOLERANCE


def trim_black(image: Image) -> Image:
    """Corta as faixas pretas das bordas. Só corta um eixo se as duas faixas dele existirem e
    forem parecidas (faixa de vídeo é simétrica); assim, uma capa escura com o desenho fora do
    centro não perde o fundo."""
    left, right = _bars(image.width, lambda x: _col_share(image, x))
    top, bottom = _bars(image.height, lambda y: _row_share(image, y))
    if not _is_bar_pair(left, right, image.width):
        left = right = 0
    if not _is_bar_pair(top, bottom, image.height):
        top = bottom = 0
    if not (left or right or top or bottom):
        return image
    return crop(image, left, top, image.width - left - right, image.height - top - bottom)


def center_crop(image: Image, ratio: float) -> Image:
    """Maior recorte central com a proporção (largura/altura) dada."""
    if image.width / image.height > ratio:
        width = max(1, round(image.height * ratio))
        return crop(image, (image.width - width) // 2, 0, width, image.height)
    height = max(1, round(image.width / ratio))
    return crop(image, 0, (image.height - height) // 2, image.width, height)


def box_average(image: Image, cols: int, rows: int) -> bytes:
    """Reduz para `cols`x`rows` pela média de cada região (cada célula pega ≥ 1 pixel)."""
    out = bytearray()
    for cy in range(rows):
        y0 = cy * image.height // rows
        y1 = max(y0 + 1, (cy + 1) * image.height // rows)
        for cx in range(cols):
            x0 = cx * image.width // cols
            x1 = max(x0 + 1, (cx + 1) * image.width // cols)
            total = [0, 0, 0]
            count = 0
            for y in range(y0, min(y1, image.height)):
                for x in range(x0, min(x1, image.width)):
                    r, g, b = image.pixel(x, y)
                    total[0] += r
                    total[1] += g
                    total[2] += b
                    count += 1
            out += bytes(round(channel / count) for channel in total)
    return bytes(out)


def build_cover(image: Image, *, square_only: bool = False) -> CoverGrids:
    """Grades da imagem. `square_only`: o painel também é o recorte quadrado (escolhas do
    Trocar capa, cuja prévia é quadrada)."""
    trimmed = trim_black(image)
    square = center_crop(trimmed, 1.0)
    icon = box_average(square, ICON_SIZE, ICON_SIZE)
    if not square_only and trimmed.width / trimmed.height >= WIDE_RATIO:
        cols, rows = PANEL_WIDE
        panel = box_average(center_crop(trimmed, cols / rows), cols, rows)
    else:
        cols, rows = PANEL_SQUARE
        panel = box_average(square, cols, rows)
    return CoverGrids(icon=icon, panel=panel, panel_cols=cols, panel_rows=rows)


def image_from_raw(raw: bytes, width: int) -> Image:
    """Lê a saída `rawvideo rgb24` do ffmpeg, cuja altura sai do tamanho."""
    row = width * 3
    if width <= 0 or len(raw) < row or len(raw) % row:
        raise AppError("cover_failed", "Não deu para ler a capa do vídeo.")
    return Image(width, len(raw) // row, raw)


# --- com ffmpeg e disco ----------------------------------------------------------


def decode_thumbnail(ffmpeg: Ffmpeg, src: Path, *, ctx: Attachable | None = None) -> Image:
    return image_from_raw(ffmpeg.decode_image(src, DECODE_WIDTH, ctx=ctx), DECODE_WIDTH)


def grids_from_file(
    ffmpeg: Ffmpeg, src: Path, *, ctx: Attachable | None = None, square_only: bool = False
) -> CoverGrids:
    """Grades de uma imagem no disco. Levanta `AppError` se ela não der para ler."""
    return build_cover(decode_thumbnail(ffmpeg, src, ctx=ctx), square_only=square_only)


def grids_from_bytes(
    ffmpeg: Ffmpeg, data: bytes, *, ctx: Attachable | None = None, square_only: bool = False
) -> CoverGrids:
    """Grades de uma imagem em memória (capa do álbum, quadro do vídeo, upload)."""
    with tempfile.TemporaryDirectory(prefix="stemma-cover-") as tmp:
        src = Path(tmp) / "image"
        src.write_bytes(data)
        return grids_from_file(ffmpeg, src, ctx=ctx, square_only=square_only)


def _write(storage: Storage, rel: str, text: str) -> None:
    path = storage.resolve(rel)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(text, encoding="utf-8")
    tmp.replace(path)


@dataclass(frozen=True)
class AutoCover:
    """A capa automática guardada em `cover.auto.json`, com a origem e o nº (se gerada)."""

    grids: CoverGrids
    source: CoverSource
    seed: int | None


def write_cover(
    storage: Storage,
    session_id: uuid.UUID,
    grids: CoverGrids,
    *,
    auto: CoverSource | None,
    seed: int | None = None,
) -> str:
    """Grava o painel (`cover.json`) e, se for a capa automática (`auto` = a origem), também
    `cover.auto.json`, para "Voltar para a automática" sem rede. Devolve o ícone em base64
    (`sessions.cover`)."""
    _write(storage, Storage.cover_panel(session_id), grids.panel_json())
    if auto is not None:
        save_auto(storage, session_id, AutoCover(grids, auto, seed))
    return grids.icon_b64


def save_auto(storage: Storage, session_id: uuid.UUID, cover: AutoCover) -> None:
    data = json.loads(cover.grids.to_json()) | {"source": cover.source.value, "seed": cover.seed}
    _write(storage, Storage.cover_auto(session_id), json.dumps(data))


def read_auto(storage: Storage, session_id: uuid.UUID) -> AutoCover | None:
    path = storage.resolve(Storage.cover_auto(session_id))
    try:
        text = path.read_text(encoding="utf-8")
        data = json.loads(text)
        seed = data.get("seed")
        return AutoCover(
            CoverGrids.from_json(text),
            CoverSource(data["source"]),
            int(seed) if seed is not None else None,
        )
    except (OSError, ValueError, KeyError, TypeError):
        return None


def read_current(storage: Storage, session_id: uuid.UUID, icon_b64: str) -> CoverGrids | None:
    """A capa atual (ícone do banco + `cover.json`) como grades."""
    try:
        panel = json.loads(storage.resolve(Storage.cover_panel(session_id)).read_text("utf-8"))
        return CoverGrids.from_json(json.dumps({"icon": icon_b64, "panel": panel}))
    except (OSError, ValueError, KeyError, TypeError):
        return None


def save_grids(storage: Storage, rel: str, grids: CoverGrids) -> None:
    _write(storage, rel, grids.to_json())


def read_grids(storage: Storage, rel: str) -> CoverGrids | None:
    """Grades guardadas em `rel`; `None` se não existem ou estão estragadas."""
    path = storage.resolve(rel)
    try:
        return CoverGrids.from_json(path.read_text(encoding="utf-8"))
    except (OSError, ValueError, KeyError, TypeError):
        return None


def save_cover(
    storage: Storage,
    ffmpeg: Ffmpeg,
    session_id: uuid.UUID,
    thumbnail: Path,
    *,
    ctx: Attachable | None = None,
) -> str:
    """Capa automática da thumb: grava o painel e a cópia automática e devolve o ícone em
    base64 (vai para `sessions.cover`). Levanta `AppError` se a imagem não der para ler."""
    grids = grids_from_file(ffmpeg, thumbnail, ctx=ctx)
    return write_cover(storage, session_id, grids, auto=CoverSource.THUMB)
