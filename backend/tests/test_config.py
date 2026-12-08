from pathlib import Path

import pytest

from app.config import REPO_DIR, Settings


def test_storage_root_relativo_resolve_a_partir_do_repo(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.chdir(Path(__file__).parent)
    monkeypatch.setenv("STORAGE_ROOT", "dados")

    assert Settings(_env_file=None).storage_root == (REPO_DIR / "dados").resolve()


def test_storage_root_absoluto_e_mantido(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setenv("STORAGE_ROOT", str(tmp_path))

    assert Settings(_env_file=None).storage_root == tmp_path


def test_runtimes_js_separados_por_virgula(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("YTDLP_JS_RUNTIME", "node, deno")

    assert Settings(_env_file=None).ytdlp_js_runtime == ["node", "deno"]


def test_torch_home_padrao_fica_no_storage(tmp_path: Path) -> None:
    settings = Settings(_env_file=None, storage_root=tmp_path)

    assert settings.torch_home == tmp_path / "cache" / "torch"
    assert settings.ytdlp_cookie_file is None


def test_retencao_padrao_e_minimo_de_um(monkeypatch: pytest.MonkeyPatch) -> None:
    settings = Settings(_env_file=None)
    assert (settings.backups_keep, settings.exports_keep) == (5, 5)

    monkeypatch.setenv("BACKUPS_KEEP", "0")
    with pytest.raises(ValueError):
        Settings(_env_file=None)


def _embutir(monkeypatch: pytest.MonkeyPatch, tmp_path: Path, conteudo: str | None) -> None:
    from app import config

    arquivo = tmp_path / "embedded_defaults.json"
    if conteudo is not None:
        arquivo.write_text(conteudo, encoding="utf-8")
    monkeypatch.setattr(config, "EMBEDDED_DEFAULTS_FILE", arquivo)
    monkeypatch.delenv("GOOGLE_OAUTH_CLIENT_SECRET", raising=False)


def test_secret_google_vazio_sem_arquivo_embutido_e_sem_env(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    _embutir(monkeypatch, tmp_path, None)

    assert Settings(_env_file=None).google_oauth_client_secret == ""


def test_secret_google_vem_do_arquivo_embutido(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    _embutir(monkeypatch, tmp_path, '{"google_oauth_client_secret": "embutido"}')

    assert Settings(_env_file=None).google_oauth_client_secret == "embutido"


def test_secret_google_env_vence_o_arquivo_embutido(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    _embutir(monkeypatch, tmp_path, '{"google_oauth_client_secret": "embutido"}')
    monkeypatch.setenv("GOOGLE_OAUTH_CLIENT_SECRET", "do-env")

    assert Settings(_env_file=None).google_oauth_client_secret == "do-env"


def test_secret_google_dotenv_vence_o_arquivo_embutido(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    _embutir(monkeypatch, tmp_path, '{"google_oauth_client_secret": "embutido"}')
    dotenv = tmp_path / ".env"
    dotenv.write_text("GOOGLE_OAUTH_CLIENT_SECRET=do-dotenv\n", encoding="utf-8")

    assert Settings(_env_file=dotenv).google_oauth_client_secret == "do-dotenv"


def test_secret_google_arquivo_embutido_invalido_vira_vazio(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    _embutir(monkeypatch, tmp_path, "não é json")

    assert Settings(_env_file=None).google_oauth_client_secret == ""
