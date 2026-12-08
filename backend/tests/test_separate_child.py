"""Lógica do processo filho da separação, em processo (ADR 0031): padding, soma, teto comum,
entrada e saída. O `audio_separator` não entra aqui: o caminho com ele é o `test_separate.py`."""

import argparse
import json
from pathlib import Path
from typing import Any

import numpy as np
import pytest
import soundfile as sf

from app.pipeline import separate_child as child
from app.pipeline import separation_protocol as proto

SR = proto.SAMPLE_RATE


def noise(seconds: float, peak: float = 0.5, seed: int = 0) -> np.ndarray:
    rng = np.random.default_rng(seed)
    audio = rng.uniform(-1, 1, (int(seconds * SR), 2)).astype(np.float32)
    return (audio * np.float32(peak / np.max(np.abs(audio)))).astype(np.float32)


def six_stems(audio: np.ndarray, extra: float = 0.1) -> dict[str, np.ndarray]:
    return {
        "vocals": audio * np.float32(0.4),
        "drums": audio * np.float32(0.3),
        "bass": audio * np.float32(0.2),
        "guitar": audio * np.float32(extra),
        "piano": audio * np.float32(extra * 2),
        "other": audio * np.float32(extra * 3),
    }


# --- padding e corte ----------------------------------------------------------


def test_padding_completa_ate_10_s_com_silencio() -> None:
    audio = noise(1.0)

    padded, frames = child.pad_to_min(audio)

    assert frames == SR
    assert padded.shape == (10 * SR, 2)
    assert padded.dtype == np.float32
    np.testing.assert_array_equal(padded[:frames], audio)
    assert not padded[frames:].any()


def test_padding_nao_mexe_em_audio_longo() -> None:
    audio = noise(10.5)

    padded, frames = child.pad_to_min(audio)

    assert padded is audio
    assert frames == audio.shape[0]


def test_corte_volta_ao_comprimento_original() -> None:
    padded, frames = child.pad_to_min(noise(1.0))

    stems = child.trim(six_stems(padded), frames)

    assert {audio.shape for audio in stems.values()} == {(SR, 2)}


# --- soma em other ----------------------------------------------------------------


def test_soma_guitarra_e_piano_em_other_exata() -> None:
    audio = noise(2.0)
    raw = six_stems(audio)

    merged, extras = child.merge_into_app_stems(raw)

    assert list(merged) == ["vocals", "drums", "bass", "other"]
    assert extras == ["guitar", "piano"]
    np.testing.assert_array_equal(merged["other"], raw["other"] + raw["guitar"] + raw["piano"])
    np.testing.assert_array_equal(merged["vocals"], raw["vocals"])
    assert all(stem.dtype == np.float32 for stem in merged.values())


def test_soma_ignora_maiusculas_e_aceita_mono() -> None:
    mono = noise(1.0)[:, 0]

    merged, extras = child.merge_into_app_stems(
        {"Vocals": mono, "Drums": mono, "Bass": mono, "Other": mono}
    )

    assert extras == []
    assert merged["vocals"].shape == (SR, 2)


def test_modelo_sem_um_dos_4_stems_falha() -> None:
    audio = noise(1.0)

    with pytest.raises(ValueError, match="bass"):
        child.merge_into_app_stems({"vocals": audio, "drums": audio, "other": audio})


# --- teto comum ------------------------------------------------------------------


def test_teto_nao_dispara_abaixo_de_0_999() -> None:
    stems = {"vocals": noise(1.0, peak=0.998), "other": noise(1.0, peak=0.5, seed=1)}

    result, gain = child.apply_ceiling(stems)

    assert gain == 1.0
    assert result["vocals"] is stems["vocals"]


def test_teto_aplica_o_mesmo_ganho_nos_4() -> None:
    audio = noise(2.0, peak=0.9)
    merged, _ = child.merge_into_app_stems(six_stems(audio, extra=0.5))
    peak = max(float(np.max(np.abs(stem))) for stem in merged.values())
    assert peak > proto.CEILING  # other = (0,5 + 1 + 1,5) vezes 0,9 = 2,7

    result, gain = child.apply_ceiling(merged)

    assert gain == pytest.approx(proto.CEILING / peak)
    new_peak = max(float(np.max(np.abs(stem))) for stem in result.values())
    assert new_peak == pytest.approx(proto.CEILING, abs=1e-6)
    for name, stem in merged.items():
        np.testing.assert_allclose(result[name], stem * gain, rtol=1e-6, atol=1e-7)
        assert result[name].dtype == np.float32


# --- dispositivo ------------------------------------------------------------------


def test_mensagem_de_cuda_ausente_com_driver_antigo() -> None:
    detail = child.cuda_unavailable_detail(
        ["CUDA initialization: The NVIDIA driver on your system is too old"]
    )

    assert "driver da NVIDIA antigo demais" in detail
    assert "too old" in detail
    assert child.cuda_unavailable_detail([]) == (
        "CUDA pedida, mas torch.cuda.is_available() é falso"
    )


# --- entrada e saída ------------------------------------------------------------


def test_le_mono_como_estereo_e_grava_float(tmp_path: Path) -> None:
    mono = noise(0.5)[:, 0]
    sf.write(tmp_path / "in.wav", mono, SR, subtype="FLOAT")

    audio = child.read_input(tmp_path / "in.wav")
    child.write_stems({name: audio for name in child.APP_STEMS}, tmp_path / "out")

    assert audio.shape == (SR // 2, 2)
    for name in ("vocals", "drums", "bass", "other"):
        info = sf.info(tmp_path / "out" / f"{name}.wav")
        assert (info.samplerate, info.channels, info.subtype) == (SR, 2, "FLOAT")


def test_taxa_errada_falha(tmp_path: Path) -> None:
    sf.write(tmp_path / "in.wav", noise(0.5), 48000)

    with pytest.raises(ValueError, match="48000"):
        child.read_input(tmp_path / "in.wav")


# --- fluxo completo, com um Separator falso em processo ---------------------------


class InProcessSeparator:
    def __init__(self, device: str = "cpu", extra: float = 0.1) -> None:
        self.torch_device = type("Device", (), {"type": device})()
        self.extra = extra
        self.frames: list[int] = []
        self.calls: list[str] = []

    def download_model_files(self, model: str) -> None:
        self.calls.append(f"download {model}")

    def load_model(self, model_filename: str) -> None:
        self.calls.append(f"load {model_filename}")

    def separate_numpy(self, audio: np.ndarray, sample_rate: int) -> dict[str, np.ndarray]:
        assert sample_rate == SR
        self.frames.append(audio.shape[0])
        return six_stems(audio, self.extra)


def run_child(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    separator: InProcessSeparator,
    *,
    seconds: float = 1.0,
    peak: float = 0.5,
    device: str = "cpu",
) -> tuple[int, Path]:
    monkeypatch.setattr(child, "new_separator", lambda *_args: separator)
    monkeypatch.setattr(child, "check_cuda", lambda: None)
    sf.write(tmp_path / "input.wav", noise(seconds, peak=peak), SR, subtype="FLOAT")
    out = tmp_path / "out"
    code = child.main(
        [
            "separate",
            "--input",
            str(tmp_path / "input.wav"),
            "--out-dir",
            str(out),
            "--device",
            device,
            "--overlap",
            "8",
            "--model",
            "BS-Roformer-SW.ckpt",
            "--models-dir",
            str(tmp_path / "models"),
        ]
    )
    return code, out


def result_line(output: str) -> dict[str, Any]:
    lines = [line for line in output.splitlines() if line.startswith(proto.RESULT_PREFIX)]
    assert len(lines) == 1, output
    data: dict[str, Any] = json.loads(lines[0].removeprefix(proto.RESULT_PREFIX))
    return data


def test_1_s_de_entrada_sai_com_1_s(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    separator = InProcessSeparator()

    code, out = run_child(tmp_path, monkeypatch, separator)

    assert code == 0
    assert separator.frames == [10 * SR]  # o modelo viu 10 s
    for name in child.APP_STEMS:
        assert sf.info(out / f"{name}.wav").frames == SR
    captured = capsys.readouterr()
    result = result_line(captured.out)
    assert (result["device"], result["gain"]) == ("cpu", 1.0)
    assert result["seconds"] >= 0
    assert f"{proto.STAGE_PREFIX}{proto.STAGE_SEPARATING}" in captured.err
    assert separator.calls == ["download BS-Roformer-SW.ckpt", "load BS-Roformer-SW.ckpt"]


def test_soma_alta_desce_os_4_pelo_mesmo_ganho(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    code, out = run_child(tmp_path, monkeypatch, InProcessSeparator(extra=0.5), peak=0.9)

    assert code == 0
    gain = result_line(capsys.readouterr().out)["gain"]
    assert gain == pytest.approx(proto.CEILING / (0.9 * 6 * 0.5), rel=1e-4)
    stems = {name: sf.read(out / f"{name}.wav", dtype="float32")[0] for name in child.APP_STEMS}
    assert max(float(np.max(np.abs(s))) for s in stems.values()) <= proto.CEILING + 1e-6
    # A proporção entre os stems continua a mesma (o preset "Original" não muda).
    ratio = np.max(np.abs(stems["vocals"])) / np.max(np.abs(stems["drums"]))
    assert ratio == pytest.approx(0.4 / 0.3, rel=1e-4)


def test_cuda_pedida_e_separador_na_cpu_e_erro(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    code, out = run_child(tmp_path, monkeypatch, InProcessSeparator(device="cpu"), device="cuda")

    assert code == proto.EXIT_CUDA_UNAVAILABLE
    err = capsys.readouterr().err
    assert f"{proto.ERROR_PREFIX}{proto.ERROR_CUDA_UNAVAILABLE}: " in err
    assert "CUDA pedida" in err
    assert not out.exists() or not any(out.glob("*.wav"))


def test_download_que_falha_vira_model_unavailable(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    separator = InProcessSeparator()

    def broken(model: str) -> None:
        raise RuntimeError("Failed to download BS-Roformer-SW.ckpt from any source")

    separator.download_model_files = broken  # type: ignore[method-assign]

    code, _ = run_child(tmp_path, monkeypatch, separator)

    assert code == proto.EXIT_MODEL_UNAVAILABLE
    err = capsys.readouterr().err
    assert f"{proto.ERROR_PREFIX}{proto.ERROR_MODEL_UNAVAILABLE}: " in err
    assert f"{proto.STAGE_PREFIX}{proto.STAGE_DOWNLOADING}" in err


def test_argumentos_do_filho() -> None:
    args = child.build_parser().parse_args(
        ["fetch", "--model", "m.ckpt", "--models-dir", "modelos"]
    )

    assert args == argparse.Namespace(command="fetch", model="m.ckpt", models_dir=Path("modelos"))
