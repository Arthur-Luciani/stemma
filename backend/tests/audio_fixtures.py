"""Áudio sintético para os testes (gerado com o ffmpeg do sistema)."""

import array
import shutil
import subprocess
from pathlib import Path

import pytest

FFMPEG = shutil.which("ffmpeg")
FFPROBE = shutil.which("ffprobe")
needs_ffmpeg = pytest.mark.skipif(
    FFMPEG is None or FFPROBE is None, reason="ffmpeg/ffprobe não instalado"
)


def sine_wav(
    path: Path,
    *,
    seconds: float = 2.0,
    freq: int = 440,
    volume: float = 0.5,
    channels: int = 2,
) -> Path:
    """Seno com a amplitude de pico dada (0–1), estéreo por padrão."""
    assert FFMPEG is not None
    path.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [
            FFMPEG,
            "-hide_banner",
            "-loglevel",
            "error",
            "-f",
            "lavfi",
            "-i",
            f"sine=frequency={freq}:sample_rate=44100:duration={seconds}",
            # O `sine` do lavfi sai com pico 1/8; o `pan` duplica sem a atenuação do `-ac 2`.
            "-af",
            f"volume={volume * 8:.4f}" + (",pan=stereo|c0=c0|c1=c0" if channels == 2 else ""),
            "-y",
            str(path),
        ],
        check=True,
    )
    return path


def onset_wav(path: Path, *, at_s: float = 0.5, seconds: float = 2.0) -> Path:
    """Silêncio até `at_s` e um seno de pico 0,5 depois: o ataque marca o alinhamento."""
    assert FFMPEG is not None
    path.parent.mkdir(parents=True, exist_ok=True)
    delay_ms = round(at_s * 1000)
    subprocess.run(
        [
            FFMPEG,
            "-hide_banner",
            "-loglevel",
            "error",
            "-f",
            "lavfi",
            "-i",
            f"sine=frequency=440:sample_rate=44100:duration={seconds - at_s}",
            "-af",
            f"volume=4,adelay={delay_ms},pan=stereo|c0=c0|c1=c0",
            "-y",
            str(path),
        ],
        check=True,
    )
    return path


def legacy_mp3(src: Path, dst: Path) -> Path:
    """Stem como era antes da #167: MP3 320k do `libmp3lame`."""
    assert FFMPEG is not None
    dst.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [
            FFMPEG,
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(src),
            "-c:a",
            "libmp3lame",
            "-b:a",
            "320k",
            "-y",
            str(dst),
        ],
        check=True,
    )
    return dst


def decode(path: Path, *, sample_rate: int = 44100) -> tuple[array.array[int], array.array[int]]:
    """Canais esquerdo e direito em s16, decodificados pelo ffmpeg na taxa dada."""
    assert FFMPEG is not None
    raw = subprocess.run(
        [
            FFMPEG,
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(path),
            "-ac",
            "2",
            "-ar",
            str(sample_rate),
            "-f",
            "s16le",
            "-",
        ],
        check=True,
        capture_output=True,
    ).stdout
    samples = array.array("h")
    samples.frombytes(raw[: len(raw) - len(raw) % 4])
    return samples[0::2], samples[1::2]


def onset_s(path: Path, *, threshold: float = 0.1) -> float:
    """Instante (s) da primeira amostra acima de `threshold` (0–1) no canal esquerdo."""
    left, _ = decode(path)
    limit = threshold * 32768
    first = next(i for i, value in enumerate(left) if abs(value) > limit)
    return first / 44100


def _probe(path: Path, entries: str) -> list[str]:
    assert FFPROBE is not None
    out = subprocess.run(
        [
            FFPROBE,
            "-v",
            "error",
            "-select_streams",
            "a:0",
            "-show_entries",
            entries,
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(path),
        ],
        check=True,
        capture_output=True,
        text=True,
    ).stdout
    return out.split()


def probe(path: Path) -> tuple[str, str]:
    """(codec do áudio, contêiner) segundo o ffprobe, ex. `("opus", "matroska,webm")`."""
    codec, container = _probe(path, "stream=codec_name:format=format_name")
    return codec, container


def sample_rate(path: Path) -> int:
    return int(_probe(path, "stream=sample_rate")[0])


def channel_peaks(path: Path) -> tuple[float, float]:
    """Pico absoluto (0–1) dos canais esquerdo e direito."""
    assert FFMPEG is not None
    raw = subprocess.run(
        [FFMPEG, "-hide_banner", "-loglevel", "error", "-i", str(path), "-f", "s16le", "-"],
        check=True,
        capture_output=True,
    ).stdout
    samples = array.array("h")
    samples.frombytes(raw[: len(raw) - len(raw) % 4])
    left, right = samples[0::2], samples[1::2]
    return max(map(abs, left)) / 32768, max(map(abs, right)) / 32768


def color_png(path: Path, *, color: str = "0x2F86C9", size: str = "320x180") -> Path:
    """Imagem de uma cor só (thumb sintética para a capa em LED)."""
    assert FFMPEG is not None
    path.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [
            FFMPEG,
            "-hide_banner",
            "-loglevel",
            "error",
            "-f",
            "lavfi",
            "-i",
            f"color=c={color}:s={size}",
            "-frames:v",
            "1",
            "-y",
            str(path),
        ],
        check=True,
    )
    return path
