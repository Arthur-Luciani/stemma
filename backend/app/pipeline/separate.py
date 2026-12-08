"""Separação em stems via subprocess (ADR 0004, 0031): VRAM liberada ao fim de cada job,
cancelamento matando o processo e fallback cuda → cpu quando a GPU falha.

O pai decodifica o original para `work/separation/input.wav` (float 32 bits, 44,1 kHz,
estéreo) e roda o processo filho (`app.pipeline.separate_child`), que usa o `audio-separator`
com o BS-RoFormer SW e grava os 4 WAVs ao lado. O processo da API nunca importa o filho nem o
torch.
"""

import hashlib
import json
import logging
import os
import re
import shutil
import sys
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from app.config import Settings
from app.domain.enums import STEMS, Stem
from app.domain.errors import AppError
from app.pipeline import separation_protocol as proto
from app.pipeline.audio import Ffmpeg
from app.pipeline.proc import (
    Attachable,
    BinaryNotFoundError,
    ProcessTimeoutError,
    run_process,
)

logger = logging.getLogger(__name__)

CHILD_MODULE = "app.pipeline.separate_child"
# Baixar ~700 MB a 1 MB/s leva uns 12 min; folga para conexões ruins.
FETCH_TIMEOUT_S = 2 * 3600.0
_PERCENT = re.compile(r"(\d{1,3})%\|")
_CUDA_ERRORS = (
    "cuda",
    "out of memory",
    "cudnn",
    "no kernel image",
    "not compiled with cuda",
    "driver",
    "too old",
)
_MISSING_MODULES = ("audio_separator", "torch")


@dataclass(frozen=True)
class ModelFile:
    sha256: str
    size: int


# Modelos conferidos pelo `fetch-model` (ADR 0031). O SHA256 é o publicado pelo
# audio-separator 0.49.1 (`model-checksums.json`).
MODEL_FILES = {
    "BS-Roformer-SW.ckpt": ModelFile(
        sha256="24e7d35ee9c64415673d3fd33e06a67cac2c103c5df6267ba1576459c775916e",
        size=699_412_152,
    ),
}


@dataclass(frozen=True)
class SeparatorSettings:
    model: str
    device: str  # auto | cuda | cpu
    overlap: int
    models_dir: Path
    torch_home: Path
    timeout: float
    # O audio-separator procura `ffmpeg` no PATH: a pasta do FFMPEG_BIN entra no PATH do filho.
    ffmpeg_bin: str = "ffmpeg"
    python: str = sys.executable
    fetch_timeout: float = FETCH_TIMEOUT_S

    @classmethod
    def from_config(cls, settings: Settings) -> "SeparatorSettings":
        # Preenchidos pelo validador do Settings.
        assert settings.torch_home is not None
        assert settings.separation_models_dir is not None
        return cls(
            model=settings.separation_model,
            device=settings.separation_device,
            overlap=settings.separation_overlap,
            models_dir=settings.separation_models_dir,
            torch_home=settings.torch_home,
            timeout=settings.separation_timeout_s,
            ffmpeg_bin=settings.ffmpeg_bin,
        )


@dataclass(frozen=True)
class Separation:
    stems: dict[Stem, Path]
    device: str


class SeparationProgress:
    """Converte a barra do tqdm do audio-separator num progresso 0–100.

    Só vale a barra que vem depois do `##STAGE separando`: antes dela, as barras são do
    download do modelo (que fica em 0%)."""

    def __init__(self) -> None:
        self.separating = False
        self.percent = 0.0

    def feed(self, line: str) -> None:
        if line.startswith(proto.STAGE_PREFIX):
            stage = line.removeprefix(proto.STAGE_PREFIX).strip()
            logger.info("Separação: %s", stage)
            self.separating = stage == proto.STAGE_SEPARATING
            return
        if not self.separating:
            return
        matches = _PERCENT.findall(line)
        if matches:
            self.percent = max(self.percent, float(min(int(matches[-1]), 100)))


class RoformerSeparator:
    def __init__(self, settings: SeparatorSettings, ffmpeg: Ffmpeg) -> None:
        self.settings = settings
        self.ffmpeg = ffmpeg

    def devices(self) -> list[str]:
        if self.settings.device == "auto":
            return ["cuda", "cpu"]
        return [self.settings.device]

    def command(self, input_wav: Path, out_dir: Path, device: str) -> list[str]:
        s = self.settings
        return [
            s.python,
            "-m",
            CHILD_MODULE,
            "separate",
            "--input",
            str(input_wav),
            "--out-dir",
            str(out_dir),
            "--device",
            device,
            "--overlap",
            str(s.overlap),
            "--model",
            s.model,
            "--models-dir",
            str(s.models_dir),
        ]

    def fetch_command(self) -> list[str]:
        s = self.settings
        return [
            s.python,
            "-m",
            CHILD_MODULE,
            "fetch",
            "--model",
            s.model,
            "--models-dir",
            str(s.models_dir),
        ]

    def child_env(self, device: str) -> dict[str, str]:
        env = {"TORCH_HOME": str(self.settings.torch_home), "PYTHONIOENCODING": "utf-8"}
        if device == "cpu":
            # O audio-separator usa a CUDA sempre que o torch a enxerga: só assim fica na CPU.
            env["CUDA_VISIBLE_DEVICES"] = ""
        ffmpeg_dir = Path(self.settings.ffmpeg_bin).parent
        if ffmpeg_dir != Path():
            env["PATH"] = os.pathsep.join([str(ffmpeg_dir), os.environ.get("PATH", "")])
        return env

    def separate(
        self,
        source: Path,
        work_dir: Path,
        ctx: Attachable,
        on_progress: Callable[[float], None],
    ) -> Separation:
        """Separa `source` em `work_dir`; `on_progress` recebe 0–100 na thread do job."""
        out_dir = work_dir / proto.WORK_SUBDIR
        shutil.rmtree(out_dir, ignore_errors=True)
        input_wav = out_dir / proto.INPUT_WAV
        self.ffmpeg.decode_wav(source, input_wav, sample_rate=proto.SAMPLE_RATE, ctx=ctx)
        devices = self.devices()
        for attempt, device in enumerate(devices):
            for name in proto.STEM_WAVS.values():
                (out_dir / name).unlink(missing_ok=True)
            progress = SeparationProgress()
            logger.info("Separação (%s, %s) de %s", self.settings.model, device, source.name)
            try:
                result = run_process(
                    self.command(input_wav, out_dir, device),
                    timeout=self.settings.timeout,
                    ctx=ctx,
                    on_line=progress.feed,
                    on_poll=lambda p=progress: on_progress(p.percent),  # type: ignore[misc]
                    env=self.child_env(device),
                    capture_stdout=True,
                )
            except ProcessTimeoutError as exc:
                raise AppError(
                    "separation_timeout", "A separação demorou demais e foi interrompida."
                ) from exc
            if result.ok:
                info = parse_result(result.stdout)
                used = str(info.get("device", device))
                gain = info.get("gain")
                logger.info(
                    "Separação na %s em %s s (ganho do teto: %s)", used, info.get("seconds"), gain
                )
                return Separation(find_stems(out_dir), used)
            tail = result.stderr_tail
            logger.error("Separação falhou na %s (código %d): %s", device, result.returncode, tail)
            check_child_error(tail)
            gpu_error = device == "cuda" and is_cuda_error(tail)
            if gpu_error and attempt + 1 < len(devices):
                logger.warning("GPU falhou; tentando de novo na CPU (mais lento)")
                continue
            if gpu_error:
                raise AppError(
                    "separation_gpu_failed",
                    "A GPU falhou ao separar (driver da NVIDIA ou memória de vídeo). Veja o log.",
                    500,
                )
            break
        raise AppError("separation_failed", "A separação dos stems falhou.", 500)

    # --- modelo ---------------------------------------------------------------

    def model_path(self) -> Path:
        return self.settings.models_dir / self.settings.model

    def fetch_model(self) -> Path:
        """Garante o modelo na pasta de modelos (`fetch-model`, ADR 0031): se ele já está lá e
        o SHA256 bate, não baixa nada."""
        path = self.model_path()
        if verify_model_file(path):
            logger.info("Modelo %s já está em %s", self.settings.model, path.parent)
            return path
        logger.info("Baixando o modelo %s para %s", self.settings.model, path.parent)
        try:
            result = run_process(
                self.fetch_command(),
                timeout=self.settings.fetch_timeout,
                env=self.child_env("cpu"),
                capture_stdout=True,
            )
        except (ProcessTimeoutError, BinaryNotFoundError) as exc:
            raise model_unavailable() from exc
        if not result.ok:
            logger.error(
                "Download do modelo falhou (código %d): %s", result.returncode, result.stderr_tail
            )
            check_child_error(result.stderr_tail)
            raise model_unavailable()
        if not verify_model_file(path):
            logger.error("O modelo baixado não confere (tamanho ou SHA256): %s", path)
            raise model_unavailable()
        logger.info("Modelo %s pronto em %s", self.settings.model, path.parent)
        return path


def model_unavailable() -> AppError:
    return AppError(
        "separation_model_unavailable",
        "Não consegui baixar o modelo de separação. Confira a internet e tente de novo.",
        500,
    )


def check_child_error(stderr: str) -> None:
    """Erros que não adianta repetir em outro dispositivo: pacote ausente ou modelo
    indisponível."""
    lower = stderr.lower()
    if "no module named" in lower and any(name in lower for name in _MISSING_MODULES):
        raise AppError(
            "separator_missing",
            "O separador de stems não está instalado (rode `uv sync --all-groups`).",
            500,
        )
    if f"{proto.ERROR_PREFIX}{proto.ERROR_MODEL_UNAVAILABLE}" in stderr:
        raise model_unavailable()


def is_cuda_error(stderr: str) -> bool:
    lower = stderr.lower()
    return any(key in lower for key in _CUDA_ERRORS)


def parse_result(stdout: bytes) -> dict[str, object]:
    """O JSON da última linha `##RESULT` do filho (vazio se não houver)."""
    for line in reversed(stdout.decode("utf-8", errors="replace").splitlines()):
        if line.startswith(proto.RESULT_PREFIX):
            try:
                data = json.loads(line.removeprefix(proto.RESULT_PREFIX))
            except json.JSONDecodeError:
                return {}
            return data if isinstance(data, dict) else {}
    return {}


def verify_model_file(path: Path) -> bool:
    """O arquivo existe e, se o modelo é conhecido, tem o tamanho e o SHA256 fixados."""
    if not path.is_file():
        return False
    expected = MODEL_FILES.get(path.name)
    if expected is None:
        return True
    if path.stat().st_size != expected.size:
        return False
    return sha256_file(path) == expected.sha256


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as file:
        while block := file.read(1024 * 1024):
            digest.update(block)
    return digest.hexdigest()


def find_stems(out_dir: Path) -> dict[Stem, Path]:
    """Os 4 WAVs gravados pelo filho, com os nomes fixos do contrato."""
    stems: dict[Stem, Path] = {}
    for stem in STEMS:
        path = out_dir / proto.STEM_WAVS[stem]
        if not path.is_file():
            raise AppError(
                "separation_failed", f"A separação não gerou o stem {stem.label.lower()}.", 500
            )
        stems[stem] = path
    return stems
