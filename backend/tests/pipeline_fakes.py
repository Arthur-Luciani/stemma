"""Download e Demucs falsos que geram áudio sintético de verdade (ffmpeg), para testar o
pipeline real de ponta a ponta sem rede nem GPU."""

import shutil
import threading
import uuid
from collections.abc import Callable, Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.db.models import SessionModel
from app.domain.enums import STEMS, JobKind, JobState
from app.domain.errors import AppError
from app.main import create_app
from app.pipeline.album import NOT_FOUND, AlbumSearch
from app.pipeline.audio import Ffmpeg
from app.pipeline.download import Progress
from app.pipeline.handlers import ExportHandler, ProcessHandler
from app.pipeline.proc import Attachable
from app.pipeline.queue import JobCancelledError
from app.pipeline.separate import Separation
from app.storage import Storage
from tests.audio_fixtures import FFMPEG, color_png, legacy_mp3, sine_wav
from tests.conftest import job_state, open_db, process_session
from tests.fakes import wait_until

SECONDS = 2.0
# Frequência de cada stem sintético (só para diferenciar os arquivos).
_FREQS = {"vocals": 440, "drums": 220, "bass": 110, "other": 660}


class FakeDownloader:
    def __init__(self) -> None:
        self.urls: list[str] = []
        self.error: AppError | None = None
        # Segura o download até o teste liberar (para ver a busca do álbum começar antes dele).
        self.hold = threading.Event()
        self.hold.set()
        # Thumb gravada ao lado do áudio, como o `--write-thumbnail` (None: vídeo sem thumb).
        self.thumbnail: bytes | None = b"png"

    def download(self, url: str, dest_dir: Path, ctx: Progress) -> Path:
        self.urls.append(url)
        if self.error is not None:
            raise self.error
        ctx.progress(50)
        while not self.hold.wait(0.02):
            if ctx.cancelled:
                raise JobCancelledError
        if self.thumbnail is not None:
            if self.thumbnail == b"png":
                color_png(dest_dir / "cover.png")
            else:
                dest_dir.mkdir(parents=True, exist_ok=True)
                (dest_dir / "cover.jpg").write_bytes(self.thumbnail)
        return sine_wav(dest_dir / "source.wav", seconds=SECONDS, volume=0.5)


class FakeSeparator:
    """Gera os 4 WAVs. Com `hold`, espera o teste liberar (para testar cancelamento)."""

    def __init__(self) -> None:
        self.hold = threading.Event()
        self.hold.set()
        self.started = threading.Event()

    def separate(
        self,
        source: Path,
        work_dir: Path,
        ctx: Attachable,
        on_progress: Callable[[float], None],
    ) -> Separation:
        self.started.set()
        while not self.hold.wait(0.02):
            if ctx.cancelled:
                raise JobCancelledError
        on_progress(50)
        out = work_dir / "demucs" / "htdemucs"
        stems = {
            stem: sine_wav(out / f"{stem.value}.wav", seconds=SECONDS, freq=_FREQS[stem.value])
            for stem in STEMS
        }
        on_progress(100)
        return Separation(stems, "cpu")


class FakeAlbum:
    """Buscador de capa do álbum sem rede: devolve o que o teste mandar (ADR 0025)."""

    def __init__(self) -> None:
        self.result: AlbumSearch | None = NOT_FOUND
        self.image: bytes | None = None
        self.searches: list[tuple[str, str]] = []
        # Segura a busca até o teste liberar (para ver a troca durante a separação).
        self.release = threading.Event()
        self.release.set()

    def search(self, artist: str, title: str) -> AlbumSearch | None:
        self.searches.append((artist, title))
        self.release.wait(10)
        return self.result

    def front(self, release_id: str) -> bytes | None:
        return self.image


class PipelineFakes:
    def __init__(self) -> None:
        self.downloader = FakeDownloader()
        self.separator = FakeSeparator()
        self.album = FakeAlbum()


@pytest.fixture
def fakes() -> PipelineFakes:
    return PipelineFakes()


@pytest.fixture
def pipeline_client(migrated: Settings, fakes: PipelineFakes) -> Iterator[TestClient]:
    """App com os handlers reais, mas download e Demucs falsos."""
    storage = Storage(migrated.storage_root)
    ffmpeg = Ffmpeg(FFMPEG or "ffmpeg", timeout=60)
    handlers = {
        JobKind.PROCESS: ProcessHandler(
            storage, fakes.downloader, fakes.separator, ffmpeg, album=fakes.album, album_budget_s=2
        ),
        JobKind.EXPORT: ExportHandler(storage, ffmpeg),
    }
    with TestClient(create_app(migrated, job_handlers=handlers)) as client:
        yield client


def ready_session(client: TestClient, **overrides: object) -> dict[str, object]:
    """Processa uma sessão até ficar pronta; devolve a sessão."""
    job = process_session(client, **overrides)
    wait_until(lambda: job_state(client, job["id"]) is not JobState.QUEUED, timeout=10)
    wait_until(lambda: job_state(client, job["id"]) is not JobState.RUNNING, timeout=20)
    assert job_state(client, job["id"]) is JobState.DONE, client.get("/api/jobs").json()
    body: dict[str, object] = client.get(f"/api/sessions/{job['session_id']}").json()
    return body


def make_legacy_mp3(client: TestClient, session_id: object) -> dict[str, str]:
    """Deixa uma sessão pronta como as de antes da #167: os 4 stems em MP3 320k
    (`stems/{stem}.mp3`) e o banco apontando para eles. Os peaks continuam os mesmos."""
    storage: Storage = client.app.state.storage  # type: ignore[attr-defined]
    sid = uuid.UUID(str(session_id))
    stems: dict[str, str] = {}
    for stem in STEMS:
        rel = Storage.stem_audio(sid, stem.value, "mp3")
        wav = sine_wav(
            storage.resolve(Storage.work_dir(sid)) / f"{stem.value}.wav",
            seconds=SECONDS,
            freq=_FREQS[stem.value],
        )
        legacy_mp3(wav, storage.resolve(rel))
        storage.resolve(Storage.stem_audio(sid, stem.value, "webm")).unlink()
        stems[stem.value] = rel
    shutil.rmtree(storage.resolve(Storage.work_dir(sid)))
    with open_db(client) as db:
        row = db.get(SessionModel, sid)
        assert row is not None
        row.stems = stems
        db.commit()
    return stems
