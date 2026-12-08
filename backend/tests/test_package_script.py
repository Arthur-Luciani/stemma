"""scripts/package.sh embute a credencial do Google só no pacote, nunca na árvore git."""

import json
import shutil
import subprocess
import zipfile
from pathlib import Path

import pytest

from app.config import REPO_DIR

pytestmark = pytest.mark.skipif(shutil.which("bash") is None, reason="precisa do bash")

EMBEDDED = "stemma-v0.0.0/backend/app/embedded_defaults.json"


def _empacotar(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, secret: str | None
) -> zipfile.ZipFile:
    # Repo falso: o script resolve a raiz a partir do próprio caminho.
    repo = tmp_path / "repo"
    (repo / "scripts").mkdir(parents=True)
    shutil.copy(REPO_DIR / "scripts" / "package.sh", repo / "scripts" / "package.sh")
    (repo / "backend" / "app").mkdir(parents=True)
    (repo / "backend" / "app" / "main.py").write_text("", encoding="utf-8")
    (repo / "frontend" / "dist").mkdir(parents=True)
    (repo / "frontend" / "dist" / "index.html").write_text("", encoding="utf-8")
    (repo / "deploy").mkdir()
    for nome in (".env.example", "README.md", "CHANGELOG.md", "LICENSE"):
        (repo / nome).write_text("", encoding="utf-8")

    monkeypatch.delenv("GOOGLE_OAUTH_CLIENT_SECRET", raising=False)
    if secret is not None:
        monkeypatch.setenv("GOOGLE_OAUTH_CLIENT_SECRET", secret)
    saida = tmp_path / "out"
    subprocess.run(
        ["bash", str(repo / "scripts" / "package.sh"), "v0.0.0", str(saida)],
        check=True,
        capture_output=True,
        text=True,
    )
    assert not (repo / "backend" / "app" / "embedded_defaults.json").exists()
    return zipfile.ZipFile(saida / "stemma-v0.0.0.zip")


def test_pacote_embute_o_secret_quando_definido(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    secret = 'a"b\\c'  # aspas e barra: o JSON tem que escapar
    with _empacotar(tmp_path, monkeypatch, secret) as pacote:
        dados = json.loads(pacote.read(EMBEDDED))

    assert dados == {"google_oauth_client_secret": secret}


@pytest.mark.parametrize("secret", [None, ""])
def test_pacote_sem_secret_nao_tem_o_arquivo(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, secret: str | None
) -> None:
    with _empacotar(tmp_path, monkeypatch, secret) as pacote:
        assert EMBEDDED not in pacote.namelist()
