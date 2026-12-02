import os
import threading
import time
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.domain.errors import AppError
from app.main import create_app
from app.pipeline.proc import Attachable, CancelToken
from app.pipeline.queue import JobCancelledError
from app.services.previews import (
    PreviewEntry,
    PreviewJanitor,
    PreviewService,
    preview_id,
    select_previews_to_remove,
)
from app.storage import Storage

URL = "https://www.youtube.com/watch?v=abc123"
MB = 1024 * 1024


class FakePreviews:
    """`download_preview` sem subprocess: grava `size` bytes, ou espera/falha sob comando."""

    def __init__(self, size: int = 1000) -> None:
        self.size = size
        self.calls: list[str] = []
        self.hold: threading.Event | None = None
        self.error: AppError | None = None

    def download_preview(
        self, url: str, dest_dir: Path, *, seconds: int, timeout: float, ctx: Attachable
    ) -> Path:
        self.calls.append(url)
        dest_dir.mkdir(parents=True, exist_ok=True)
        (dest_dir / "preview.m4a.part").write_bytes(b"x")
        if self.hold is not None:
            while not self.hold.wait(0.02):
                if ctx.cancelled:
                    raise JobCancelledError
        if self.error is not None:
            raise self.error
        (dest_dir / "preview.m4a.part").unlink()
        path = dest_dir / "preview.m4a"
        path.write_bytes(b"a" * self.size)
        return path


class Clock:
    def __init__(self) -> None:
        self.now = time.time()

    def __call__(self) -> float:
        return self.now


@pytest.fixture
def clock() -> Clock:
    return Clock()


@pytest.fixture
def fake() -> FakePreviews:
    return FakePreviews()


def make_service(
    tmp_path: Path, fake: FakePreviews, clock: Clock, *, max_bytes: int = 200 * MB
) -> PreviewService:
    return PreviewService(
        Storage(tmp_path),
        fake,
        seconds=30,
        timeout_s=10,
        ttl_s=15 * 60,
        max_bytes=max_bytes,
        clock=clock,
    )


def age(service: PreviewService, pid: str, seconds_ago: float) -> None:
    folder = service.root / pid
    when = service.clock() - seconds_ago
    for path in [folder, *folder.iterdir()]:
        os.utime(path, (when, when))


# --- regra pura ----------------------------------------------------------------------


def test_selecao_tira_as_vencidas_e_as_mais_antigas_alem_do_limite() -> None:
    now = 10_000.0
    entries = [
        PreviewEntry("vencida", now - 16 * 60, 10),
        PreviewEntry("nova", now - 10, 80),
        PreviewEntry("media", now - 60, 80),
        PreviewEntry("antiga", now - 600, 80),
    ]

    removed = select_previews_to_remove(entries, now=now, ttl_s=15 * 60, max_bytes=200)

    # 80 + 80 cabem em 200; a terceira mais nova já passa.
    assert removed == ["vencida", "antiga"]


def test_selecao_nunca_tira_a_que_esta_baixando() -> None:
    now = 10_000.0
    entries = [PreviewEntry("baixando", now - 3600, 150), PreviewEntry("outra", now - 5, 100)]

    removed = select_previews_to_remove(
        entries, now=now, ttl_s=900, max_bytes=200, keep=["baixando"]
    )

    assert removed == ["outra"]


# --- serviço ---------------------------------------------------------------------------


def test_previa_baixa_na_pasta_temporaria_e_reaproveita(
    tmp_path: Path, fake: FakePreviews, clock: Clock
) -> None:
    service = make_service(tmp_path, fake, clock)

    out = service.create(URL, CancelToken())
    again = service.create(URL, CancelToken())

    assert out.id == again.id == preview_id(URL)
    assert fake.calls == [URL]
    path, media_type = service.audio(out.id)
    assert path == tmp_path / "previews" / out.id / "preview.m4a"
    assert media_type == "audio/mp4"


def test_link_invalido(tmp_path: Path, fake: FakePreviews, clock: Clock) -> None:
    service = make_service(tmp_path, fake, clock)

    with pytest.raises(AppError) as exc:
        service.create("não é link", CancelToken())

    assert exc.value.code == "invalid_preview_url"
    assert fake.calls == []


def test_falha_nao_deixa_sobra(tmp_path: Path, fake: FakePreviews, clock: Clock) -> None:
    fake.error = AppError("video_unavailable", "Este vídeo não está disponível.", 422)
    service = make_service(tmp_path, fake, clock)

    with pytest.raises(AppError) as exc:
        service.create(URL, CancelToken())

    assert exc.value.code == "video_unavailable"
    assert not (service.root / preview_id(URL)).exists()


def test_cancelar_interrompe_e_apaga(tmp_path: Path, fake: FakePreviews, clock: Clock) -> None:
    fake.hold = threading.Event()
    service = make_service(tmp_path, fake, clock)
    token = CancelToken()
    timer = threading.Timer(0.1, token.cancel)
    timer.start()

    with pytest.raises(AppError) as exc:
        service.create(URL, token)

    assert exc.value.code == "preview_cancelled"
    assert not (service.root / preview_id(URL)).exists()


def test_apagar_previa(tmp_path: Path, fake: FakePreviews, clock: Clock) -> None:
    service = make_service(tmp_path, fake, clock)
    pid = service.create(URL, CancelToken()).id

    service.delete(pid)
    service.delete(pid)  # já apagada: ok

    assert not (service.root / pid).exists()
    with pytest.raises(AppError) as exc:
        service.audio(pid)
    assert exc.value.code == "preview_not_found"


def test_id_estranho_nao_sai_da_pasta(tmp_path: Path, fake: FakePreviews, clock: Clock) -> None:
    service = make_service(tmp_path, fake, clock)

    for bad in ("../stemma.db", "ABC", ""):
        with pytest.raises(AppError) as exc:
            service.audio(bad)
        assert exc.value.code == "preview_not_found"


def test_varredura_apaga_as_vencidas(tmp_path: Path, fake: FakePreviews, clock: Clock) -> None:
    service = make_service(tmp_path, fake, clock)
    old = service.create("https://youtu.be/velho", CancelToken()).id
    new = service.create("https://youtu.be/novo", CancelToken()).id
    age(service, old, 16 * 60)
    age(service, new, 14 * 60)
    (service.root / "sobra.txt").write_text("x")

    report = service.sweep()

    assert sorted(report.removed) == sorted([old, "sobra.txt"])
    assert not (service.root / old).exists()
    assert (service.root / new).exists()


def test_usar_de_novo_renova_o_prazo(tmp_path: Path, fake: FakePreviews, clock: Clock) -> None:
    service = make_service(tmp_path, fake, clock)
    pid = service.create(URL, CancelToken()).id
    age(service, pid, 14 * 60)

    service.create(URL, CancelToken())
    clock.now += 5 * 60
    service.sweep()

    assert (service.root / pid).exists()


def test_limite_de_tamanho_tira_as_mais_antigas(
    tmp_path: Path, fake: FakePreviews, clock: Clock
) -> None:
    fake.size = 80
    service = make_service(tmp_path, fake, clock, max_bytes=200)
    ids = []
    for n in range(3):
        ids.append(service.create(f"https://youtu.be/{n}", CancelToken()).id)
        age(service, ids[-1], 60 * (3 - n))

    # A terceira já passou do limite na criação: a mais antiga saiu sozinha.
    assert not (service.root / ids[0]).exists()
    assert (service.root / ids[1]).exists()
    assert (service.root / ids[2]).exists()
    assert service.sweep().removed == []


def test_varredura_nao_mexe_na_que_esta_baixando(
    tmp_path: Path, fake: FakePreviews, clock: Clock
) -> None:
    fake.hold = threading.Event()
    service = make_service(tmp_path, fake, clock)
    worker = threading.Thread(target=service.create, args=(URL, CancelToken()))
    worker.start()
    folder = service.root / preview_id(URL)
    while not folder.exists():
        time.sleep(0.01)
    age(service, preview_id(URL), 3600)

    service.sweep()
    service.delete(preview_id(URL))

    assert folder.exists()
    fake.hold.set()
    worker.join(5)
    assert service.audio(preview_id(URL))[0].is_file()


def test_faxineiro_varre_na_subida(tmp_path: Path, fake: FakePreviews, clock: Clock) -> None:
    service = make_service(tmp_path, fake, clock)
    pid = service.create(URL, CancelToken()).id
    age(service, pid, 3600)
    janitor = PreviewJanitor(service, interval_s=60)

    janitor.start()
    try:
        deadline = time.monotonic() + 5
        while (service.root / pid).exists() and time.monotonic() < deadline:
            time.sleep(0.02)
    finally:
        janitor.stop()

    assert not (service.root / pid).exists()


# --- API -------------------------------------------------------------------------------


@pytest.fixture
def preview_client(migrated: Settings, fake: FakePreviews) -> Iterator[TestClient]:
    app = create_app(migrated, job_handlers={})
    app.state.previews.downloader = fake
    with TestClient(app) as test_client:
        yield test_client


def test_api_da_previa(preview_client: TestClient) -> None:
    created = preview_client.post("/api/previews", json={"source_url": URL})

    assert created.status_code == 201
    pid = created.json()["id"]
    audio = preview_client.get(f"/api/previews/{pid}/audio")
    assert audio.status_code == 200
    assert audio.headers["content-type"] == "audio/mp4"
    assert audio.headers["cache-control"] == "no-store"
    assert audio.content == b"a" * 1000
    # Range: o <audio> pede pedaços.
    partial = preview_client.get(f"/api/previews/{pid}/audio", headers={"Range": "bytes=0-9"})
    assert partial.status_code == 206

    assert preview_client.delete(f"/api/previews/{pid}").status_code == 204
    gone = preview_client.get(f"/api/previews/{pid}/audio")
    assert gone.status_code == 404
    assert gone.json()["error"]["code"] == "preview_not_found"


def test_api_erros_da_previa(preview_client: TestClient, fake: FakePreviews) -> None:
    bad = preview_client.post("/api/previews", json={"source_url": "abc"})
    assert bad.status_code == 422
    assert bad.json()["error"]["code"] == "invalid_preview_url"

    assert preview_client.get("/api/previews/..%2Fstemma.db/audio").status_code in (404, 422)
    assert preview_client.delete("/api/previews/xyz").status_code == 422

    fake.error = AppError("youtube_login_required", "YouTube pediu login.", 503)
    failed = preview_client.post("/api/previews", json={"source_url": URL})
    assert failed.status_code == 503
    assert failed.json()["error"]["code"] == "youtube_login_required"


def test_previa_apagada_no_meio_do_reuso_baixa_de_novo(
    tmp_path: Path, fake: FakePreviews, clock: Clock, monkeypatch: pytest.MonkeyPatch
) -> None:
    service = make_service(tmp_path, fake, clock)
    service.create(URL, CancelToken())
    real_touch = service._touch
    calls = {"n": 0}

    def touch_after_sweep(folder: Path) -> None:
        calls["n"] += 1
        if calls["n"] == 1:
            # A varredura levou a pasta entre o "achou" e o "renovou o prazo".
            PreviewService._remove_folder(folder)
        real_touch(folder)

    monkeypatch.setattr(service, "_touch", touch_after_sweep)

    out = service.create(URL, CancelToken())

    assert fake.calls == [URL, URL]
    assert service.audio(out.id)[0].is_file()


def test_varredura_aguenta_arquivo_sumindo(tmp_path: Path) -> None:
    from app.services.previews import _mtime, _size

    missing = tmp_path / "sumiu"
    assert _mtime(missing) == 0.0
    assert _size(missing) == 0
