from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.orm import Session

from app.config import Settings
from app.db.deps import get_db
from app.pipeline.audio import Ffmpeg
from app.pipeline.cloud.kit import CloudKit
from app.pipeline.download import YtDlpClient
from app.pipeline.fake import FakeSearchClient
from app.pipeline.probe import GpuProbe
from app.pipeline.queue import JobRunner
from app.pipeline.updater import GitHubReleases, UpdateTask, YtDlpReleases
from app.services.cloud import CloudService
from app.services.cloud_restore import CloudRestoreService
from app.services.covers import CoverService
from app.services.demo import demo_search_results
from app.services.disk import DiskUsageService
from app.services.events import EventBus, EventPublisher
from app.services.exports import ExportService
from app.services.health import HealthService
from app.services.identity import IdentityService
from app.services.jobs import JobService
from app.services.media import MediaService
from app.services.mix import MixService
from app.services.practice import PracticeService
from app.services.practice_drums import DrumSetupService
from app.services.presets import PresetService
from app.services.previews import PreviewService
from app.services.search import SearchService
from app.services.sections import SectionService
from app.services.sessions import SessionService
from app.services.setlists import SetlistService
from app.services.system_update import SystemUpdateService
from app.services.tempo import TempoService
from app.services.ytdlp_update import YtDlpUpdateService
from app.storage import Storage

DbSession = Annotated[Session, Depends(get_db)]


def get_app_settings(request: Request) -> Settings:
    settings: Settings = request.app.state.settings
    return settings


def get_storage(request: Request) -> Storage:
    storage: Storage = request.app.state.storage
    return storage


def get_event_bus(request: Request) -> EventBus:
    bus: EventBus = request.app.state.event_bus
    return bus


def get_job_runner(request: Request) -> JobRunner:
    runner: JobRunner = request.app.state.job_runner
    return runner


def get_event_publisher(
    db: DbSession, bus: Annotated[EventBus, Depends(get_event_bus)]
) -> EventPublisher:
    return EventPublisher(db, bus)


def get_session_service(
    db: DbSession,
    storage: Annotated[Storage, Depends(get_storage)],
    events: Annotated[EventPublisher, Depends(get_event_publisher)],
    runner: Annotated[JobRunner, Depends(get_job_runner)],
) -> SessionService:
    return SessionService(db, storage, events, runner)


def get_identity_service(db: DbSession) -> IdentityService:
    return IdentityService(db)


def get_mix_service(
    sessions: Annotated[SessionService, Depends(get_session_service)],
) -> MixService:
    return MixService(sessions)


def get_section_service(
    sessions: Annotated[SessionService, Depends(get_session_service)],
) -> SectionService:
    return SectionService(sessions)


def get_preset_service(db: DbSession) -> PresetService:
    return PresetService(db)


def get_practice_service(db: DbSession) -> PracticeService:
    return PracticeService(db)


def get_drum_setup_service(db: DbSession) -> DrumSetupService:
    return DrumSetupService(db)


def get_setlist_service(
    db: DbSession, runner: Annotated[JobRunner, Depends(get_job_runner)]
) -> SetlistService:
    return SetlistService(db, runner)


def get_job_service(
    sessions: Annotated[SessionService, Depends(get_session_service)],
    runner: Annotated[JobRunner, Depends(get_job_runner)],
) -> JobService:
    return JobService(sessions.db, sessions, sessions.events, runner)


def get_export_service(
    sessions: Annotated[SessionService, Depends(get_session_service)],
    runner: Annotated[JobRunner, Depends(get_job_runner)],
    settings: Annotated[Settings, Depends(get_app_settings)],
) -> ExportService:
    return ExportService(
        sessions,
        MixService(sessions),
        sessions.events,
        runner,
        sessions.storage,
        settings.exports_keep,
    )


def get_cover_service(
    request: Request,
    sessions: Annotated[SessionService, Depends(get_session_service)],
    storage: Annotated[Storage, Depends(get_storage)],
    settings: Annotated[Settings, Depends(get_app_settings)],
) -> CoverService:
    return CoverService(
        sessions,
        storage,
        Ffmpeg(settings.ffmpeg_bin, settings.ffmpeg_timeout_s),
        request.app.state.album_covers,
        request.app.state.video_frames,
        max_upload_bytes=settings.cover_upload_max_bytes,
    )


def get_tempo_service(
    sessions: Annotated[SessionService, Depends(get_session_service)],
    storage: Annotated[Storage, Depends(get_storage)],
    settings: Annotated[Settings, Depends(get_app_settings)],
) -> TempoService:
    return TempoService(sessions, storage, Ffmpeg(settings.ffmpeg_bin, settings.ffmpeg_timeout_s))


def get_media_service(
    sessions: Annotated[SessionService, Depends(get_session_service)],
) -> MediaService:
    return MediaService(sessions, sessions.storage)


def get_search_service(
    settings: Annotated[Settings, Depends(get_app_settings)],
) -> SearchService:
    if settings.stemma_fake_pipeline:
        canned = demo_search_results(settings.demo_fixture) if settings.demo_fixture else []
        return SearchService(FakeSearchClient(canned))
    return SearchService(
        YtDlpClient(
            js_runtimes=settings.ytdlp_js_runtime,
            cookie_file=settings.ytdlp_cookie_file,
            timeout=settings.download_timeout_s,
        )
    )


def get_preview_service(request: Request) -> PreviewService:
    service: PreviewService = request.app.state.previews
    return service


def get_health_service(
    request: Request, settings: Annotated[Settings, Depends(get_app_settings)]
) -> HealthService:
    probe: GpuProbe = request.app.state.gpu_probe
    return HealthService(settings, request.app.state.engine, probe)


def get_system_update_service(
    request: Request, jobs: Annotated[JobService, Depends(get_job_service)]
) -> SystemUpdateService:
    releases: GitHubReleases = request.app.state.releases
    task: UpdateTask = request.app.state.update_task
    return SystemUpdateService(jobs.db, releases, task, jobs)


def get_disk_usage_service(
    db: DbSession,
    storage: Annotated[Storage, Depends(get_storage)],
    settings: Annotated[Settings, Depends(get_app_settings)],
) -> DiskUsageService:
    return DiskUsageService(db, storage, settings.exports_keep, settings.backups_keep)


def get_ytdlp_update_service(request: Request, db: DbSession) -> YtDlpUpdateService:
    releases: YtDlpReleases = request.app.state.ytdlp_releases
    task: UpdateTask = request.app.state.ytdlp_update_task
    return YtDlpUpdateService(db, releases, task)


def get_cloud_service(
    request: Request,
    events: Annotated[EventPublisher, Depends(get_event_publisher)],
    runner: Annotated[JobRunner, Depends(get_job_runner)],
) -> CloudService:
    kit: CloudKit = request.app.state.cloud_kit
    return CloudService(events.db, events, runner, kit)


def get_cloud_restore_service(
    request: Request,
    events: Annotated[EventPublisher, Depends(get_event_publisher)],
    runner: Annotated[JobRunner, Depends(get_job_runner)],
) -> CloudRestoreService:
    settings: Settings = request.app.state.settings
    return CloudRestoreService(
        events.db,
        request.app.state.event_bus,
        runner,
        request.app.state.cloud_kit,
        settings.storage_root,
    )


CloudServiceDep = Annotated[CloudService, Depends(get_cloud_service)]
CloudRestoreServiceDep = Annotated[CloudRestoreService, Depends(get_cloud_restore_service)]
CoverServiceDep = Annotated[CoverService, Depends(get_cover_service)]
SessionServiceDep = Annotated[SessionService, Depends(get_session_service)]
TempoServiceDep = Annotated[TempoService, Depends(get_tempo_service)]
IdentityServiceDep = Annotated[IdentityService, Depends(get_identity_service)]
MixServiceDep = Annotated[MixService, Depends(get_mix_service)]
PresetServiceDep = Annotated[PresetService, Depends(get_preset_service)]
PracticeServiceDep = Annotated[PracticeService, Depends(get_practice_service)]
DrumSetupServiceDep = Annotated[DrumSetupService, Depends(get_drum_setup_service)]
SetlistServiceDep = Annotated[SetlistService, Depends(get_setlist_service)]
SectionServiceDep = Annotated[SectionService, Depends(get_section_service)]
JobServiceDep = Annotated[JobService, Depends(get_job_service)]
HealthServiceDep = Annotated[HealthService, Depends(get_health_service)]
ExportServiceDep = Annotated[ExportService, Depends(get_export_service)]
MediaServiceDep = Annotated[MediaService, Depends(get_media_service)]
PreviewServiceDep = Annotated[PreviewService, Depends(get_preview_service)]
SearchServiceDep = Annotated[SearchService, Depends(get_search_service)]
SystemUpdateServiceDep = Annotated[SystemUpdateService, Depends(get_system_update_service)]
DiskUsageServiceDep = Annotated[DiskUsageService, Depends(get_disk_usage_service)]
YtDlpUpdateServiceDep = Annotated[YtDlpUpdateService, Depends(get_ytdlp_update_service)]
