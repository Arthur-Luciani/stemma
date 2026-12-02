"""Pipeline falso (`STEMMA_FAKE_PIPELINE=1`): simula download e separação com progresso,
sem yt-dlp/Demucs. Serve para desenvolver o frontend e para testes.

Título com `[falha]` faz o job falhar no meio da separação. A prévia de 30 s (#79) é um tom
gerado pelo ffmpeg depois de uma espera de "download"; link com `falha` faz a prévia falhar.
"""

import base64
import colorsys
import time
import zlib
from pathlib import Path

from app.domain.enums import CoverSource, SessionState
from app.domain.errors import AppError
from app.pipeline.download import PREVIEW_STEM
from app.pipeline.proc import Attachable, BinaryNotFoundError, run_process
from app.pipeline.queue import JobCancelledError, JobContext

FAIL_MARKER = "[falha]"
TICK_S = 0.2
# Fração do tempo total gasta em cada etapa.
_STAGES = ((SessionState.DOWNLOADING, 0.3), (SessionState.SEPARATING, 0.7))


class FakeProcessHandler:
    def __init__(self, total_seconds: float, tick_s: float = TICK_S) -> None:
        self.total_seconds = total_seconds
        self.tick_s = tick_s

    def run(self, ctx: JobContext) -> None:
        fail = FAIL_MARKER in ctx.session.title.casefold()
        for stage, share in _STAGES:
            ctx.set_stage(stage)
            steps = max(1, round(self.total_seconds * share / self.tick_s))
            for step in range(1, steps + 1):
                ctx.sleep(self.total_seconds * share / steps)
                if fail and stage is SessionState.SEPARATING and step * 2 >= steps:
                    raise AppError("fake_failure", "Falha simulada pelo pipeline falso.")
                ctx.progress(100 * step / steps)
            if stage is SessionState.DOWNLOADING and not ctx.session.cover_manual:
                cover = fake_cover(ctx.session.title)
                ctx.save(session={"cover": cover, "cover_source": CoverSource.THUMB})


def fake_cover(title: str, size: int = 16) -> str:
    """Ícone de capa (ADR 0021) inventado a partir do título: duas cores em diagonal, sempre
    as mesmas para o mesmo título."""
    hue = zlib.crc32(title.encode("utf-8")) % 360 / 360
    out = bytearray()
    for y in range(size):
        for x in range(size):
            t = (x + y) / (2 * size - 2)
            h = (hue + 0.35 * t) % 1.0
            light = 0.25 + 0.45 * (1 - abs(2 * t - 1))
            out += bytes(round(c * 255) for c in colorsys.hls_to_rgb(h, light, 0.7))
    return base64.b64encode(bytes(out)).decode("ascii")


class FakePreviewDownloader:
    """Prévia (#79) sem yt-dlp: espera como um download e grava um tom de 30 s com o ffmpeg."""

    def __init__(self, ffmpeg_bin: str, wait_s: float = 2.5) -> None:
        self.ffmpeg_bin = ffmpeg_bin
        self.wait_s = wait_s

    def download_preview(
        self, url: str, dest_dir: Path, *, seconds: int, timeout: float, ctx: Attachable
    ) -> Path:
        deadline = time.monotonic() + self.wait_s
        while time.monotonic() < deadline:
            if ctx.cancelled:
                raise JobCancelledError
            time.sleep(0.05)
        if "falha" in url.casefold():
            raise AppError("preview_failed", "Falha simulada da prévia.", 502)
        dest_dir.mkdir(parents=True, exist_ok=True)
        dest = dest_dir / f"{PREVIEW_STEM}.m4a"
        hz = 220 + zlib.crc32(url.encode("utf-8")) % 440
        try:
            result = run_process(
                [
                    self.ffmpeg_bin,
                    "-hide_banner",
                    "-y",
                    "-f",
                    "lavfi",
                    "-i",
                    f"sine=frequency={hz}:duration={seconds}",
                    "-c:a",
                    "aac",
                    str(dest),
                ],
                timeout=timeout,
                ctx=ctx,
            )
        except BinaryNotFoundError as exc:
            raise AppError("preview_failed", "O ffmpeg não foi encontrado.", 500) from exc
        if not result.ok:
            raise AppError("preview_failed", "O ffmpeg não gerou a prévia falsa.", 500)
        return dest
