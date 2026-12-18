import logging
import os
import threading
from collections.abc import AsyncIterator, Callable, Mapping
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import __version__
from app.api import (
    artists,
    cloud,
    covers,
    events,
    exports,
    health,
    jobs,
    media,
    mix,
    practice,
    presets,
    previews,
    search,
    sections,
    sessions,
    setlists,
    system,
)
from app.api.errors import install_error_handlers
from app.config import Settings, get_settings
from app.db.engine import make_engine, make_sessionmaker
from app.domain.cloud import (
    RESTORE_DIR,
    RESTORE_EXIT_CODE,
    RESTORE_EXIT_DELAY_S,
    RESTORE_PENDING_NAME,
)
from app.domain.enums import JobKind
from app.logging_setup import configure_logging
from app.pipeline.album import AlbumCovers
from app.pipeline.audio import Ffmpeg
from app.pipeline.cloud.handlers import CloudJobs
from app.pipeline.cloud.kit import CloudKit, make_cloud_kit
from app.pipeline.download import YtDlpClient, ffmpeg_location
from app.pipeline.fake import FakePreviewDownloader, FakeProcessHandler
from app.pipeline.frames import VideoFrames
from app.pipeline.handlers import ExportHandler, ProcessHandler
from app.pipeline.probe import GpuProbe
from app.pipeline.queue import JobHandler, JobRunner
from app.pipeline.separate import RoformerSeparator, SeparatorSettings
from app.pipeline.updater import GitHubReleases, UpdateTask, YtDlpReleases
from app.services.cloud import CloudScheduler, cloud_after_job
from app.services.events import EventBus
from app.services.previews import PreviewDownloader, PreviewJanitor, PreviewService
from app.services.restore_swap import apply_pending_restore
from app.spa import install_spa
from app.storage import Storage

logger = logging.getLogger(__name__)


def default_job_handlers(settings: Settings, storage: Storage) -> dict[JobKind, JobHandler]:
    ffmpeg = Ffmpeg(settings.ffmpeg_bin, settings.ffmpeg_timeout_s)
    export = ExportHandler(storage, ffmpeg)
    if settings.stemma_fake_pipeline:
        return {
            JobKind.PROCESS: FakeProcessHandler(
                settings.fake_pipeline_seconds, storage=storage, ffmpeg=ffmpeg
            ),
            JobKind.EXPORT: export,
        }
    process = ProcessHandler(
        storage,
        YtDlpClient(
            js_runtimes=settings.ytdlp_js_runtime,
            cookie_file=settings.ytdlp_cookie_file,
            timeout=settings.download_timeout_s,
        ),
        RoformerSeparator(SeparatorSettings.from_config(settings), ffmpeg),
        ffmpeg,
        album=album_covers(settings),
        album_budget_s=settings.album_search_timeout_s,
    )
    return {JobKind.PROCESS: process, JobKind.EXPORT: export}


def preview_downloader(settings: Settings) -> PreviewDownloader:
    if settings.stemma_fake_pipeline:
        return FakePreviewDownloader(settings.ffmpeg_bin)
    return YtDlpClient(
        js_runtimes=settings.ytdlp_js_runtime,
        cookie_file=settings.ytdlp_cookie_file,
        timeout=settings.preview_timeout_s,
        ffmpeg_location=ffmpeg_location(settings.ffmpeg_bin),
    )


def album_covers(settings: Settings) -> AlbumCovers:
    return AlbumCovers(
        musicbrainz_url=settings.musicbrainz_url,
        coverart_url=settings.coverart_url,
        itunes_url=settings.itunes_url,
        min_score=settings.album_min_score,
    )


def exit_process(code: int) -> None:
    """Sai do processo de verdade, com código ≠ 0, para o WinSW (`onfailure restart`) subir o
    serviço de novo (restaurar a biblioteca, #176). `sys.exit` numa thread só encerraria a
    thread; `os._exit` pula o desligamento limpo, então o log é descarregado antes."""
    logger.warning("Saindo com código %d para reiniciar o serviço", code)
    logging.shutdown()
    os._exit(code)


def create_app(
    settings: Settings | None = None,
    *,
    job_handlers: Mapping[JobKind, JobHandler] | None = None,
    cloud_kit: CloudKit | None = None,
    exit_fn: Callable[[int], None] | None = None,
) -> FastAPI:
    settings = settings or get_settings()
    configure_logging(settings.log_level)

    engine = make_engine(settings.database_url)
    sessionmaker = make_sessionmaker(engine)
    event_bus = EventBus()
    storage = Storage(settings.storage_root)
    gpu_probe = GpuProbe()
    # Nuvem (ADR 0030): `cloud_kit` só nos testes (Google falso e cofre em memória).
    kit = cloud_kit or make_cloud_kit(settings)
    cloud_jobs = CloudJobs(
        sessionmaker,
        event_bus,
        kit,
        storage,
        settings.database_url,
        evict_grace_s=settings.cloud_evict_grace_s,
    )
    handlers = {
        **cloud_jobs.handlers(),
        **(default_job_handlers(settings, storage) if job_handlers is None else job_handlers),
    }
    pending_restore = storage.root / RESTORE_DIR / RESTORE_PENDING_NAME

    def restart_for_restore() -> None:
        """Dá um instante para o `cloud.updated` chegar às telas e sai (#176)."""
        timer = threading.Timer(RESTORE_EXIT_DELAY_S, exit_fn or exit_process, (RESTORE_EXIT_CODE,))
        timer.daemon = True
        timer.start()

    job_runner = JobRunner(
        sessionmaker,
        event_bus,
        handlers,
        max_attempts=settings.job_max_attempts,
        on_finished=cloud_after_job(
            event_bus,
            restore_ready=pending_restore.is_file,
            on_restore_ready=restart_for_restore,
        ),
    )
    cloud_scheduler = CloudScheduler(
        sessionmaker,
        event_bus,
        job_runner,
        kit,
        interval_s=settings.cloud_scheduler_interval_s,
        quiet_s=settings.cloud_backup_quiet_s,
        min_interval_s=settings.cloud_backup_min_interval_s,
        max_age_s=settings.cloud_backup_max_age_s,
        reconcile_interval_s=settings.cloud_reconcile_interval_s,
    )

    previews_service = PreviewService(
        storage,
        preview_downloader(settings),
        seconds=settings.preview_seconds,
        timeout_s=settings.preview_timeout_s,
        ttl_s=settings.preview_ttl_s,
        max_bytes=settings.preview_max_bytes,
    )
    preview_janitor = PreviewJanitor(previews_service, settings.preview_sweep_interval_s)

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        settings.storage_root.mkdir(parents=True, exist_ok=True)
        logger.info("Stemma %s — dados em %s", __version__, settings.storage_root)
        # Restaurar a biblioteca da nuvem (#176): a troca do banco vem antes de tudo que o usa.
        apply_pending_restore(settings, engine)
        gpu_probe.start()
        job_runner.start()
        preview_janitor.start()
        cloud_scheduler.start()
        try:
            yield
        finally:
            cloud_scheduler.stop()
            preview_janitor.stop()
            job_runner.stop()
            kit.close()
            engine.dispose()

    app = FastAPI(title="Stemma", version=__version__, lifespan=lifespan)
    app.state.settings = settings
    app.state.engine = engine
    app.state.sessionmaker = sessionmaker
    app.state.event_bus = event_bus
    app.state.job_runner = job_runner
    app.state.cloud_kit = kit
    app.state.cloud_scheduler = cloud_scheduler
    app.state.storage = storage
    app.state.previews = previews_service
    app.state.album_covers = album_covers(settings)
    app.state.video_frames = VideoFrames(base_url=settings.youtube_images_url)
    app.state.gpu_probe = gpu_probe
    app.state.releases = GitHubReleases(
        settings.update_repo,
        ttl_s=settings.update_check_ttl_s,
        url=settings.update_releases_url,
    )
    app.state.update_task = UpdateTask(settings.schtasks_bin, settings.update_task)
    app.state.ytdlp_releases = YtDlpReleases(
        ttl_s=settings.ytdlp_check_ttl_s, url=settings.ytdlp_releases_url
    )
    app.state.ytdlp_update_task = UpdateTask(settings.schtasks_bin, settings.ytdlp_update_task)

    if settings.cors_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=settings.cors_origins,
            allow_methods=["*"],
            allow_headers=["*"],
        )
    install_error_handlers(app)
    events.install_event_schemas(app)
    app.include_router(health.router)
    app.include_router(sessions.router)
    app.include_router(mix.router)
    app.include_router(sections.router)
    app.include_router(presets.router)
    app.include_router(practice.router)
    app.include_router(setlists.router)
    app.include_router(artists.router)
    app.include_router(jobs.router)
    app.include_router(search.router)
    app.include_router(previews.router)
    app.include_router(exports.router)
    app.include_router(media.router)
    app.include_router(covers.router)
    app.include_router(system.router)
    app.include_router(cloud.router)
    app.include_router(events.router)
    if settings.serve_frontend_dir is not None:
        install_spa(app, settings.serve_frontend_dir)
    return app


app = create_app()
