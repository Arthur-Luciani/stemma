"""Fronteira do subprocess da separação (ADR 0031): o processo filho de verdade roda contra um
`audio_separator` e um `torch` falsos (`tests/separator_fakes.py`), com o ffmpeg real."""

import hashlib
import json
import sys
import threading
from pathlib import Path
from typing import Any

import pytest
import soundfile as sf

from app.config import Settings
from app.domain.enums import Stem
from app.domain.errors import AppError
from app.pipeline import separate as separate_module
from app.pipeline import separation_protocol as proto
from app.pipeline.audio import Ffmpeg
from app.pipeline.queue import JobCancelledError
from app.pipeline.separate import (
    ModelFile,
    RoformerSeparator,
    SeparationProgress,
    SeparatorSettings,
    is_cuda_error,
    parse_result,
)
from tests.audio_fixtures import FFMPEG, needs_ffmpeg, sine_wav
from tests.separator_fakes import install_fakes
from tests.test_proc import FakeCtx

MODEL = "fake.ckpt"


def make_separator(tmp_path: Path, **overrides: object) -> RoformerSeparator:
    values: dict[str, object] = {
        "model": MODEL,
        "device": "auto",
        "overlap": 8,
        "models_dir": tmp_path / "models",
        "torch_home": tmp_path / "torch",
        "timeout": 30,
        "ffmpeg_bin": "ffmpeg",
        "python": sys.executable,
        "fetch_timeout": 30,
    }
    values.update(overrides)
    settings = SeparatorSettings(**values)  # type: ignore[arg-type]
    return RoformerSeparator(settings, Ffmpeg(FFMPEG or "ffmpeg", timeout=30))


def calls(log: Path, name: str) -> list[dict[str, Any]]:
    entries = [json.loads(line) for line in log.read_text().splitlines()]
    return [entry for entry in entries if entry["call"] == name]


@pytest.fixture
def fake_separator(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    return install_fakes(tmp_path, monkeypatch)


@pytest.fixture
def source(tmp_path: Path) -> Path:
    return sine_wav(tmp_path / "source.wav", seconds=1.0, volume=0.5)


# --- puro -------------------------------------------------------------------------


def test_comando_montado(tmp_path: Path) -> None:
    separator = make_separator(tmp_path, model="BS-Roformer-SW.ckpt", overlap=4)

    cmd = separator.command(Path("in.wav"), Path("out"), "cuda")

    assert cmd[:4] == [sys.executable, "-m", "app.pipeline.separate_child", "separate"]
    assert cmd[cmd.index("--model") + 1] == "BS-Roformer-SW.ckpt"
    assert cmd[cmd.index("--overlap") + 1] == "4"
    assert cmd[cmd.index("--device") + 1] == "cuda"
    assert cmd[cmd.index("--models-dir") + 1] == str(tmp_path / "models")
    assert cmd[cmd.index("--input") + 1] == "in.wav"
    assert separator.fetch_command()[3:] == [
        "fetch",
        "--model",
        "BS-Roformer-SW.ckpt",
        "--models-dir",
        str(tmp_path / "models"),
    ]


def test_ambiente_do_filho(tmp_path: Path) -> None:
    separator = make_separator(tmp_path, ffmpeg_bin=str(tmp_path / "bin" / "ffmpeg.exe"))

    cpu = separator.child_env("cpu")
    cuda = separator.child_env("cuda")

    assert cpu["CUDA_VISIBLE_DEVICES"] == ""
    assert "CUDA_VISIBLE_DEVICES" not in cuda
    assert cuda["TORCH_HOME"] == str(tmp_path / "torch")
    assert cuda["PATH"].startswith(str(tmp_path / "bin"))
    assert "PATH" not in make_separator(tmp_path).child_env("cuda")


def test_settings_da_config(tmp_path: Path) -> None:
    config = Settings(storage_root=tmp_path, separation_device="cpu", separation_overlap=2)

    settings = SeparatorSettings.from_config(config)

    assert settings.model == "BS-Roformer-SW.ckpt"
    assert settings.device == "cpu"
    assert settings.overlap == 2
    assert settings.models_dir == tmp_path / "cache" / "models"
    assert settings.torch_home == tmp_path / "cache" / "torch"


def test_progresso_so_da_barra_da_separacao() -> None:
    progress = SeparationProgress()

    progress.feed("##STAGE baixando o modelo")
    progress.feed(" 50%|#####     | 350M/700M [01:00<01:00]")
    assert progress.percent == 0
    progress.feed("##STAGE separando")
    progress.feed(" 40%|####      | 4/10 [00:01<00:01]")
    assert progress.percent == 40
    progress.feed("100%|##########| 10/10")
    progress.feed("linha sem barra")
    assert progress.percent == 100


def test_resultado_do_filho() -> None:
    out = b'log\n##RESULT {"device": "cuda", "gain": 1.0}\n'

    assert parse_result(out) == {"device": "cuda", "gain": 1.0}
    assert parse_result(b"sem resultado\n") == {}
    assert parse_result(b"##RESULT {quebrado\n") == {}


def test_erro_de_cuda() -> None:
    assert is_cuda_error("RuntimeError: CUDA out of memory")
    assert is_cuda_error("AssertionError: Torch not compiled with CUDA enabled")
    assert is_cuda_error("The NVIDIA driver on your system is too old")
    assert not is_cuda_error("Could not load file input.wav")


# --- com o filho de verdade -------------------------------------------------------


@needs_ffmpeg
def test_separa_na_gpu(tmp_path: Path, fake_separator: Path, source: Path) -> None:
    seen: list[float] = []

    result = make_separator(tmp_path, device="cuda").separate(
        source, tmp_path / "work", FakeCtx(), seen.append
    )

    assert result.device == "cuda"
    assert set(result.stems) == set(Stem)
    for stem, path in result.stems.items():
        assert path == tmp_path / "work" / "separation" / f"{stem.value}.wav"
        info = sf.info(path)
        # 1 s de entrada: o modelo viu 10 s (padding), e a saída volta a ter 1 s.
        assert (info.frames, info.samplerate, info.subtype) == (44100, 44100, "FLOAT")
    (init,) = calls(fake_separator, "init")
    assert init["model_file_dir"] == str(tmp_path / "models")
    assert init["normalization_threshold"] == 1.0
    assert init["sample_rate"] == 44100
    # Os padrões do pacote, só com o overlap trocado.
    assert init["mdxc_params"] == {
        "segment_size": 256,
        "override_model_segment_size": False,
        "batch_size": None,
        "overlap": 8,
        "pitch_shift": 0,
    }
    assert init["cuda_visible"] is None
    (separated,) = calls(fake_separator, "separate")
    assert separated == {"call": "separate", "frames": 10 * 44100, "sample_rate": 44100}
    # O modelo faltava: baixou antes de carregar.
    assert [c["present"] for c in calls(fake_separator, "download")] == [False]
    assert (tmp_path / "models" / MODEL).is_file()


@needs_ffmpeg
def test_soma_alta_passa_pelo_teto_comum(
    tmp_path: Path, fake_separator: Path, source: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("FAKE_SEP_GAIN", "0.9")  # other = 2,7 vezes a entrada (pico 0,5)

    result = make_separator(tmp_path, device="cpu").separate(
        source, tmp_path / "work", FakeCtx(), print
    )

    peaks = {}
    for stem, path in result.stems.items():
        audio, _ = sf.read(path, dtype="float32")
        peaks[stem] = float(abs(audio).max())
    assert max(peaks.values()) == pytest.approx(proto.CEILING, abs=1e-4)
    assert peaks[Stem.VOCALS] / peaks[Stem.DRUMS] == pytest.approx(0.4 / 0.3, rel=1e-3)


@needs_ffmpeg
def test_fallback_para_cpu_quando_a_gpu_falha(
    tmp_path: Path, fake_separator: Path, source: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("FAKE_SEP_FAIL_ON", "cuda")

    result = make_separator(tmp_path).separate(source, tmp_path / "work", FakeCtx(), print)

    assert result.device == "cpu"
    inits = calls(fake_separator, "init")
    assert [(c["device"], c["cuda_visible"]) for c in inits] == [("cuda", None), ("cpu", "")]


@needs_ffmpeg
def test_driver_antigo_cai_para_cpu_no_auto(
    tmp_path: Path, fake_separator: Path, source: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("FAKE_TORCH_CUDA", "0")

    result = make_separator(tmp_path).separate(source, tmp_path / "work", FakeCtx(), print)

    assert result.device == "cpu"
    # Na tentativa cuda o filho saiu antes de criar o Separator.
    assert [c["device"] for c in calls(fake_separator, "init")] == ["cpu"]


@needs_ffmpeg
def test_driver_antigo_so_com_cuda_e_erro_de_gpu(
    tmp_path: Path,
    fake_separator: Path,
    source: Path,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    monkeypatch.setenv("FAKE_TORCH_CUDA", "0")

    with pytest.raises(AppError) as exc:
        make_separator(tmp_path, device="cuda").separate(
            source, tmp_path / "work", FakeCtx(), print
        )

    assert exc.value.code == "separation_gpu_failed"
    assert "driver da NVIDIA antigo demais" in caplog.text


@needs_ffmpeg
def test_cuda_pedida_e_separador_na_cpu_e_erro(
    tmp_path: Path, fake_separator: Path, source: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("FAKE_SEP_FORCE_CPU", "1")

    with pytest.raises(AppError) as exc:
        make_separator(tmp_path, device="cuda").separate(
            source, tmp_path / "work", FakeCtx(), print
        )

    assert exc.value.code == "separation_gpu_failed"
    assert calls(fake_separator, "separate") == []


@needs_ffmpeg
def test_erro_que_nao_e_de_gpu_nao_repete_na_cpu(
    tmp_path: Path, fake_separator: Path, source: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("FAKE_SEP_FAIL_ON", "all")
    monkeypatch.setenv("FAKE_SEP_ERROR", "ValueError: checkpoint corrompido")

    with pytest.raises(AppError) as exc:
        make_separator(tmp_path).separate(source, tmp_path / "work", FakeCtx(), print)

    assert exc.value.code == "separation_failed"
    assert len(calls(fake_separator, "init")) == 1


@needs_ffmpeg
def test_modelo_que_nao_baixa(
    tmp_path: Path, fake_separator: Path, source: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("FAKE_SEP_DOWNLOAD", "fail")

    with pytest.raises(AppError) as exc:
        make_separator(tmp_path).separate(source, tmp_path / "work", FakeCtx(), print)

    assert exc.value.code == "separation_model_unavailable"
    assert exc.value.message.startswith("Não consegui baixar o modelo de separação")
    assert len(calls(fake_separator, "init")) == 1  # sem repetir na CPU


@needs_ffmpeg
def test_separador_nao_instalado(
    tmp_path: Path, fake_separator: Path, source: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("FAKE_SEP_MISSING", "1")

    with pytest.raises(AppError) as exc:
        make_separator(tmp_path).separate(source, tmp_path / "work", FakeCtx(), print)

    assert exc.value.code == "separator_missing"
    assert "uv sync --all-groups" in exc.value.message


@needs_ffmpeg
def test_cancelamento_mata_o_filho(
    tmp_path: Path, fake_separator: Path, source: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("FAKE_SEP_SLEEP", "30")
    ctx = FakeCtx()
    timer = threading.Timer(1.5, ctx.cancel)
    timer.start()
    try:
        with pytest.raises(JobCancelledError):
            make_separator(tmp_path).separate(source, tmp_path / "work", ctx, print)
    finally:
        timer.cancel()


@needs_ffmpeg
def test_timeout(
    tmp_path: Path, fake_separator: Path, source: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("FAKE_SEP_SLEEP", "30")

    with pytest.raises(AppError) as exc:
        make_separator(tmp_path, timeout=2).separate(source, tmp_path / "work", FakeCtx(), print)

    assert exc.value.code == "separation_timeout"


# --- fetch-model ------------------------------------------------------------------


def pin(monkeypatch: pytest.MonkeyPatch, content: bytes) -> None:
    """Fixa o modelo falso no MODEL_FILES, como o BS-Roformer-SW.ckpt de verdade."""
    expected = ModelFile(sha256=hashlib.sha256(content).hexdigest(), size=len(content))
    monkeypatch.setitem(separate_module.MODEL_FILES, MODEL, expected)


def test_fetch_baixa_e_confere(
    tmp_path: Path, fake_separator: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    pin(monkeypatch, b"modelo")

    path = make_separator(tmp_path).fetch_model()

    assert path == tmp_path / "models" / MODEL
    assert path.read_bytes() == b"modelo"
    (init,) = calls(fake_separator, "init")
    assert init["cuda_visible"] == ""  # baixar não precisa da GPU


def test_fetch_com_modelo_pronto_nao_roda_o_filho(
    tmp_path: Path, fake_separator: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    pin(monkeypatch, b"modelo")
    (tmp_path / "models").mkdir()
    (tmp_path / "models" / MODEL).write_bytes(b"modelo")

    make_separator(tmp_path).fetch_model()

    assert calls(fake_separator, "init") == []


def test_fetch_com_sha256_errado_falha(
    tmp_path: Path, fake_separator: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    pin(monkeypatch, b"modelo")
    monkeypatch.setenv("FAKE_SEP_MODEL_BYTES", "adulterado")

    with pytest.raises(AppError) as exc:
        make_separator(tmp_path).fetch_model()

    assert exc.value.code == "separation_model_unavailable"


def test_fetch_sem_rede_falha(
    tmp_path: Path, fake_separator: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("FAKE_SEP_DOWNLOAD", "fail")

    with pytest.raises(AppError) as exc:
        make_separator(tmp_path).fetch_model()

    assert exc.value.code == "separation_model_unavailable"


def test_sha256_do_modelo_de_verdade_fixado() -> None:
    expected = separate_module.MODEL_FILES["BS-Roformer-SW.ckpt"]

    assert expected.sha256.startswith("24e7d35e")
    assert expected.sha256.endswith("916e")
    assert expected.size == 699_412_152


def test_cli_fetch_model(
    tmp_path: Path,
    fake_separator: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    from app.cli import main
    from app.config import get_settings

    monkeypatch.setenv("STORAGE_ROOT", str(tmp_path / "data"))
    monkeypatch.setenv("SEPARATION_MODEL", MODEL)
    get_settings.cache_clear()
    try:
        assert main(["fetch-model"]) == 0
        monkeypatch.setenv("FAKE_SEP_DOWNLOAD", "fail")
        monkeypatch.setenv("SEPARATION_MODEL", "outro.ckpt")
        get_settings.cache_clear()
        assert main(["fetch-model"]) == 1
    finally:
        get_settings.cache_clear()

    expected = tmp_path / "data" / "cache" / "models" / MODEL
    assert expected.read_bytes() == b"modelo"
    assert capsys.readouterr().out.strip() == str(expected)
