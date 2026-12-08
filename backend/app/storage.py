"""Helper único de paths do `STORAGE_ROOT`.

O banco guarda só paths **relativos** (POSIX) ao `STORAGE_ROOT`; tudo que vira path absoluto
passa por `Storage.resolve`, que também garante que o resultado não escapa da raiz.
"""

import uuid
from pathlib import Path, PurePosixPath

from app.domain.errors import AppError

SESSIONS_DIR = "sessions"
BACKUPS_DIR = "backups"
# Prévias de 30 s do Adicionar (#79): pasta temporária própria, varrida sozinha.
PREVIEWS_DIR = "previews"


class Storage:
    def __init__(self, root: Path) -> None:
        self.root = root.resolve()

    def resolve(self, rel: str | PurePosixPath) -> Path:
        rel_path = PurePosixPath(rel)
        if rel_path.is_absolute() or ":" in str(rel_path) or "\\" in str(rel_path):
            raise _invalid_path(rel)
        path = (self.root / rel_path).resolve()
        if path == self.root or not path.is_relative_to(self.root):
            raise _invalid_path(rel)
        return path

    def relative(self, path: Path) -> str:
        """Inverso de `resolve`: path absoluto dentro da raiz → string relativa POSIX."""
        resolved = path.resolve()
        if resolved == self.root or not resolved.is_relative_to(self.root):
            raise _invalid_path(str(path))
        return resolved.relative_to(self.root).as_posix()

    @staticmethod
    def preview_dir(preview_id: str) -> str:
        """Uma prévia de 30 s (#79); apagada pelo prazo, pelo limite de tamanho ou pelo app."""
        return f"{PREVIEWS_DIR}/{preview_id}"

    # --- layout de uma sessão (ADR 0010); tudo relativo ao STORAGE_ROOT -----------

    @staticmethod
    def session_dir(session_id: uuid.UUID) -> str:
        return f"{SESSIONS_DIR}/{session_id}"

    @classmethod
    def raw_dir(cls, session_id: uuid.UUID) -> str:
        """Download em andamento, thumb e peaks da espera; apagado ao fim do processamento. O
        áudio sai daqui para `source/` assim que o download termina (#153)."""
        return f"{cls.session_dir(session_id)}/raw"

    @classmethod
    def source_peaks(cls, session_id: uuid.UUID) -> str:
        """Peaks do áudio baixado (ADR 0026), para a tela de espera. Mora em `raw/`: some ao fim
        do processamento."""
        return f"{cls.raw_dir(session_id)}/source.peaks.json"

    @classmethod
    def source_dir(cls, session_id: uuid.UUID) -> str:
        """Áudio original, como veio do download (#153). Fica guardado: é dele que se separa de
        novo. Sai ao excluir a sessão ou ao trocar o vídeo."""
        return f"{cls.session_dir(session_id)}/source"

    @classmethod
    def source_audio(cls, session_id: uuid.UUID, ext: str) -> str:
        """O arquivo do original; `ext` sem ponto (`webm`, `m4a`...)."""
        return f"{cls.source_dir(session_id)}/source.{ext}"

    @classmethod
    def work_dir(cls, session_id: uuid.UUID) -> str:
        """Saída temporária da separação (WAVs, em `work/separation/`); apagada ao fim do
        processamento."""
        return f"{cls.session_dir(session_id)}/work"

    @classmethod
    def stems_dir(cls, session_id: uuid.UUID) -> str:
        return f"{cls.session_dir(session_id)}/stems"

    @classmethod
    def stem_audio(cls, session_id: uuid.UUID, stem: str, ext: str) -> str:
        """O áudio de um stem; `ext` sem ponto: `webm` (Opus, #167) ou `mp3` (sessões antigas).
        Quem toca ou exporta lê o caminho do banco, nunca monta a extensão."""
        return f"{cls.stems_dir(session_id)}/{stem}.{ext}"

    @classmethod
    def stem_peaks(cls, session_id: uuid.UUID, stem: str) -> str:
        return f"{cls.stems_dir(session_id)}/{stem}.peaks.json"

    @classmethod
    def cover_panel(cls, session_id: uuid.UUID) -> str:
        """Painel grande da capa em LED (ADR 0021); o ícone fica no banco."""
        return f"{cls.session_dir(session_id)}/cover.json"

    @classmethod
    def cover_auto(cls, session_id: uuid.UUID) -> str:
        """Ícone e painel da capa automática (ADR 0025): "Voltar para a automática" sem rede."""
        return f"{cls.session_dir(session_id)}/cover.auto.json"

    @classmethod
    def cover_upload(cls, session_id: uuid.UUID) -> str:
        """Prévia da imagem do aparelho, até ser escolhida (só as grades, nunca a imagem)."""
        return f"{cls.session_dir(session_id)}/cover.upload.json"

    @classmethod
    def exports_dir(cls, session_id: uuid.UUID) -> str:
        return f"{cls.session_dir(session_id)}/exports"

    @classmethod
    def export_file(cls, session_id: uuid.UUID, export_id: uuid.UUID, ext: str) -> str:
        return f"{cls.exports_dir(session_id)}/{export_id}.{ext}"


def _invalid_path(rel: object) -> AppError:
    return AppError("invalid_storage_path", f"Caminho fora da pasta de dados: {rel}", 500)
