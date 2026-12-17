"""Configuração da aplicação, lida de variáveis de ambiente e do `.env`."""

import json
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

from app.domain.cloud import DEFAULT_UPLOAD_CHUNK, UPLOAD_CHUNK_ALIGN

BACKEND_DIR = Path(__file__).resolve().parent.parent
REPO_DIR = BACKEND_DIR.parent
# Gerado só dentro do zip da release por scripts/package.sh (ignorado no git). Ausente em dev.
EMBEDDED_DEFAULTS_FILE = Path(__file__).resolve().parent / "embedded_defaults.json"


def _embedded_google_secret() -> str:
    try:
        data = json.loads(EMBEDDED_DEFAULTS_FILE.read_text(encoding="utf-8"))
        value = data.get("google_oauth_client_secret", "")
    except (OSError, ValueError, AttributeError):
        return ""
    return value.strip() if isinstance(value, str) else ""


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        # Arquivos posteriores têm precedência: backend/.env sobrescreve o da raiz.
        env_file=(REPO_DIR / ".env", BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    host: str = "127.0.0.1"
    port: int = 8010
    log_level: str = "INFO"
    cors_origins: list[str] = []
    # Build do frontend servido pelo backend (produção). Vazio = não serve (dev usa o Vite).
    serve_frontend_dir: Path | None = None
    storage_root: Path = Path("storage")
    # Vazio = SQLite em <STORAGE_ROOT>/stemma.db.
    database_url: str = ""
    ffmpeg_bin: str = "ffmpeg"
    # Runtimes JS que o yt-dlp pode usar no YouTube, em ordem de preferência.
    ytdlp_js_runtime: Annotated[list[str], NoDecode] = ["deno", "node"]
    # Cookies exportados do navegador (formato Netscape), para quando o YouTube pede login.
    ytdlp_cookie_file: Path | None = None
    # Separação (ADR 0031): BS-RoFormer SW pelo audio-separator, num processo filho com o
    # mesmo Python do app.
    separation_model: str = "BS-Roformer-SW.ckpt"
    # auto = tenta cuda e cai para cpu se a GPU falhar.
    separation_device: Literal["auto", "cuda", "cpu"] = "auto"
    # Sobreposição dos blocos do modelo (8 = o padrão do modelo).
    separation_overlap: int = Field(default=8, ge=1)
    # Vazio = <STORAGE_ROOT>/cache/models: na pasta de dados, sobrevive às atualizações.
    separation_models_dir: Path | None = None
    # Vazio = <STORAGE_ROOT>/cache/torch (cache do torch no processo filho).
    torch_home: Path | None = None
    # Timeouts dos subprocessos, em segundos.
    download_timeout_s: float = Field(default=600, gt=0)
    separation_timeout_s: float = Field(default=1800, gt=0)
    ffmpeg_timeout_s: float = Field(default=300, gt=0)
    # Pipeline falso: simula download/separação sem yt-dlp nem separador (para o frontend).
    stemma_fake_pipeline: bool = False
    fake_pipeline_seconds: float = Field(default=20.0, gt=0)
    # Demo dos prints (docs/demo): com o pipeline falso, a busca devolve os resultados fixos
    # deste arquivo (`app.cli demo-seed` carrega as músicas dele).
    demo_fixture: Path | None = None
    # Tentativas de um job interrompido (servidor caiu no meio) antes de falhar.
    job_max_attempts: int = Field(default=2, ge=1)
    # Atualização pelo app (ADR 0015). Tarefa agendada que roda o instalador da versão nova;
    # vazio = sem atualização pelo app (dev, CI). O instalador grava `\Stemma\Atualizar`.
    update_task: str = ""
    schtasks_bin: str = "schtasks"
    # Repositório cujas releases são consultadas (e de onde a tarefa baixa o instalador).
    update_repo: str = "Arthur-Luciani/stemma"
    # Só para ensaio: URL da lista de releases no lugar da API do GitHub (aceita file://).
    update_releases_url: str = ""
    update_check_ttl_s: float = Field(default=3600, gt=0)
    # Atualização do yt-dlp (ADR 0016): tarefa agendada (diária e sob demanda) que atualiza só o
    # yt-dlp do venv no ar; vazio = sem atualização pelo app. O instalador grava
    # `\Stemma\AtualizarYtDlp`.
    ytdlp_update_task: str = ""
    # Só para ensaio: URL do JSON do yt-dlp no PyPI (aceita file://).
    ytdlp_releases_url: str = ""
    # Curto: quando o YouTube quebra, a correção do yt-dlp costuma sair em horas.
    ytdlp_check_ttl_s: float = Field(default=3600, gt=0)
    # Capa do álbum (ADR 0025). As URLs só mudam em ensaio (um MusicBrainz falso).
    musicbrainz_url: str = "https://musicbrainz.org"
    coverart_url: str = "https://coverartarchive.org"
    itunes_url: str = "https://itunes.apple.com"
    # Quadros do vídeo no Trocar capa (`/vi/<id>/hq1.jpg`).
    youtube_images_url: str = "https://i.ytimg.com"
    # Nota mínima (0–100) da gravação no MusicBrainz para aceitar o álbum.
    album_min_score: int = Field(default=90, ge=0, le=100)
    # Prazo da busca no job, contado do fim do download (roda enquanto o separador trabalha).
    album_search_timeout_s: float = Field(default=30, gt=0)
    # Imagem do aparelho no Trocar capa: o maior arquivo aceito.
    cover_upload_max_bytes: int = Field(default=10 * 1024 * 1024, gt=0)
    # Prévia de 30 s no Adicionar (#79): trecho do começo baixado pelo yt-dlp numa pasta
    # temporária, apagado no prazo ou quando o total passa do limite (as mais antigas primeiro).
    preview_seconds: int = Field(default=30, ge=5, le=120)
    preview_timeout_s: float = Field(default=45, gt=0)
    preview_ttl_s: float = Field(default=15 * 60, gt=0)
    preview_max_bytes: int = Field(default=200 * 1024 * 1024, gt=0)
    preview_sweep_interval_s: float = Field(default=60, gt=0)
    # Retenção em disco. Mínimo 1: o backup mais novo (o da última atualização) nunca sai.
    backups_keep: int = Field(default=5, ge=1)
    # Exports prontos guardados por sessão (os mais recentes).
    exports_keep: int = Field(default=5, ge=1)
    # Biblioteca na nuvem (ADR 0030). Cliente OAuth "TVs and Limited Input devices" do projeto
    # do mantenedor. O secret nunca entra no repositório: vem do env/`.env` (override local) ou,
    # na release oficial, de `app/embedded_defaults.json`. Sem ID ou sem secret, a tela de nuvem
    # mostra "indisponível nesta instalação".
    google_oauth_client_id: str = (
        "635794756438-9qsqubvknk7jfj7rsiocpbk5qnq2avrl.apps.googleusercontent.com"
    )
    google_oauth_client_secret: str = ""
    # As URLs só mudam em ensaio (Google falso nos testes).
    google_oauth_url: str = "https://oauth2.googleapis.com"
    google_drive_api_url: str = "https://www.googleapis.com/drive/v3"
    google_drive_upload_url: str = "https://www.googleapis.com/upload/drive/v3"
    # Onde fica o refresh token: auto = DPAPI no Windows e nenhum fora dele; plain = arquivo em
    # texto puro em <STORAGE_ROOT>/secrets (só para dev fora do Windows).
    cloud_token_store: Literal["auto", "dpapi", "plain"] = "auto"
    # Timeout de cada requisição ao Google (não do arquivo inteiro).
    cloud_http_timeout_s: float = Field(default=60, gt=0)
    # Pedaço do upload resumable: múltiplo de 256 KiB (exigência do Drive).
    cloud_upload_chunk_bytes: int = Field(default=DEFAULT_UPLOAD_CHUNK, gt=0)
    # Backups do banco guardados no Drive; os mais antigos vão para a lixeira do Drive.
    cloud_backups_keep: int = Field(default=7, ge=1)
    # Backup automático: espera a biblioteca parar de mudar, no máximo 1 por hora e 1 por dia
    # em todo caso.
    cloud_backup_quiet_s: float = Field(default=10 * 60, gt=0)
    cloud_backup_min_interval_s: float = Field(default=60 * 60, gt=0)
    cloud_backup_max_age_s: float = Field(default=24 * 60 * 60, gt=0)
    cloud_reconcile_interval_s: float = Field(default=6 * 60 * 60, gt=0)
    # Intervalo do agendador que confere se é hora de backup/reconciliação.
    cloud_scheduler_interval_s: float = Field(default=60, gt=0)
    # Música usada há menos que isto nunca é liberada do PC (ADR 0030, regra 3): é o "tocando".
    cloud_evict_grace_s: float = Field(default=30 * 60, ge=0)

    @field_validator("ytdlp_js_runtime", mode="before")
    @classmethod
    def _split_runtimes(cls, value: object) -> object:
        # No .env: `deno,node` (separado por vírgula).
        if isinstance(value, str):
            return [part.strip() for part in value.split(",") if part.strip()]
        return value

    @field_validator("cloud_upload_chunk_bytes")
    @classmethod
    def _chunk_aligned(cls, value: int) -> int:
        if value % UPLOAD_CHUNK_ALIGN:
            raise ValueError("CLOUD_UPLOAD_CHUNK_BYTES precisa ser múltiplo de 256 KiB")
        return value

    @field_validator(
        "ytdlp_cookie_file",
        "torch_home",
        "separation_models_dir",
        "serve_frontend_dir",
        mode="before",
    )
    @classmethod
    def _empty_path(cls, value: object) -> object:
        return None if value == "" else value

    @field_validator("storage_root", "serve_frontend_dir")
    @classmethod
    def _resolve_from_repo(cls, value: Path | None) -> Path | None:
        # Relativo à raiz do repo, não ao diretório de trabalho do processo.
        if value is None or value.is_absolute():
            return value
        return (REPO_DIR / value).resolve()

    @model_validator(mode="after")
    def _default_database_url(self) -> "Settings":
        if not self.database_url:
            self.database_url = f"sqlite:///{(self.storage_root / 'stemma.db').as_posix()}"
        if self.torch_home is None:
            self.torch_home = self.storage_root / "cache" / "torch"
        if self.separation_models_dir is None:
            self.separation_models_dir = self.storage_root / "cache" / "models"
        if not self.google_oauth_client_secret:
            self.google_oauth_client_secret = _embedded_google_secret()
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
