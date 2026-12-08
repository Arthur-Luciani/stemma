"""Pipeline falso (`STEMMA_FAKE_PIPELINE=1`): simula download e separação com progresso,
sem yt-dlp nem separador. Serve para desenvolver o frontend e para testes.

Título com `[falha]` faz o job falhar no meio da separação. A prévia de 30 s (#79) é um tom
gerado pelo ffmpeg depois de uma espera de "download"; link com `falha` faz a prévia falhar.

Como o real, grava os peaks do áudio baixado em `raw/source.peaks.json` (ADR 0026), que somem
no fim do job, e conta os `stems_done` nos últimos ~8% da separação.
"""

import base64
import colorsys
import json
import math
import random
import shutil
import time
import zlib
from pathlib import Path

from app.domain.enums import STEMS, CoverSource, SessionState
from app.domain.errors import AppError
from app.pipeline.audio import PEAKS_POINTS, Peaks
from app.pipeline.download import PREVIEW_STEM
from app.pipeline.handlers import SEPARATION_SHARE, STEM_FILES_SHARE
from app.pipeline.proc import Attachable, BinaryNotFoundError, run_process
from app.pipeline.queue import JobCancelledError, JobContext
from app.storage import Storage

FAIL_MARKER = "[falha]"
TICK_S = 0.2
# Fração do tempo total gasta em cada etapa.
_STAGES = ((SessionState.DOWNLOADING, 0.3), (SessionState.SEPARATING, 0.7))
# Duração da "música" quando a sessão não traz uma (só para os peaks de origem).
_FAKE_DURATION_S = 200.0


class FakeProcessHandler:
    def __init__(
        self, total_seconds: float, tick_s: float = TICK_S, storage: Storage | None = None
    ) -> None:
        self.total_seconds = total_seconds
        self.tick_s = tick_s
        self.storage = storage

    def run(self, ctx: JobContext) -> None:
        fail = FAIL_MARKER in ctx.session.title.casefold()
        self._remove_raw(ctx)
        try:
            for stage, share in _STAGES:
                ctx.set_stage(stage)
                self._run_stage(ctx, stage, share, fail=fail)
                if stage is SessionState.DOWNLOADING:
                    self._save_source_peaks(ctx)
                    if not ctx.session.cover_manual:
                        cover = fake_cover(ctx.session.title)
                        ctx.save(session={"cover": cover, "cover_source": CoverSource.THUMB})
        finally:
            self._remove_raw(ctx)

    def _run_stage(self, ctx: JobContext, stage: SessionState, share: float, *, fail: bool) -> None:
        steps = max(1, round(self.total_seconds * share / self.tick_s))
        done = 0
        for step in range(1, steps + 1):
            ctx.sleep(self.total_seconds * share / steps)
            if fail and stage is SessionState.SEPARATING and step * 2 >= steps:
                raise AppError("fake_failure", "Falha simulada pelo pipeline falso.")
            percent = 100 * step / steps
            if stage is SessionState.SEPARATING:
                written = fake_stems_done(percent)
                if written != done:
                    done = written
                    ctx.progress(percent, stems_done=done)
                    continue
            ctx.progress(percent)

    def _save_source_peaks(self, ctx: JobContext) -> None:
        if self.storage is None:
            return
        duration = ctx.session.duration_s or _FAKE_DURATION_S
        peaks = fake_peaks(ctx.session.title, duration)
        path = self.storage.resolve(Storage.source_peaks(ctx.session.id))
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_name(f"{path.name}.tmp")
        tmp.write_text(json.dumps(peaks.to_json()), encoding="utf-8")
        tmp.replace(path)

    def _remove_raw(self, ctx: JobContext) -> None:
        if self.storage is not None:
            shutil.rmtree(self.storage.resolve(Storage.raw_dir(ctx.session.id)), ignore_errors=True)


def fake_stems_done(percent: float) -> int:
    """Stems "gravados" nos últimos ~8% da separação: 0 até 90%, +1 a cada 2 pontos, até 4."""
    per_stem = STEM_FILES_SHARE / len(STEMS)
    return min(len(STEMS), max(0, int((percent - SEPARATION_SHARE) // per_stem)))


def fake_peaks(title: str, duration_s: float, points: int = PEAKS_POINTS) -> Peaks:
    """Peaks de origem inventados a partir do título: sempre os mesmos para o mesmo título.
    Intro calma, versos médios e refrões fortes, com ruído."""
    rng = random.Random(zlib.crc32(title.encode("utf-8")))
    phase = rng.random() * math.tau
    values: list[float] = []
    for i in range(points):
        t = i / points
        section = 0.55 + 0.35 * math.sin(math.tau * 4 * t + phase)
        intro = min(1.0, 0.35 + 3 * t)
        outro = min(1.0, 0.2 + 4 * (1 - t))
        value = section * intro * outro * (0.75 + 0.25 * rng.random())
        values.append(round(min(max(value, 0.02), 1.0), 3))
    return Peaks(round(duration_s, 3), values)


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
