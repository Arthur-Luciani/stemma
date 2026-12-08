"""Processo filho da separação (ADR 0031): `python -m app.pipeline.separate_child`.

Roda o modelo (BS-RoFormer SW) pelo `audio-separator`, com `Separator.separate_numpy()`, em
float32 do começo ao fim: completa entradas curtas com silêncio, soma guitarra e piano em
`other`, aplica um teto comum nos 4 stems e grava os WAVs com nomes fixos. Tudo vem da linha de
comando (nada do `.env`).

Comandos:

- `separate --input <wav> --out-dir <pasta> --model <arquivo> --models-dir <pasta>
  --overlap <n> --device cuda|cpu`: imprime `##RESULT {"device", "gain", "seconds"}` no fim;
- `fetch --model <arquivo> --models-dir <pasta>`: só baixa o modelo (com a conferência do
  SHA256 do próprio `audio-separator`).

O `audio_separator` e o torch só são importados dentro das funções que os usam: a lógica pura
(padding, soma, teto) é testada no CI, que não instala o grupo `pipeline`. O processo da API
nunca importa este módulo.
"""

import argparse
import inspect
import json
import logging
import math
import sys
import time
import warnings
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

import numpy as np
import numpy.typing as npt
import soundfile as sf

from app.pipeline import separation_protocol as proto

logger = logging.getLogger("app.pipeline.separate_child")

Audio = npt.NDArray[np.float32]
APP_STEMS = tuple(stem.value for stem in proto.STEM_WAVS)
_OTHER = "other"


class ChildError(Exception):
    """Erro conhecido: sai como `##ERROR <código>: <detalhe>` e com um código de saída próprio."""

    def __init__(self, code: str, detail: str, exit_code: int) -> None:
        super().__init__(detail)
        self.code = code
        self.detail = detail
        self.exit_code = exit_code


# --- lógica pura (numpy) -----------------------------------------------------


def to_stereo(audio: npt.NDArray[Any]) -> Audio:
    """(frames,) ou (frames, canais) → (frames, 2) em float32."""
    data = np.asarray(audio, dtype=np.float32)
    if data.ndim == 1:
        data = data[:, np.newaxis]
    if data.shape[1] == 1:
        data = np.repeat(data, 2, axis=1)
    return np.ascontiguousarray(data[:, :2])


def pad_to_min(
    audio: Audio,
    sample_rate: int = proto.SAMPLE_RATE,
    min_seconds: float = proto.MIN_SECONDS,
) -> tuple[Audio, int]:
    """Completa com silêncio até `min_seconds`; devolve o áudio e o comprimento original."""
    frames = audio.shape[0]
    target = math.ceil(min_seconds * sample_rate)
    if frames >= target:
        return audio, frames
    silence = np.zeros((target - frames, audio.shape[1]), dtype=np.float32)
    return np.concatenate([audio, silence]), frames


def trim(stems: Mapping[str, Audio], frames: int) -> dict[str, Audio]:
    """Corta os stems de volta para o comprimento da entrada (tira o padding)."""
    return {name: audio[:frames] for name, audio in stems.items()}


def merge_into_app_stems(
    stems: Mapping[str, npt.NDArray[Any]],
) -> tuple[dict[str, Audio], list[str]]:
    """Os stems do modelo → os 4 do app. O que não é voz, bateria nem baixo (guitarra, piano)
    é somado em `other`, em float32. Devolve também os nomes somados."""
    by_name = {name.lower(): to_stereo(audio) for name, audio in stems.items()}
    missing = [name for name in APP_STEMS if name not in by_name]
    if missing:
        raise ValueError(
            f"o modelo não gerou {', '.join(missing)} (gerou {', '.join(sorted(by_name))})"
        )
    merged = {name: by_name[name] for name in APP_STEMS}
    extras = sorted(name for name in by_name if name not in APP_STEMS)
    for name in extras:
        merged[_OTHER] = merged[_OTHER] + by_name[name]
    return merged, extras


def apply_ceiling(
    stems: Mapping[str, Audio], ceiling: float = proto.CEILING
) -> tuple[dict[str, Audio], float]:
    """Se o maior pico entre os stems passar de `ceiling`, os stems descem todos pelo mesmo
    ganho (`ceiling / pico`): a proporção entre eles (o preset "Original") fica igual e o
    encoder nunca recebe amostra fora de ±1. Devolve os stems e o ganho aplicado."""
    peak = max((float(np.max(np.abs(audio))) for audio in stems.values() if audio.size), default=0)
    if peak <= ceiling:
        return dict(stems), 1.0
    gain = ceiling / peak
    return {
        name: (audio * np.float32(gain)).astype(np.float32) for name, audio in stems.items()
    }, gain


def cuda_unavailable_detail(warning_messages: Sequence[str]) -> str:
    """Por que a CUDA pedida não apareceu, com o aviso do torch quando houver."""
    detail = "CUDA pedida, mas torch.cuda.is_available() é falso"
    text = " ".join(warning_messages)
    lower = text.lower()
    if "too old" in lower or "driver" in lower:
        detail += " (driver da NVIDIA antigo demais)"
    if text:
        detail += f": {text}"
    return detail


# --- entrada e saída ----------------------------------------------------------


def read_input(path: Path) -> Audio:
    audio, sample_rate = sf.read(str(path), dtype="float32", always_2d=True)
    if sample_rate != proto.SAMPLE_RATE:
        raise ValueError(f"{path.name} está a {sample_rate} Hz (esperado {proto.SAMPLE_RATE})")
    if audio.shape[0] == 0:
        raise ValueError(f"{path.name} está vazio")
    return to_stereo(audio)


def write_stems(stems: Mapping[str, Audio], out_dir: Path) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    for stem, filename in proto.STEM_WAVS.items():
        sf.write(str(out_dir / filename), stems[stem.value], proto.SAMPLE_RATE, subtype="FLOAT")


def stage(name: str) -> None:
    sys.stderr.write(f"{proto.STAGE_PREFIX}{name}\n")
    sys.stderr.flush()


def emit_result(data: Mapping[str, object]) -> None:
    sys.stdout.write(f"{proto.RESULT_PREFIX}{json.dumps(data)}\n")
    sys.stdout.flush()


# --- audio-separator (só com o grupo `pipeline`) -----------------------------


def check_cuda() -> None:
    """Na tentativa `cuda`, a GPU tem de aparecer: separar na CPU em silêncio esconderia o
    problema (e a tentativa `cpu` do pai, se houver, é que cuida do fallback)."""
    import torch

    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        available = torch.cuda.is_available()
    if not available:
        raise ChildError(
            proto.ERROR_CUDA_UNAVAILABLE,
            cuda_unavailable_detail([str(item.message) for item in caught]),
            proto.EXIT_CUDA_UNAVAILABLE,
        )


def new_separator(models_dir: Path, out_dir: Path, overlap: int) -> Any:
    from audio_separator.separator import Separator

    # Os parâmetros do MDXC (família do RoFormer) são os padrões do pacote; só o overlap vem
    # da config (padrão 8, o mesmo do modelo).
    defaults = inspect.signature(Separator).parameters["mdxc_params"].default
    return Separator(
        log_level=logging.INFO,
        model_file_dir=str(models_dir),
        output_dir=str(out_dir),
        # Só reduz um stem que passa de 0 dBFS (o padrão, 0,9, estragaria a soma); o teto
        # comum, depois da soma, é nosso.
        normalization_threshold=1.0,
        sample_rate=proto.SAMPLE_RATE,
        mdxc_params={**defaults, "overlap": overlap},
    )


def device_of(separator: Any) -> str:
    device = separator.torch_device
    return str(getattr(device, "type", device))


def ensure_model(separator: Any, model: str, models_dir: Path) -> None:
    """Baixa o modelo se faltar (ou se o SHA256 não bater): o `audio-separator` confere."""
    if not (models_dir / model).is_file():
        stage(proto.STAGE_DOWNLOADING)
    try:
        separator.download_model_files(model)
    except Exception as exc:
        raise ChildError(
            proto.ERROR_MODEL_UNAVAILABLE,
            f"não consegui baixar o modelo {model}: {exc}",
            proto.EXIT_MODEL_UNAVAILABLE,
        ) from exc


def separate(args: argparse.Namespace) -> None:
    started = time.monotonic()
    audio = read_input(args.input)
    padded, frames = pad_to_min(audio)
    if args.device == "cuda":
        check_cuda()
    separator = new_separator(args.models_dir, args.out_dir, args.overlap)
    device = device_of(separator)
    if args.device == "cuda" and device != "cuda":
        raise ChildError(
            proto.ERROR_CUDA_UNAVAILABLE,
            f"CUDA pedida, mas o separador escolheu {device}",
            proto.EXIT_CUDA_UNAVAILABLE,
        )
    ensure_model(separator, args.model, args.models_dir)
    stage(proto.STAGE_LOADING)
    separator.load_model(model_filename=args.model)
    stage(proto.STAGE_SEPARATING)
    raw = separator.separate_numpy(padded, proto.SAMPLE_RATE)
    merged, extras = merge_into_app_stems(raw)
    if extras:
        logger.info("Somados em other: %s", ", ".join(extras))
    final, gain = apply_ceiling(trim(merged, frames))
    if gain < 1:
        logger.warning("Teto comum: os 4 stems desceram pelo ganho %.4f", gain)
    write_stems(final, args.out_dir)
    seconds = round(time.monotonic() - started, 1)
    emit_result({"device": device, "gain": round(gain, 6), "seconds": seconds})


def fetch(args: argparse.Namespace) -> None:
    separator = new_separator(args.models_dir, args.models_dir, 8)
    ensure_model(separator, args.model, args.models_dir)
    emit_result({"model": args.model})


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="python -m app.pipeline.separate_child")
    commands = parser.add_subparsers(dest="command", required=True)
    run = commands.add_parser("separate", help="separa um WAV nos 4 stems do app")
    run.add_argument("--input", type=Path, required=True)
    run.add_argument("--out-dir", type=Path, required=True)
    run.add_argument("--device", choices=["cuda", "cpu"], required=True)
    run.add_argument("--overlap", type=int, required=True)
    get = commands.add_parser("fetch", help="só baixa o modelo")
    for sub in (run, get):
        sub.add_argument("--model", required=True)
        sub.add_argument("--models-dir", type=Path, required=True)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    logging.basicConfig(level=logging.INFO, stream=sys.stderr, format="%(levelname)s %(message)s")
    args.models_dir.mkdir(parents=True, exist_ok=True)
    try:
        if args.command == "fetch":
            fetch(args)
        else:
            separate(args)
    except ChildError as exc:
        sys.stderr.write(f"{proto.ERROR_PREFIX}{exc.code}: {exc.detail}\n")
        sys.stderr.flush()
        return exc.exit_code
    return 0


if __name__ == "__main__":
    sys.exit(main())
