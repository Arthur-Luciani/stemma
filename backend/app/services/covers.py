"""Trocar capa (ADR 0025): as opções de capa de uma música e a escolha do usuário.

A busca do álbum que nunca foi feita (músicas de antes da #81) acontece aqui, uma vez: o
resultado fica em `sessions.cover_album`. As imagens externas (Cover Art Archive, quadros do
YouTube) vêm pelo pipeline, com timeout; uma que falha só não aparece entre as opções.
"""

import base64
import logging
import uuid
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from typing import Protocol

from app.db.models import SessionModel
from app.domain.cloud import CloudFileKind
from app.domain.enums import CoverSource
from app.domain.errors import AppError, ConflictError, InvalidInputError, NotFoundError
from app.pipeline.album import AlbumSearch
from app.pipeline.audio import Ffmpeg
from app.pipeline.cover import (
    ICON_SIZE,
    AutoCover,
    CoverGrids,
    grids_from_bytes,
    read_auto,
    read_current,
    read_grids,
    save_auto,
    save_grids,
    write_cover,
)
from app.pipeline.frames import FRAMES
from app.pipeline.generated_cover import generate_cover, load_energy, style_name
from app.schemas.covers import (
    CoverChoice,
    CoverCurrentOut,
    CoverOptionOut,
    CoverOptionsOut,
    CoverPanelOut,
)
from app.services.cloud import enqueue_session_upload, mark_stale
from app.services.sessions import SessionService
from app.storage import Storage

logger = logging.getLogger(__name__)

FRAME_LABELS = {"1": "Início", "2": "Meio", "3": "Fim"}
_AUTO_LABELS = {
    CoverSource.ALBUM: "Capa do álbum",
    CoverSource.THUMB: "Thumb do vídeo",
    CoverSource.GENERATED: "Gerada da música",
    CoverSource.FRAME: "Quadro do vídeo",
    CoverSource.UPLOAD: "Imagem do aparelho",
}
# Tipos aceitos no upload, pelos primeiros bytes (o Content-Type do navegador não basta).
_MAGIC: tuple[tuple[bytes, int], ...] = ((b"\xff\xd8\xff", 0), (b"\x89PNG\r\n\x1a\n", 0))


class AlbumSource(Protocol):
    def search(self, artist: str, title: str) -> AlbumSearch | None: ...

    def front(self, release_id: str) -> bytes | None: ...


class FrameSource(Protocol):
    def frame(self, source_url: str, which: str) -> bytes | None: ...


def is_supported_image(data: bytes) -> bool:
    """JPEG, PNG ou WebP, pelos bytes mágicos."""
    if any(data[offset:].startswith(magic) for magic, offset in _MAGIC):
        return True
    return data[:4] == b"RIFF" and data[8:12] == b"WEBP"


def _icon_only(icon_b64: str) -> CoverGrids | None:
    """Sem `cover.json`: o ícone 16x16 também serve de painel (a prévia o amplia)."""
    try:
        icon = base64.b64decode(icon_b64, validate=True)
    except ValueError:
        return None
    if len(icon) != ICON_SIZE * ICON_SIZE * 3:
        return None
    return CoverGrids(icon=icon, panel=icon, panel_cols=ICON_SIZE, panel_rows=ICON_SIZE)


def _option(key: str, label: str, grids: CoverGrids) -> CoverOptionOut:
    kind, _, ref = key.partition(":")
    return CoverOptionOut(
        key=key,
        ref=ref if kind in ("album", "frame") else None,
        label=label,
        icon=grids.icon_b64,
        panel=CoverPanelOut(
            cols=grids.panel_cols,
            rows=grids.panel_rows,
            rgb=str(grids.panel_dict()["rgb"]),
        ),
    )


def _busy() -> ConflictError:
    return ConflictError(
        "session_busy", "Esta música está sendo processada. Espere terminar para trocar a capa."
    )


def generated_label(seed: int) -> str:
    return f"{style_name(seed)} nº {seed}"


class CoverService:
    def __init__(
        self,
        sessions: SessionService,
        storage: Storage,
        ffmpeg: Ffmpeg,
        album: AlbumSource,
        frames: FrameSource,
        *,
        max_upload_bytes: int,
    ) -> None:
        self.sessions = sessions
        self.db = sessions.db
        self.storage = storage
        self.ffmpeg = ffmpeg
        self.album = album
        self.frames = frames
        self.max_upload_bytes = max_upload_bytes

    # --- opções ------------------------------------------------------------------

    def options(self, session_id: uuid.UUID, *, refresh: bool = False) -> CoverOptionsOut:
        session = self._idle(session_id)
        search = self._album_search(session, refresh=refresh)
        releases = list(search.releases) if search is not None else []
        jobs: list[tuple[str, str, Callable[[], bytes | None]]] = [
            (f"album:{r.id}", r.label, lambda r=r: self.album.front(r.id))  # type: ignore[misc]
            for r in releases
        ]
        jobs += [
            (
                f"frame:{which}",
                FRAME_LABELS[which],
                lambda w=which, url=session.source_url: self.frames.frame(url, w),  # type: ignore[misc]
            )
            for which in FRAMES
        ]
        with ThreadPoolExecutor(max_workers=6, thread_name_prefix="cover-option") as pool:
            grids = list(pool.map(lambda job: self._grids(job[2]), jobs))
        found = [
            _option(key, label, g) for (key, label, _), g in zip(jobs, grids, strict=True) if g
        ]
        auto = self._auto(session)
        return CoverOptionsOut(
            current=CoverCurrentOut(
                source=session.cover_source,
                manual=session.cover_manual,
                seed=session.cover_seed,
                style=style_name(session.cover_seed) if session.cover_seed else None,
            ),
            auto=_option("auto", _AUTO_LABELS[auto.source], auto.grids) if auto else None,
            auto_source=auto.source if auto else None,
            album=[o for o in found if o.key.startswith("album:")],
            frames=[o for o in found if o.key.startswith("frame:")],
            generated_available=load_energy(self.storage, session.id) is not None,
        )

    def generated(self, session_id: uuid.UUID, seed: int) -> CoverOptionOut:
        self.sessions.get(session_id)
        return _option(f"generated:{seed}", generated_label(seed), self._generate(session_id, seed))

    def upload(self, session_id: uuid.UUID, data: bytes) -> CoverOptionOut:
        """Confere e reduz a imagem do aparelho; guarda só as grades até ela ser escolhida."""
        self._idle(session_id)
        if len(data) > self.max_upload_bytes:
            raise self.too_large()
        if not is_supported_image(data):
            raise AppError("cover_invalid_type", "Use uma imagem JPEG, PNG ou WebP.", 415)
        try:
            grids = grids_from_bytes(self.ffmpeg, data, square_only=True)
        except (AppError, OSError, ValueError) as exc:
            logger.info("Imagem do aparelho ilegível: %s", exc)
            raise InvalidInputError("cover_unreadable", "Não deu para ler essa imagem.") from exc
        save_grids(self.storage, Storage.cover_upload(session_id), grids)
        return _option("upload", "Imagem do aparelho", grids)

    def too_large(self) -> AppError:
        return AppError(
            "cover_too_large",
            f"A imagem passa de {self.max_upload_bytes // (1024 * 1024)} MB.",
            413,
        )

    # --- escolher ----------------------------------------------------------------

    def choose(self, session_id: uuid.UUID, choice: CoverChoice) -> SessionModel:
        session = self._idle(session_id)
        self._keep_auto(session)
        seed: int | None = None
        if choice.choice == "auto":
            auto = read_auto(self.storage, session.id)
            if auto is None:
                raise NotFoundError("cover_auto_missing", "Esta música não tem capa automática.")
            grids, source, seed, manual = auto.grids, auto.source, auto.seed, False
        else:
            manual = True
            if choice.choice == "album":
                search = AlbumSearch.from_json(session.cover_album)
                ids = {r.id for r in search.releases} if search else set()
                if choice.ref not in ids:
                    raise NotFoundError("cover_option_missing", "Essa capa não está mais aqui.")
                grids = self._fetched(lambda: self.album.front(str(choice.ref)))
                source = CoverSource.ALBUM
            elif choice.choice == "frame":
                if choice.ref not in FRAMES:
                    raise NotFoundError("cover_option_missing", "Esse quadro não existe.")
                url = session.source_url
                grids = self._fetched(lambda: self.frames.frame(url, str(choice.ref)))
                source = CoverSource.FRAME
            elif choice.choice == "generated":
                assert choice.seed is not None  # validado no schema
                seed = choice.seed
                grids, source = self._generate(session.id, seed), CoverSource.GENERATED
            else:
                pending = read_grids(self.storage, Storage.cover_upload(session.id))
                if pending is None:
                    raise NotFoundError("cover_upload_missing", "Escolha a imagem de novo.")
                grids, source = pending, CoverSource.UPLOAD
        if self.sessions.has_active_job(session.id):
            raise _busy()
        session.cover = grids.icon_b64
        session.cover_source = source
        session.cover_seed = seed
        session.cover_manual = manual
        self.sessions.log_event(
            session.id, "cover_changed", {"source": source.value, "manual": manual, "seed": seed}
        )
        self.db.commit()
        # O painel vai depois do commit: um commit que falha não deixa o disco com outra capa.
        write_cover(self.storage, session.id, grids, auto=None)
        self.storage.resolve(Storage.cover_upload(session.id)).unlink(missing_ok=True)
        # A capa nova vai para a nuvem no mesmo id da anterior (#174).
        mark_stale(self.db, session.id, (CloudFileKind.COVER,))
        enqueue_session_upload(self.db, session.id)
        self.db.commit()
        self.sessions.events.session_updated(session.id)
        return session

    # --- interno -----------------------------------------------------------------

    def _idle(self, session_id: uuid.UUID) -> SessionModel:
        session = self.sessions.get(session_id)
        if self.sessions.has_active_job(session_id):
            raise ConflictError(
                "session_busy",
                "Esta música está sendo processada. Espere terminar para trocar a capa.",
            )
        return session

    def _album_search(self, session: SessionModel, *, refresh: bool = False) -> AlbumSearch | None:
        """O resultado guardado; busca agora e guarda se a música nunca buscou, se o "não achou"
        guardado é de um buscador mais velho (#233) ou se o usuário pediu (`refresh`) e não há
        capa de álbum. Capa achada nunca é rebuscada. Se a nova busca não responder (`None`),
        fica o que já estava guardado. A capa já escolhida não muda: só `cover_album`."""
        stored = AlbumSearch.from_json(session.cover_album)
        if stored is not None and (stored.found is not None or not (stored.stale or refresh)):
            return stored
        search = self.album.search(session.artist, session.title)
        if search is None:
            return stored
        session.cover_album = search.to_json()
        self.db.commit()
        return search

    def _auto(self, session: SessionModel) -> AutoCover | None:
        auto = read_auto(self.storage, session.id)
        if auto is not None:
            return auto
        # Música de antes da #81 com a capa automática de sempre (thumb).
        if not session.cover_manual and session.cover and session.cover_source:
            current = read_current(self.storage, session.id, session.cover) or _icon_only(
                session.cover
            )
            if current is not None:
                return AutoCover(current, session.cover_source, session.cover_seed)
        return None

    def _keep_auto(self, session: SessionModel) -> None:
        """Antes da 1ª troca de uma música antiga, guarda a capa atual como a automática."""
        if read_auto(self.storage, session.id) is None:
            auto = self._auto(session)
            if auto is not None:
                save_auto(self.storage, session.id, auto)

    def _generate(self, session_id: uuid.UUID, seed: int) -> CoverGrids:
        energy = load_energy(self.storage, session_id)
        if energy is None:
            raise NotFoundError(
                "stems_missing", "Esta música ainda não tem os stems para gerar a capa."
            )
        return generate_cover(energy, seed)

    def _grids(self, load: Callable[[], bytes | None]) -> CoverGrids | None:
        data = load()
        if data is None:
            return None
        try:
            return grids_from_bytes(self.ffmpeg, data, square_only=True)
        except (AppError, OSError, ValueError) as exc:
            logger.info("Opção de capa ilegível: %s", exc)
            return None

    def _fetched(self, load: Callable[[], bytes | None]) -> CoverGrids:
        grids = self._grids(load)
        if grids is None:
            raise AppError(
                "cover_fetch_failed", "Não deu para baixar essa capa. Tente de novo.", 502
            )
        return grids
