"""Handlers reais dos jobs: processamento (download ou original guardado → separação →
áudio dos stems, peaks e métricas) e export (mixdown). Registrados em
`app.main.default_job_handlers`."""

import json
import logging
import shutil
import time
from collections.abc import Callable
from concurrent.futures import Future, ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

from app.domain.covers import auto_seed
from app.domain.enums import STEMS, CoverSource, ExportFormat, SessionState, Stem, TempoStatus
from app.domain.errors import AppError
from app.pipeline.album import AlbumSearch
from app.pipeline.audio import STEM_AUDIO_EXT, Ffmpeg
from app.pipeline.beats import beats_fields
from app.pipeline.cover import CoverGrids, grids_from_bytes, save_cover, write_cover
from app.pipeline.download import Progress, find_thumbnail
from app.pipeline.generated_cover import generate_cover, load_energy
from app.pipeline.proc import Attachable
from app.pipeline.queue import JobContext
from app.pipeline.separate import Separation
from app.pipeline.tempo import measure_tempo
from app.schemas.mix import StemMix
from app.storage import Storage

logger = logging.getLogger(__name__)

# Fatias do progresso da etapa "separando"; nos últimos ~8% os stems são gravados um a um.
SEPARATION_SHARE = 90.0
STEM_FILES_SHARE = 8.0
# Tempo máximo da busca do álbum, contado do INÍCIO do job (ADR 0026): ela roda em paralelo com o
# yt-dlp e quase sempre acaba bem antes dele. Só espera o que falta quando o download é curto.
ALBUM_BUDGET_S = 30.0
# A busca roda em paralelo com o download; falha ou demora nunca afetam o job.
_ALBUM_POOL = ThreadPoolExecutor(max_workers=2, thread_name_prefix="album")


class Downloader(Protocol):
    """Baixa o áudio (e a thumb) em `dest_dir`. Quem grava os 100% é o handler, quando o
    download volta (ADR 0026); o downloader só reporta o que sabe, e sem tamanho fica em 0."""

    def download(self, url: str, dest_dir: Path, ctx: Progress) -> Path: ...


class Separator(Protocol):
    def separate(
        self,
        source: Path,
        work_dir: Path,
        ctx: Attachable,
        on_progress: Callable[[float], None],
    ) -> Separation: ...


class AlbumFinder(Protocol):
    """O pedaço do `AlbumCovers` que o job usa (ADR 0025). Nunca levanta."""

    def search(self, artist: str, title: str) -> AlbumSearch | None: ...

    def front(self, release_id: str) -> bytes | None: ...


@dataclass(frozen=True)
class AlbumLookup:
    """Resultado da busca em paralelo: `search` None = não deu para buscar."""

    search: AlbumSearch | None
    grids: CoverGrids | None


class _PendingAlbum:
    def __init__(self, future: "Future[AlbumLookup]", deadline: float) -> None:
        self.future = future
        self.deadline = deadline


class ProcessHandler:
    def __init__(
        self,
        storage: Storage,
        downloader: Downloader,
        separator: Separator,
        ffmpeg: Ffmpeg,
        *,
        album: AlbumFinder | None = None,
        album_budget_s: float = ALBUM_BUDGET_S,
    ) -> None:
        self.storage = storage
        self.downloader = downloader
        self.separator = separator
        self.ffmpeg = ffmpeg
        self.album = album
        self.album_budget_s = album_budget_s

    def run(self, ctx: JobContext) -> None:
        session_id = ctx.session.id
        raw_dir = self.storage.resolve(Storage.raw_dir(session_id))
        work_dir = self.storage.resolve(Storage.work_dir(session_id))
        stems_dir = self.storage.resolve(Storage.stems_dir(session_id))
        # Reprocessar começa do zero: arquivos e resultado antigos saem antes. O original
        # guardado (`source/`, #153) fica: é dele que se separa de novo.
        for folder in (raw_dir, work_dir, stems_dir):
            _remove(folder)
        ctx.save(session={"stems": None, "metrics": None})
        try:
            # A busca do álbum só precisa de artista e título: começa já, junto com o yt-dlp.
            pending = self._start_album(ctx)
            ctx.set_stage(SessionState.DOWNLOADING)
            # O original guardado (#153) poupa o download; sem ele, baixa e guarda.
            source = self._stored_source(ctx)
            downloaded_now = source is None
            if source is None:
                downloaded = self.downloader.download(ctx.session.source_url, raw_dir, ctx)
                source = self._keep_source(downloaded, ctx)
            # O áudio terminou: os 100% saem agora, antes de esperar a capa (ADR 0026), para a
            # espera não parecer um download travado em 99%.
            ctx.progress(100)
            self._save_source_peaks(source, ctx)
            # Capa definitiva (álbum > thumb) antes de separar; depois disso ela não troca mais.
            has_cover = self._await_album(pending, ctx) or self._make_cover(raw_dir, ctx)

            # Sem download, a duração do "baixando" não entra no ETA dos próximos downloads.
            ctx.set_stage(SessionState.SEPARATING, record_previous=downloaded_now)

            def on_progress(pct: float) -> None:
                ctx.progress(pct * SEPARATION_SHARE / 100)

            separation = self.separator.separate(source, work_dir, ctx, on_progress)
            logger.info("Sessão %s separada na %s", ctx.session.code, separation.device)

            stems: dict[str, str] = {}
            duration = 0.0
            for i, stem in enumerate(STEMS, start=1):
                wav = separation.stems[stem]
                audio_rel = Storage.stem_audio(session_id, stem.value, STEM_AUDIO_EXT)
                self.ffmpeg.encode_stem(wav, self.storage.resolve(audio_rel), ctx=ctx)
                peaks = self.ffmpeg.compute_peaks(wav, ctx=ctx)
                peaks_path = self.storage.resolve(Storage.stem_peaks(session_id, stem.value))
                peaks_path.write_text(json.dumps(peaks.to_json()), encoding="utf-8")
                duration = max(duration, peaks.duration_s)
                stems[stem.value] = audio_rel
                ctx.progress(SEPARATION_SHARE + STEM_FILES_SHARE * i / len(STEMS), stems_done=i)

            if not has_cover:
                self._make_generated_cover(ctx)
            loudness = self.ffmpeg.measure_loudness(source, ctx=ctx)
            ctx.save(
                session={
                    "stems": stems,
                    "metrics": {"lufs": loudness.lufs, "true_peak_db": loudness.true_peak_db},
                    "duration_s": duration or ctx.session.duration_s,
                    **self._tempo(separation.stems[Stem.DRUMS], ctx),
                }
            )
        except BaseException:
            # Falhou ou foi cancelado: stems pela metade não ficam no disco.
            _remove(stems_dir)
            raise
        finally:
            _remove(raw_dir)
            _remove(work_dir)

    def _tempo(self, drums: Path, ctx: JobContext) -> dict[str, object]:
        """O andamento da música (#212, ADR 0033), medido na bateria separada. Nunca falha o
        job; o que o usuário informou à mão fica (reprocessar não o troca). Sem medir, o campo
        fica como estava e o Treino mede na primeira abertura."""
        if ctx.session.bpm_status is TempoStatus.MANUAL:
            return {}
        result = measure_tempo(self.ffmpeg, drums, ctx=ctx)
        if result is None:
            return {}
        return {
            "bpm": result.bpm,
            "bpm_status": result.status,
            **beats_fields(result.beats),
        }

    def _stored_source(self, ctx: JobContext) -> Path | None:
        """O original guardado da sessão (#153), se o banco aponta para ele e o arquivo existe."""
        rel = ctx.session.source_audio
        if rel is None:
            return None
        try:
            path = self.storage.resolve(rel)
        except AppError:
            logger.warning("Original de %s fora da pasta de dados: %s", ctx.session.code, rel)
            return None
        if not path.is_file():
            logger.warning("Original de %s sumiu do disco; baixando de novo", ctx.session.code)
            return None
        logger.info("Sessão %s usa o original guardado, sem baixar", ctx.session.code)
        return path

    def _keep_source(self, downloaded: Path, ctx: JobContext) -> Path:
        """Guarda o áudio baixado, como veio, em `source/` (#153) e aponta o banco para ele já,
        para uma falha depois (na separação) não perder o download."""
        source_dir = self.storage.resolve(Storage.source_dir(ctx.session.id))
        _remove(source_dir)
        source_dir.mkdir(parents=True, exist_ok=True)
        rel = Storage.source_audio(ctx.session.id, downloaded.suffix.lstrip(".").lower())
        path = self.storage.resolve(rel)
        downloaded.replace(path)
        ctx.save(session={"source_audio": rel})
        return path

    def _save_source_peaks(self, source: Path, ctx: JobContext) -> None:
        """Peaks do áudio baixado em `raw/source.peaks.json` (ADR 0026), para a tela de espera.
        Falhar aqui nunca falha o job: o app cai na fita sem forma."""
        try:
            peaks = self.ffmpeg.compute_peaks(source, ctx=ctx)
            path = self.storage.resolve(Storage.source_peaks(ctx.session.id))
            path.parent.mkdir(parents=True, exist_ok=True)
            # Atômico: a rota serve o arquivo enquanto o job roda; ninguém lê JSON pela metade.
            tmp = path.with_name(f"{path.name}.tmp")
            tmp.write_text(json.dumps(peaks.to_json()), encoding="utf-8")
            tmp.replace(path)
        except (AppError, OSError, ValueError) as exc:
            logger.warning("Peaks do áudio de %s não foram gerados: %s", ctx.session.code, exc)

    def _make_cover(self, raw_dir: Path, ctx: JobContext) -> bool:
        """Capa em LED da thumb baixada junto com o áudio (ADR 0021). Sem thumb, ou se a
        imagem não der para ler, a sessão segue sem capa: nunca falha o job.

        Fica a capa que já existe se ela foi escolhida à mão ou se o álbum já foi achado numa
        busca anterior (reprocessar não volta para a thumb; ADR 0025). Devolve se a sessão
        tem capa."""
        album = AlbumSearch.from_json(ctx.session.cover_album)
        if ctx.session.cover_manual or (album is not None and album.found is not None):
            return True
        thumbnail = find_thumbnail(raw_dir)
        if thumbnail is None and ctx.session.cover_source is CoverSource.THUMB:
            # Reprocessar do original guardado (#153) não baixa a thumb: a capa dela fica.
            return True
        if thumbnail is None:
            logger.info("Sessão %s sem thumb para a capa", ctx.session.code)
            return False
        try:
            icon = save_cover(self.storage, self.ffmpeg, ctx.session.id, thumbnail, ctx=ctx)
        except (AppError, OSError, ValueError) as exc:
            logger.warning("Capa da sessão %s não foi gerada: %s", ctx.session.code, exc)
            return False
        ctx.save(session={"cover": icon, "cover_source": CoverSource.THUMB, "cover_seed": None})
        return True

    def _make_generated_cover(self, ctx: JobContext) -> None:
        """Sem álbum e sem thumb: a capa gerada da música, com o nº automático da sessão."""
        energy = load_energy(self.storage, ctx.session.id)
        if energy is None:
            return
        seed = auto_seed(ctx.session.id)
        grids = generate_cover(energy, seed)
        icon = write_cover(
            self.storage, ctx.session.id, grids, auto=CoverSource.GENERATED, seed=seed
        )
        ctx.save(session={"cover": icon, "cover_source": CoverSource.GENERATED, "cover_seed": seed})

    # --- capa do álbum, em paralelo com o download (ADR 0025, revista pela 0026) ------

    def _start_album(self, ctx: JobContext) -> _PendingAlbum | None:
        if self.album is None:
            return None
        stored = AlbumSearch.from_json(ctx.session.cover_album)
        if ctx.session.cover_album is not None and stored is not None and not stored.stale:
            return None  # já buscou (e achou, ou é "não achou" do buscador atual)
        album, artist, title = self.album, ctx.session.artist, ctx.session.title

        def lookup() -> AlbumLookup:
            search = album.search(artist, title)
            found = search.found if search is not None else None
            if found is None:
                return AlbumLookup(search, None)
            image = album.front(found.id)
            if image is None:
                return AlbumLookup(search, None)
            try:
                return AlbumLookup(search, grids_from_bytes(self.ffmpeg, image))
            except (AppError, OSError, ValueError) as exc:
                logger.warning("Capa do álbum ilegível: %s", exc)
                return AlbumLookup(search, None)

        return _PendingAlbum(_ALBUM_POOL.submit(lookup), time.monotonic() + self.album_budget_s)

    def _await_album(self, pending: _PendingAlbum | None, ctx: JobContext) -> bool:
        """Espera o que sobra do prazo (contado do início do job) e aplica o resultado da busca,
        na thread do job. Sem resposta a tempo, segue sem ela. Devolve se aplicou a capa."""
        if pending is None:
            return False
        remaining = pending.deadline - time.monotonic()
        while remaining > 0 and not pending.future.done():
            ctx.sleep(min(0.1, remaining))
            remaining = pending.deadline - time.monotonic()
        if not pending.future.done():
            logger.warning("Capa do álbum de %s demorou demais", ctx.session.code)
            return False
        try:
            result = pending.future.result()
        except Exception:  # o buscador não levanta; isto é só rede de segurança
            logger.exception("Busca do álbum de %s quebrou", ctx.session.code)
            return False
        if result.search is None:
            return False  # não deu para buscar: o Trocar capa tenta de novo
        changed = False
        values: dict[str, object] = {"cover_album": result.search.to_json()}
        if result.grids is not None and not ctx.session.cover_manual:
            icon = write_cover(self.storage, ctx.session.id, result.grids, auto=CoverSource.ALBUM)
            values |= {"cover": icon, "cover_source": CoverSource.ALBUM, "cover_seed": None}
            logger.info("Sessão %s com a capa do álbum", ctx.session.code)
            changed = True
        ctx.save(session=values)
        return changed


class ExportHandler:
    def __init__(self, storage: Storage, ffmpeg: Ffmpeg) -> None:
        self.storage = storage
        self.ffmpeg = ffmpeg

    def run(self, ctx: JobContext) -> None:
        export = ctx.export
        if export is None:  # pragma: no cover - o runner sempre preenche
            raise AppError("export_not_found", "Export não encontrado.", 500)
        stems = {
            Stem(name): self.storage.resolve(rel)
            for name, rel in ctx.session.stems.items()
            if name in Stem.__members__.values()
        }
        if not stems or any(not path.is_file() for path in stems.values()):
            raise AppError(
                "stems_missing",
                "Os arquivos dos stems desta sessão sumiram. Reprocesse a sessão.",
            )
        levels = {Stem(name): StemMix.model_validate(v) for name, v in export.levels.items()}
        rel = Storage.export_file(ctx.session.id, export.id, export.format.value)
        dst = self.storage.resolve(rel)
        try:
            self.ffmpeg.mixdown(stems, levels, dst, ExportFormat(export.format), ctx=ctx)
            ctx.progress(80)
            loudness = self.ffmpeg.measure_loudness(dst, ctx=ctx)
            ctx.save(export={"path": rel, "size_bytes": dst.stat().st_size, "lufs": loudness.lufs})
        except BaseException:
            dst.unlink(missing_ok=True)
            raise


def _remove(folder: Path) -> None:
    shutil.rmtree(folder, ignore_errors=True)
    if folder.exists():
        logger.warning("Não deu para apagar %s", folder)
