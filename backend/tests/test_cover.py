"""Capa em LED (ADR 0021): corte das faixas pretas e geração das grades."""

import base64
import json
import subprocess
import uuid
from pathlib import Path

import pytest

from app.domain.errors import AppError
from app.pipeline.audio import Ffmpeg
from app.pipeline.cover import (
    ICON_SIZE,
    Image,
    box_average,
    build_cover,
    center_crop,
    image_from_raw,
    save_cover,
    trim_black,
)
from app.storage import Storage
from tests.audio_fixtures import FFMPEG, needs_ffmpeg

RED = (200, 30, 40)
BLUE = (20, 60, 200)
BLACK = (0, 0, 0)
NEAR_BLACK = (8, 10, 6)  # ruído de JPEG numa faixa "preta"


def solid(width: int, height: int, color: tuple[int, int, int]) -> Image:
    return Image(width, height, bytes(color) * width * height)


def with_bars(
    inner: Image,
    *,
    left: int = 0,
    right: int = 0,
    top: int = 0,
    bottom: int = 0,
    color: tuple[int, int, int] = BLACK,
) -> Image:
    width = inner.width + left + right
    rows = [bytes(color) * width] * top
    for y in range(inner.height):
        line = inner.rgb[y * inner.width * 3 : (y + 1) * inner.width * 3]
        rows.append(bytes(color) * left + line + bytes(color) * right)
    rows += [bytes(color) * width] * bottom
    return Image(width, inner.height + top + bottom, b"".join(rows))


def colors(grid: bytes) -> set[tuple[int, int, int]]:
    return {(grid[i], grid[i + 1], grid[i + 2]) for i in range(0, len(grid), 3)}


# --- corte ------------------------------------------------------------------------


def test_corta_faixas_laterais_do_video_topic() -> None:
    # Thumb 16:9 com a capa quadrada no meio (192x108 → capa de 108).
    image = with_bars(solid(108, 108, RED), left=42, right=42, color=NEAR_BLACK)

    trimmed = trim_black(image)

    assert (trimmed.width, trimmed.height) == (108, 108)
    assert colors(trimmed.rgb) == {RED}


def test_corta_faixas_de_cima_e_de_baixo_do_hqdefault() -> None:
    # hqdefault 4:3 de um vídeo 16:9: faixas em cima e embaixo.
    image = with_bars(solid(192, 108, BLUE), top=18, bottom=18)

    trimmed = trim_black(image)

    assert (trimmed.width, trimmed.height) == (192, 108)


def test_corta_os_quatro_lados() -> None:
    image = with_bars(solid(100, 80, RED), left=20, right=21, top=10, bottom=10)

    trimmed = trim_black(image)

    assert (trimmed.width, trimmed.height) == (100, 80)


def test_imagem_toda_preta_nao_zera() -> None:
    image = solid(64, 36, BLACK)

    trimmed = trim_black(image)

    assert (trimmed.width, trimmed.height) == (64, 36)


def test_capa_escura_com_desenho_fora_do_centro_nao_perde_o_fundo() -> None:
    # Fundo preto só à esquerda (o desenho encosta na direita): não é faixa de vídeo.
    image = with_bars(solid(80, 80, RED), left=40)

    trimmed = trim_black(image)

    assert (trimmed.width, trimmed.height) == (120, 80)


def test_borda_fina_do_jpeg_nao_conta_como_faixa() -> None:
    image = with_bars(solid(190, 108, RED), left=1, right=1)

    assert trim_black(image).width == 192


def test_faixa_quase_cheia_com_um_pixel_claro_ainda_e_faixa() -> None:
    # 1 pixel claro em 108 (< 5%) não impede o corte.
    inner = solid(108, 108, RED)
    image = with_bars(inner, left=42, right=42)
    rgb = bytearray(image.rgb)
    rgb[(50 * image.width + 3) * 3 : (50 * image.width + 3) * 3 + 3] = bytes((255, 255, 255))

    trimmed = trim_black(Image(image.width, image.height, bytes(rgb)))

    assert trimmed.width == 108


# --- recorte e média ------------------------------------------------------------------


def test_recorte_quadrado_central() -> None:
    image = with_bars(solid(10, 10, RED), left=5, right=5, color=BLUE)

    square = center_crop(image, 1.0)

    assert (square.width, square.height) == (10, 10)
    assert colors(square.rgb) == {RED}


def test_media_por_regiao() -> None:
    # Metade de cima vermelha, de baixo azul: 2x2 → duas linhas de cores puras.
    top = solid(4, 2, RED)
    bottom = solid(4, 2, BLUE)
    image = Image(4, 4, top.rgb + bottom.rgb)

    grid = box_average(image, 2, 2)

    assert grid == bytes(RED) * 2 + bytes(BLUE) * 2


def test_media_mistura_as_cores_da_regiao() -> None:
    image = Image(2, 1, bytes((0, 0, 0)) + bytes((255, 101, 51)))

    assert box_average(image, 1, 1) == bytes((128, 50, 26))


# --- grades -----------------------------------------------------------------------


def test_icone_16x16_sem_as_faixas() -> None:
    image = with_bars(solid(108, 108, RED), left=42, right=42)

    cover = build_cover(image)

    assert len(cover.icon) == ICON_SIZE * ICON_SIZE * 3
    assert colors(cover.icon) == {RED}
    assert (cover.panel_cols, cover.panel_rows) == (48, 48)
    assert len(cover.panel) == 48 * 48 * 3


def test_thumb_larga_ganha_painel_60x34() -> None:
    cover = build_cover(solid(192, 108, BLUE))

    assert (cover.panel_cols, cover.panel_rows) == (60, 34)
    assert len(cover.panel) == 60 * 34 * 3
    assert len(cover.icon) == ICON_SIZE * ICON_SIZE * 3


def test_thumb_4_3_ganha_painel_quadrado() -> None:
    cover = build_cover(solid(192, 144, BLUE))

    assert (cover.panel_cols, cover.panel_rows) == (48, 48)


def test_painel_em_json_com_base64() -> None:
    cover = build_cover(solid(32, 32, RED))

    data = json.loads(cover.panel_json())

    assert (data["cols"], data["rows"]) == (48, 48)
    assert base64.b64decode(data["rgb"]) == cover.panel
    assert base64.b64decode(cover.icon_b64) == cover.icon


def test_saida_crua_do_ffmpeg() -> None:
    image = image_from_raw(bytes(RED) * 6, 3)

    assert (image.width, image.height) == (3, 2)
    with pytest.raises(AppError):
        image_from_raw(b"", 3)
    with pytest.raises(AppError):
        image_from_raw(bytes(10), 3)


# --- de ponta a ponta, com ffmpeg ---------------------------------------------------


def _topic_thumb(path: Path) -> Path:
    """PNG 1280x720: capa vermelha de 720x720 no meio e faixas pretas nas laterais."""
    assert FFMPEG is not None
    subprocess.run(
        [
            FFMPEG,
            "-hide_banner",
            "-loglevel",
            "error",
            "-f",
            "lavfi",
            "-i",
            "color=c=0xC81E28:s=720x720",
            "-frames:v",
            "1",
            "-vf",
            "pad=1280:720:280:0:black",
            "-y",
            str(path),
        ],
        check=True,
    )
    return path


@needs_ffmpeg
def test_thumb_real_vira_icone_e_painel(tmp_path: Path) -> None:
    storage = Storage(tmp_path / "data")
    session_id = uuid.uuid4()
    thumb = _topic_thumb(tmp_path / "cover.png")

    icon = save_cover(storage, Ffmpeg(FFMPEG or "ffmpeg", timeout=30), session_id, thumb)

    grid = base64.b64decode(icon)
    assert len(grid) == ICON_SIZE * ICON_SIZE * 3
    # Sem as faixas, todo LED fica perto do vermelho da capa (nenhum apagado).
    for r, g, b in colors(grid):
        assert r > 150 and g < 70 and b < 80
    panel = json.loads(storage.resolve(Storage.cover_panel(session_id)).read_text())
    assert (panel["cols"], panel["rows"]) == (48, 48)


@needs_ffmpeg
def test_arquivo_que_nao_e_imagem_levanta_apperror(tmp_path: Path) -> None:
    bad = tmp_path / "cover.jpg"
    bad.write_bytes(b"isto nao e uma imagem")

    with pytest.raises(AppError):
        save_cover(
            Storage(tmp_path / "data"),
            Ffmpeg(FFMPEG or "ffmpeg", timeout=30),
            uuid.uuid4(),
            bad,
        )
