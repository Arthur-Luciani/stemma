"""Pipeline falso (`STEMMA_FAKE_PIPELINE=1`): simula download e separação com progresso,
sem yt-dlp nem separador. Serve para desenvolver o frontend e para testes.

Título com `[falha]` faz o job falhar no meio da separação. A prévia de 30 s (#79) é um tom
gerado pelo ffmpeg depois de uma espera de "download"; link com `falha` faz a prévia falhar.
A busca (Descobrir) responde resultados fixos tirados do texto, sem rede.

Como o real, grava os peaks do áudio baixado em `raw/source.peaks.json` (ADR 0026), que somem
no fim do job, e conta os `stems_done` nos últimos ~8% da separação. Com o ffmpeg, grava os 4
stems de verdade (tons curtos, um por stem) pelo mesmo caminho do real (Opus em WebM + peaks),
para o mixer tocar e o export mixar (smoke E2E, #38).
"""

import base64
import colorsys
import json
import math
import random
import shutil
import time
import uuid
import zlib
from collections.abc import Sequence
from pathlib import Path

from app.domain.enums import STEMS, CoverSource, SessionState, Stem
from app.domain.errors import AppError
from app.domain.text import guess_identity
from app.domain.video_kind import guess_video_kind
from app.pipeline.audio import PEAKS_POINTS, STEM_AUDIO_EXT, Ffmpeg, Peaks
from app.pipeline.download import PREVIEW_STEM, SearchResult, looks_like_url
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
# Stems gravados: tons curtos, uma frequência por stem (Hz), para dar para distinguir de ouvido.
FAKE_STEM_SECONDS = 12
_STEM_HZ = {Stem.VOCALS: 440, Stem.DRUMS: 110, Stem.BASS: 55, Stem.OTHER: 660}
# Loudness fixa dos stems falsos (o real mede o áudio baixado).
_FAKE_METRICS = {"lufs": -14.0, "true_peak_db": -1.0}


class FakeProcessHandler:
    def __init__(
        self,
        total_seconds: float,
        tick_s: float = TICK_S,
        storage: Storage | None = None,
        ffmpeg: Ffmpeg | None = None,
    ) -> None:
        self.total_seconds = total_seconds
        self.tick_s = tick_s
        self.storage = storage
        # Sem storage ou sem ffmpeg, a sessão fica "Pronta" sem stems (testes da fila).
        self.ffmpeg = ffmpeg

    def run(self, ctx: JobContext) -> None:
        fail = FAIL_MARKER in ctx.session.title.casefold()
        self._remove_dir(ctx, Storage.raw_dir(ctx.session.id))
        if self._writes_stems:
            # Reprocessar começa do zero, como no real.
            self._remove_dir(ctx, Storage.stems_dir(ctx.session.id))
            ctx.save(session={"stems": None, "metrics": None})
        try:
            for stage, share in _STAGES:
                ctx.set_stage(stage)
                self._run_stage(ctx, stage, share, fail=fail)
                if stage is SessionState.DOWNLOADING:
                    self._save_source_peaks(ctx)
                    if not ctx.session.cover_manual:
                        cover = fake_cover(ctx.session.title)
                        ctx.save(session={"cover": cover, "cover_source": CoverSource.THUMB})
            if self._writes_stems:
                self._save_stems(ctx)
        except BaseException:
            # Falhou ou foi cancelado: stems pela metade não ficam no disco.
            self._remove_dir(ctx, Storage.stems_dir(ctx.session.id))
            raise
        finally:
            self._remove_dir(ctx, Storage.raw_dir(ctx.session.id))
            self._remove_dir(ctx, Storage.work_dir(ctx.session.id))

    @property
    def _writes_stems(self) -> bool:
        return self.storage is not None and self.ffmpeg is not None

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

    def _save_stems(self, ctx: JobContext) -> None:
        """Os 4 stems como tons de `FAKE_STEM_SECONDS`, gravados como o real grava: WAV → Opus
        em WebM + peaks, e a sessão com `stems`, `metrics` e `duration_s`."""
        assert self.storage is not None and self.ffmpeg is not None
        session_id = ctx.session.id
        work = self.storage.resolve(Storage.work_dir(session_id))
        work.mkdir(parents=True, exist_ok=True)
        stems: dict[str, str] = {}
        duration = 0.0
        for stem in STEMS:
            wav = work / f"{stem.value}.wav"
            write_tone(self.ffmpeg, wav, _STEM_HZ[stem], FAKE_STEM_SECONDS, ctx=ctx)
            audio_rel = Storage.stem_audio(session_id, stem.value, STEM_AUDIO_EXT)
            self.ffmpeg.encode_stem(wav, self.storage.resolve(audio_rel), ctx=ctx)
            peaks = self.ffmpeg.compute_peaks(wav, ctx=ctx)
            peaks_path = self.storage.resolve(Storage.stem_peaks(session_id, stem.value))
            peaks_path.write_text(json.dumps(peaks.to_json()), encoding="utf-8")
            duration = max(duration, peaks.duration_s)
            stems[stem.value] = audio_rel
        ctx.save(session={"stems": stems, "metrics": dict(_FAKE_METRICS), "duration_s": duration})

    def _remove_dir(self, ctx: JobContext, rel: str) -> None:
        if self.storage is not None:
            shutil.rmtree(self.storage.resolve(rel), ignore_errors=True)


def write_tone(
    ffmpeg: Ffmpeg, dst: Path, hz: int, seconds: float, *, ctx: Attachable | None = None
) -> None:
    """Um tom senoidal estéreo em WAV, gerado pelo ffmpeg (`lavfi`)."""
    _write_lavfi(ffmpeg, dst, f"sine=frequency={hz}:duration={seconds}", ctx=ctx)


def write_silence(
    ffmpeg: Ffmpeg, dst: Path, seconds: float, *, ctx: Attachable | None = None
) -> None:
    """Silêncio em WAV com a duração dada: o áudio dos stems da demo (`app.cli demo-seed`), que
    mostram as ondas da carga sem guardar o áudio de ninguém no repositório. Taxa baixa: o
    Opus reamostra, e o WAV de uma música longa fica pequeno."""
    _write_lavfi(ffmpeg, dst, f"anullsrc=sample_rate=8000:d={seconds}", ctx=ctx)


def _write_lavfi(ffmpeg: Ffmpeg, dst: Path, source: str, *, ctx: Attachable | None) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    try:
        result = run_process(
            [
                ffmpeg.binary,
                "-hide_banner",
                "-y",
                "-f",
                "lavfi",
                "-i",
                source,
                "-ac",
                "2",
                "-c:a",
                "pcm_s16le",
                str(dst),
            ],
            timeout=ffmpeg.timeout,
            ctx=ctx,
        )
    except BinaryNotFoundError as exc:
        raise AppError(
            "ffmpeg_missing", "FFmpeg não encontrado. Confira o FFMPEG_BIN.", 500
        ) from exc
    if not result.ok:
        raise AppError("ffmpeg_failed", "O ffmpeg não gerou o áudio sintético.", 500)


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


class FakeSearchClient:
    """Busca do Descobrir sem yt-dlp nem rede: três versões fixas do texto buscado (álbum,
    clipe e ao vivo), sempre as mesmas para o mesmo texto. Link vira um resultado só.

    Com `canned` (os resultados da demo, `DEMO_FIXTURE`), devolve sempre esses, em ordem.
    """

    def __init__(self, canned: Sequence[SearchResult] = ()) -> None:
        self.canned = list(canned)

    def search(self, query: str, limit: int = 3) -> list[SearchResult]:
        if self.canned:
            return self.canned[:limit]
        text = query.strip()
        if looks_like_url(text):
            return [_fake_result("Vídeo falso", None, text)][:limit]
        titles = (
            (f"{text} (Official Audio)", "Canal Falso - Topic"),
            (f"{text} (Official Video)", "Canal Falso"),
            (f"{text} (Ao Vivo)", "Canal Falso"),
        )
        return [_fake_result(title, channel) for title, channel in titles][:limit]


def _fake_result(source_title: str, channel: str | None, url: str | None = None) -> SearchResult:
    video_id = f"fake{zlib.crc32(source_title.encode('utf-8')):08x}"
    artist, title = guess_identity(source_title, channel)
    return SearchResult(
        source_url=url or f"https://www.youtube.com/watch?v={video_id}",
        source_title=source_title,
        source_channel=channel,
        duration_s=float(FAKE_STEM_SECONDS),
        # Sem thumb: nada de rede no navegador (o E2E bloqueia o que não é do app).
        thumbnail_url=None,
        artist=artist,
        title=title,
        kind=guess_video_kind(source_title, channel),
    )


def write_silent_stems(
    storage: Storage, ffmpeg: Ffmpeg, session_id: uuid.UUID, seconds: float
) -> dict[str, str]:
    """Os 4 stems de uma música da demo em silêncio, com a duração dela, gravados onde o real
    grava (Opus em WebM). Um arquivo só, copiado: silêncio é igual em todos. Devolve
    `{stem: path relativo}`, o `sessions.stems`."""
    work = storage.resolve(Storage.work_dir(session_id))
    work.mkdir(parents=True, exist_ok=True)
    try:
        wav = work / "silence.wav"
        write_silence(ffmpeg, wav, seconds)
        stems: dict[str, str] = {}
        first: Path | None = None
        for stem in STEMS:
            rel = Storage.stem_audio(session_id, stem.value, STEM_AUDIO_EXT)
            dst = storage.resolve(rel)
            if first is None:
                ffmpeg.encode_stem(wav, dst)
                first = dst
            else:
                shutil.copyfile(first, dst)
            stems[stem.value] = rel
        return stems
    finally:
        shutil.rmtree(work, ignore_errors=True)
