"""Prévia de 30 s no Adicionar (#79): o começo do áudio baixado pelo yt-dlp, sem escolher o vídeo.

- Fora da fila de jobs: roda no próprio pedido da API, com timeout curto, e nunca atrasa uma
  separação. Se o cliente desiste, o subprocess é morto (`CancelToken`).
- Nada fica guardado por muito tempo: pasta temporária própria (`previews/<id>/`), apagada pelo
  app ao sair do Adicionar, pelo prazo (`preview_ttl_s`, contado do último uso) e pelo limite de
  tamanho total (`preview_max_bytes`, as mais antigas saem primeiro). A varredura roda na subida
  do serviço, a cada `preview_sweep_interval_s` e depois de cada prévia nova.
- O id é o hash do link: a mesma prévia tocada de novo dentro do prazo não baixa outra vez.
"""

import hashlib
import logging
import os
import re
import shutil
import threading
import time
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Protocol

from app.domain.errors import AppError, InvalidInputError, NotFoundError
from app.pipeline.download import PREVIEW_STEM, find_downloaded, looks_like_url
from app.pipeline.proc import Attachable
from app.pipeline.queue import JobCancelledError
from app.schemas.previews import PreviewOut
from app.storage import PREVIEWS_DIR, Storage

logger = logging.getLogger(__name__)

PREVIEW_ID_LENGTH = 16
PREVIEW_ID_PATTERN = rf"^[0-9a-f]{{{PREVIEW_ID_LENGTH}}}$"
_PREVIEW_ID_RE = re.compile(PREVIEW_ID_PATTERN)
# Tipo do arquivo servido ao `<audio>`, pela extensão que o yt-dlp gravou.
_MEDIA_TYPES = {
    ".m4a": "audio/mp4",
    ".mp4": "audio/mp4",
    ".webm": "audio/webm",
    ".opus": "audio/ogg",
    ".ogg": "audio/ogg",
    ".mp3": "audio/mpeg",
    ".aac": "audio/aac",
}


class PreviewDownloader(Protocol):
    def download_preview(
        self, url: str, dest_dir: Path, *, seconds: int, timeout: float, ctx: Attachable
    ) -> Path: ...


@dataclass(frozen=True)
class PreviewEntry:
    """Uma pasta de prévia vista pela varredura."""

    name: str
    last_used: float
    size: int


@dataclass
class SweepReport:
    removed: list[str] = field(default_factory=list)
    freed_bytes: int = 0


def preview_id(source_url: str) -> str:
    return hashlib.sha256(source_url.strip().encode("utf-8")).hexdigest()[:PREVIEW_ID_LENGTH]


def select_previews_to_remove(
    entries: Iterable[PreviewEntry],
    *,
    now: float,
    ttl_s: float,
    max_bytes: int,
    keep: Iterable[str] = (),
) -> list[str]:
    """As prévias que saem: as vencidas e, se o resto passa de `max_bytes`, as mais antigas até
    caber. As de `keep` (baixando agora) nunca saem, mas contam no total."""
    kept = set(keep)
    removed: list[str] = []
    total = 0
    alive: list[PreviewEntry] = []
    for entry in entries:
        if entry.name in kept:
            total += entry.size
        elif entry.last_used < now - ttl_s:
            removed.append(entry.name)
        else:
            alive.append(entry)
    alive.sort(key=lambda e: (e.last_used, e.name), reverse=True)
    for entry in alive:
        if total + entry.size > max_bytes:
            removed.append(entry.name)
        else:
            total += entry.size
    return removed


class PreviewService:
    """Uma instância por app (em `app.state`): guarda as prévias em andamento."""

    def __init__(
        self,
        storage: Storage,
        downloader: PreviewDownloader,
        *,
        seconds: int,
        timeout_s: float,
        ttl_s: float,
        max_bytes: int,
        clock: Callable[[], float] = time.time,
    ) -> None:
        self.storage = storage
        self.downloader = downloader
        self.seconds = seconds
        self.timeout_s = timeout_s
        self.ttl_s = ttl_s
        self.max_bytes = max_bytes
        self.clock = clock
        self._lock = threading.Lock()
        # Prévias baixando agora (a varredura não mexe nelas) e o lock de cada uma.
        self._active: dict[str, int] = {}
        self._locks: dict[str, threading.Lock] = {}

    @property
    def root(self) -> Path:
        return self.storage.root / PREVIEWS_DIR

    # --- prévia ------------------------------------------------------------

    def create(self, source_url: str, ctx: Attachable) -> PreviewOut:
        if not looks_like_url(source_url.strip()):
            raise InvalidInputError("invalid_preview_url", "Link de vídeo inválido.")
        pid = preview_id(source_url)
        folder = self.storage.resolve(Storage.preview_dir(pid))
        with self._using(pid) as lock, lock:
            found = find_downloaded(folder, PREVIEW_STEM) if folder.is_dir() else None
            if found is not None:
                # Tocada de novo: o prazo conta do último uso. Marcada como em uso antes de
                # olhar, ela não sai na varredura; se saiu um instante antes, baixa de novo.
                try:
                    self._touch(folder)
                except FileNotFoundError:
                    found = None
                else:
                    return PreviewOut(id=pid)
            self._remove_folder(folder)
            try:
                self.downloader.download_preview(
                    source_url.strip(),
                    folder,
                    seconds=self.seconds,
                    timeout=self.timeout_s,
                    ctx=ctx,
                )
            except JobCancelledError as exc:
                self._remove_folder(folder)
                raise AppError("preview_cancelled", "Prévia cancelada.", 409) from exc
            except BaseException:
                self._remove_folder(folder)
                raise
            self._touch(folder)
        try:
            self.sweep()
        except Exception:  # pragma: no cover - a prévia já está pronta; a varredura volta
            logger.exception("Falha ao varrer as prévias")
        return PreviewOut(id=pid)

    def audio(self, pid: str) -> tuple[Path, str]:
        """O arquivo da prévia e o tipo dele (para o `Content-Type`)."""
        folder = self._folder(pid)
        found = find_downloaded(folder, PREVIEW_STEM) if folder.is_dir() else None
        if found is None:
            raise NotFoundError("preview_not_found", "Esta prévia não existe mais.")
        return found, _MEDIA_TYPES.get(found.suffix.lower(), "application/octet-stream")

    def delete(self, pid: str) -> None:
        """Apaga a prévia (o app sai do Adicionar ou escolheu o vídeo). Não existir é ok."""
        folder = self._folder(pid)
        with self._lock:
            if pid in self._active:
                # Ainda baixando: a varredura apaga depois, pelo prazo.
                return
        self._remove_folder(folder)

    # --- varredura ---------------------------------------------------------

    def sweep(self) -> SweepReport:
        report = SweepReport()
        root = self.root
        if not root.is_dir():
            return report
        with self._lock:
            active = set(self._active)
        entries: list[PreviewEntry] = []
        for path in root.iterdir():
            if path.name in active:
                # Baixando agora: conta no total, mas não sai nem é medida pela metade.
                entries.append(PreviewEntry(path.name, self.clock(), _size(path)))
                continue
            if not path.is_dir() or not _PREVIEW_ID_RE.match(path.name):
                # Sobra que não é prévia (arquivo solto, nome estranho): a pasta é só delas.
                size = _size(path)
                if self._remove_folder(path):
                    report.removed.append(path.name)
                    report.freed_bytes += size
                continue
            entries.append(PreviewEntry(path.name, _mtime(path), _size(path)))
        sizes = {e.name: e.size for e in entries}
        for name in select_previews_to_remove(
            entries, now=self.clock(), ttl_s=self.ttl_s, max_bytes=self.max_bytes, keep=active
        ):
            # Confere de novo com o lock: uma prévia que voltou a ser usada agora fica.
            with self._lock:
                if name in self._active:
                    continue
                removed = self._remove_folder(root / name)
            if removed:
                report.removed.append(name)
                report.freed_bytes += sizes[name]
        if report.removed:
            logger.info("Prévias apagadas: %d (%d bytes)", len(report.removed), report.freed_bytes)
        return report

    # --- interno -----------------------------------------------------------

    def _folder(self, pid: str) -> Path:
        if not _PREVIEW_ID_RE.match(pid):
            raise NotFoundError("preview_not_found", "Esta prévia não existe mais.")
        return self.storage.resolve(Storage.preview_dir(pid))

    def _using(self, pid: str) -> "_Using":
        return _Using(self, pid)

    def _touch(self, folder: Path) -> None:
        now = self.clock()
        os.utime(folder, (now, now))

    @staticmethod
    def _remove_folder(path: Path) -> bool:
        if not path.exists():
            return False
        try:
            if path.is_dir():
                shutil.rmtree(path)
            else:
                path.unlink()
        except OSError:
            # No Windows, um arquivo sendo tocado fica preso: sai na próxima varredura.
            logger.warning("Não deu para apagar a prévia %s", path, exc_info=True)
            return False
        return True


class _Using:
    """Marca a prévia como em andamento e entrega o lock dela (um download por link)."""

    def __init__(self, service: PreviewService, pid: str) -> None:
        self.service = service
        self.pid = pid

    def __enter__(self) -> threading.Lock:
        service = self.service
        with service._lock:
            service._active[self.pid] = service._active.get(self.pid, 0) + 1
            return service._locks.setdefault(self.pid, threading.Lock())

    def __exit__(self, *_: object) -> None:
        service = self.service
        with service._lock:
            count = service._active[self.pid] - 1
            if count:
                service._active[self.pid] = count
            else:
                del service._active[self.pid]
                service._locks.pop(self.pid, None)


class PreviewJanitor:
    """Varre as prévias na subida do serviço e a cada `interval_s` (sem depender do `cleanup`)."""

    def __init__(self, service: PreviewService, interval_s: float) -> None:
        self.service = service
        self.interval_s = interval_s
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        self._stop.clear()
        self._thread = threading.Thread(target=self._run, name="previews", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread is not None:
            self._thread.join(5)
            self._thread = None

    def _run(self) -> None:
        while True:
            try:
                self.service.sweep()
            except Exception:  # pragma: no cover - rede de segurança
                logger.exception("Falha ao varrer as prévias")
            if self._stop.wait(self.interval_s):
                return


def _mtime(path: Path) -> float:
    """Último uso: a pasta é tocada a cada uso; os arquivos dentro, ao baixar. Arquivo que some
    no meio (o yt-dlp renomeando o `.part`) não conta."""
    newest = _stat(path, "st_mtime")
    for child in _children(path):
        newest = max(newest, _stat(child, "st_mtime"))
    return newest


def _size(path: Path) -> int:
    if not path.is_dir():
        return int(_stat(path, "st_size"))
    return sum(int(_stat(f, "st_size")) for f in _children(path, recursive=True) if f.is_file())


def _stat(path: Path, field: str) -> float:
    try:
        return float(getattr(path.stat(), field))
    except FileNotFoundError:
        return 0.0


def _children(path: Path, *, recursive: bool = False) -> list[Path]:
    try:
        return list(path.rglob("*") if recursive else path.iterdir())
    except FileNotFoundError:
        return []
