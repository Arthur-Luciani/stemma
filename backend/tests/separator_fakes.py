"""`audio_separator` e `torch` falsos para rodar o processo filho de verdade no CI (sem o grupo
`pipeline`): vão para o `PYTHONPATH` do filho, na frente de qualquer pacote instalado.

Comportamento conforme o ambiente:

- `FAKE_SEP_LOG`: arquivo onde cada chamada grava uma linha JSON;
- `FAKE_TORCH_CUDA=0`: `torch.cuda.is_available()` falso (com o aviso de driver antigo);
  `CUDA_VISIBLE_DEVICES=""` também esconde a GPU, como no torch de verdade;
- `FAKE_SEP_FORCE_CPU=1`: o `Separator` escolhe a CPU mesmo com a GPU à vista;
- `FAKE_SEP_FAIL_ON=cuda|cpu|all`: `load_model` falha com erro de CUDA (`FAKE_SEP_ERROR` troca
  a mensagem);
- `FAKE_SEP_DOWNLOAD=fail`: o download do modelo falha;
- `FAKE_SEP_MODEL_BYTES`: conteúdo do modelo baixado;
- `FAKE_SEP_GAIN`: ganho de guitarra, piano e outros (alto = soma acima de 0 dBFS);
- `FAKE_SEP_SLEEP`: segundos de espera no meio da separação;
- `FAKE_SEP_MISSING=1`: o pacote se comporta como não instalado.
"""

import textwrap
from pathlib import Path

import pytest

FAKE_TORCH = textwrap.dedent(
    """
    import os, warnings


    class cuda:
        @staticmethod
        def is_available():
            if os.environ.get("CUDA_VISIBLE_DEVICES") == "":
                return False
            if os.environ.get("FAKE_TORCH_CUDA") == "0":
                warnings.warn(
                    "CUDA initialization: The NVIDIA driver on your system is too old "
                    "(found version 11040)."
                )
                return False
            return True
    """
)

FAKE_SEPARATOR = textwrap.dedent(
    """
    import json, os, sys, time
    from pathlib import Path

    if os.environ.get("FAKE_SEP_MISSING") == "1":
        raise ModuleNotFoundError("No module named 'audio_separator'", name="audio_separator")

    import torch


    def log(**entry):
        with open(os.environ["FAKE_SEP_LOG"], "a", encoding="utf-8") as f:
            f.write(json.dumps(entry) + "\\n")


    class _Device:
        def __init__(self, type):
            self.type = type


    def bar(total):
        for done in range(0, total + 1, max(total // 2, 1)):
            pct = 100 * done // total
            sys.stderr.write(f"{pct:3d}%|####| {done}/{total} [00:01<00:01]\\r")
            sys.stderr.flush()


    class Separator:
        def __init__(
            self,
            log_level=20,
            model_file_dir="/tmp/audio-separator-models/",
            output_dir=None,
            normalization_threshold=0.9,
            sample_rate=44100,
            mdxc_params={
                "segment_size": 256,
                "override_model_segment_size": False,
                "batch_size": None,
                "overlap": None,
                "pitch_shift": 0,
            },
        ):
            self.model_file_dir = model_file_dir
            cuda = torch.cuda.is_available() and os.environ.get("FAKE_SEP_FORCE_CPU") != "1"
            self.torch_device = _Device("cuda" if cuda else "cpu")
            log(
                call="init",
                model_file_dir=model_file_dir,
                normalization_threshold=normalization_threshold,
                sample_rate=sample_rate,
                mdxc_params=mdxc_params,
                cuda_visible=os.environ.get("CUDA_VISIBLE_DEVICES"),
                device=self.torch_device.type,
            )

        def download_model_files(self, model):
            path = Path(self.model_file_dir) / model
            log(call="download", model=model, present=path.is_file())
            if path.is_file():
                return
            if os.environ.get("FAKE_SEP_DOWNLOAD") == "fail":
                raise RuntimeError(f"Failed to download {model} from any source")
            bar(4)  # a barra do download não pode virar progresso
            path.write_bytes(os.environ.get("FAKE_SEP_MODEL_BYTES", "modelo").encode())

        def load_model(self, model_filename):
            log(call="load", model=model_filename)
            fail_on = os.environ.get("FAKE_SEP_FAIL_ON", "")
            if fail_on in ("all", self.torch_device.type):
                raise RuntimeError(
                    os.environ.get(
                        "FAKE_SEP_ERROR", "CUDA out of memory. Tried to allocate 2.00 GiB"
                    )
                )

        def separate_numpy(self, audio, sample_rate):
            log(call="separate", frames=int(audio.shape[0]), sample_rate=sample_rate)
            bar(10)
            time.sleep(float(os.environ.get("FAKE_SEP_SLEEP", "0")))
            gain = float(os.environ.get("FAKE_SEP_GAIN", "0.1"))
            # Nomes com maiúsculas, para conferir que o filho não depende da grafia.
            return {
                "Vocals": audio * 0.4,
                "Drums": audio * 0.3,
                "Bass": audio * 0.2,
                "Guitar": audio * gain,
                "Piano": audio * gain,
                "Other": audio * gain,
            }
    """
)


def install_fakes(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """Instala os pacotes falsos no `PYTHONPATH` dos filhos; devolve o arquivo de log."""
    root = tmp_path / "fakemods"
    package = root / "audio_separator" / "separator"
    package.mkdir(parents=True)
    (root / "audio_separator" / "__init__.py").write_text("")
    (package / "__init__.py").write_text(FAKE_SEPARATOR)
    (root / "torch").mkdir()
    (root / "torch" / "__init__.py").write_text(FAKE_TORCH)
    log = tmp_path / "separator.log"
    log.touch()
    monkeypatch.setenv("PYTHONPATH", str(root))
    monkeypatch.setenv("FAKE_SEP_LOG", str(log))
    return log
