"""Quadros do vídeo e conferência da imagem do aparelho (ADR 0025), sem rede."""

import pytest

from app.pipeline.frames import VideoFrames, youtube_video_id
from app.services.covers import is_supported_image


@pytest.mark.parametrize(
    ("url", "video_id"),
    [
        ("https://www.youtube.com/watch?v=dQw4w9WgXcQ", "dQw4w9WgXcQ"),
        ("https://youtube.com/watch?v=dQw4w9WgXcQ&t=30", "dQw4w9WgXcQ"),
        ("https://youtu.be/dQw4w9WgXcQ?si=x", "dQw4w9WgXcQ"),
        ("https://m.youtube.com/shorts/dQw4w9WgXcQ", "dQw4w9WgXcQ"),
        ("https://music.youtube.com/watch?v=dQw4w9WgXcQ", "dQw4w9WgXcQ"),
        ("https://vimeo.com/123", None),
        ("https://notyoutube.com/watch?v=dQw4w9WgXcQ", None),
        ("https://www.youtube.com/watch?v=curto", None),
        ("não é link", None),
    ],
)
def test_id_do_video(url: str, video_id: str | None) -> None:
    assert youtube_video_id(url) == video_id


def test_quadro_pede_o_hq_do_youtube() -> None:
    urls: list[str] = []

    def fetch(url: str, timeout: float) -> bytes:
        urls.append(url)
        return b"jpg"

    frames = VideoFrames(fetch=fetch)

    assert frames.frame("https://youtu.be/dQw4w9WgXcQ", "2") == b"jpg"
    assert urls == ["https://i.ytimg.com/vi/dQw4w9WgXcQ/hq2.jpg"]
    assert frames.frame("https://youtu.be/dQw4w9WgXcQ", "4") is None
    assert frames.frame("https://vimeo.com/1", "1") is None


def test_quadro_que_falha_nao_levanta() -> None:
    def fetch(url: str, timeout: float) -> bytes:
        raise TimeoutError

    assert VideoFrames(fetch=fetch).frame("https://youtu.be/dQw4w9WgXcQ", "1") is None


@pytest.mark.parametrize(
    ("data", "ok"),
    [
        (b"\xff\xd8\xff\xe0rest", True),
        (b"\x89PNG\r\n\x1a\nrest", True),
        (b"RIFF\x00\x00\x00\x00WEBPVP8 ", True),
        (b"GIF89a", False),
        (b"<svg xmlns=", False),
        (b"", False),
    ],
)
def test_tipos_de_imagem_aceitos(data: bytes, ok: bool) -> None:
    assert is_supported_image(data) is ok
