"""Músicas na nuvem (ADR 0030, #174): envio no fim do processamento, reenvio `stale` ao
reprocessar, lixeira ao excluir, primeira sincronia, reconciliação, pausa por outra instalação,
Drive cheio e o `storage` derivado de cada música."""

import json
import time
import uuid
from collections.abc import Iterator
from pathlib import Path

import pytest
from sqlalchemy import delete, select, update

from app.config import Settings
from app.db.models import CloudFileModel, ExportModel, JobModel, SessionModel
from app.domain.cloud import (
    SYNC_UPLOAD_PRIORITY,
    CloudFileKind,
    CloudState,
    LocalState,
    RemoteState,
)
from app.domain.enums import (
    ACTIVE_JOB_STATES,
    STEMS,
    ExportFormat,
    JobKind,
    JobState,
    SessionState,
)
from app.pipeline.queue import JobContext
from app.storage import Storage
from tests.cloud_fixtures import CHUNK, CloudApp, cloud_settings, make_cloud_app
from tests.conftest import create_session, open_db, session_row
from tests.fakes import wait_until
from tests.google_fake import FakeFile, FakeGoogle


class WritingProcess:
    """Processamento falso que grava arquivos de verdade (original, stems, peaks e capa).
    Cada rodada grava stems diferentes: reprocessar muda o MD5 deles."""

    def __init__(self, root: Path, *, stem_bytes: int = 3000, with_source: bool = True) -> None:
        self.root = root
        self.stem_bytes = stem_bytes
        self.with_source = with_source
        self.runs = 0

    def write(self, rel: str, data: bytes) -> None:
        path = self.root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)

    def run(self, ctx: JobContext) -> None:
        self.runs += 1
        sid = ctx.session.id
        values: dict[str, object] = {}
        if self.with_source and ctx.session.source_audio is None:
            rel = Storage.source_audio(sid, "webm")
            self.write(rel, b"original-" + sid.bytes * 50)
            values["source_audio"] = rel
        stems: dict[str, str] = {}
        for stem in STEMS:
            rel = Storage.stem_audio(sid, stem.value, "webm")
            unit = f"{stem.value}-{self.runs}-".encode()
            self.write(rel, (unit * (self.stem_bytes // len(unit) + 1))[: self.stem_bytes])
            self.write(Storage.stem_peaks(sid, stem.value), json.dumps([self.runs, 1]).encode())
            stems[stem.value] = rel
        self.write(Storage.cover_panel(sid), b'{"cover": 1}')
        ctx.save(session={**values, "stems": stems})


@pytest.fixture
def writer(migrated: Settings) -> WritingProcess:
    return WritingProcess(migrated.storage_root)


@pytest.fixture
def cloud(migrated: Settings, writer: WritingProcess) -> Iterator[CloudApp]:
    yield from make_cloud_app(cloud_settings(migrated), job_handlers={JobKind.PROCESS: writer})


# --- utilidades ----------------------------------------------------------------------------


def jobs_of(app: CloudApp, kind: JobKind) -> list[JobModel]:
    with open_db(app.client) as db:
        return list(
            db.scalars(select(JobModel).where(JobModel.kind == kind).order_by(JobModel.created_at))
        )


def cloud_idle(app: CloudApp) -> bool:
    with open_db(app.client) as db:
        return (
            db.scalar(
                select(JobModel.id)
                .where(
                    JobModel.kind.like("cloud_%"),
                    JobModel.state.in_(ACTIVE_JOB_STATES),
                    JobModel.next_attempt_at.is_(None),
                )
                .limit(1)
            )
            is None
        )


def wait_idle(app: CloudApp, timeout: float = 10) -> None:
    wait_until(lambda: cloud_idle(app), timeout)


def files_of(app: CloudApp, session_id: object | None) -> list[CloudFileModel]:
    with open_db(app.client) as db:
        statement = select(CloudFileModel).order_by(CloudFileModel.kind, CloudFileModel.name)
        if session_id is None:
            statement = statement.where(CloudFileModel.session_id.is_(None))
        else:
            statement = statement.where(CloudFileModel.session_id == uuid.UUID(str(session_id)))
        return list(db.scalars(statement))


def storage_of(app: CloudApp, session_id: object) -> str:
    body: dict[str, str] = app.client.get(f"/api/sessions/{session_id}").json()
    return body["storage"]


def process(app: CloudApp, **overrides: object) -> uuid.UUID:
    """Cria, processa e espera a música ficar pronta e a nuvem parar."""
    session = create_session(app.client, **overrides)
    response = app.client.post(f"/api/sessions/{session['id']}/process")
    assert response.status_code == 201, response.text
    sid = uuid.UUID(str(session["id"]))
    wait_until(lambda: session_row(app.client, sid).state is SessionState.READY)
    account = app.account()
    if account.state is CloudState.CONNECTED and account.uploads_paused_at is None:
        # O envio entra na fila logo depois do fim do processamento.
        wait_until(lambda: any(j.session_id == sid for j in jobs_of(app, JobKind.CLOUD_UPLOAD)))
    else:
        time.sleep(0.2)
    wait_idle(app)
    return sid


def ready_library(app: CloudApp, root: Path, count: int, *, stems: int = 4) -> list[uuid.UUID]:
    """`count` músicas prontas com arquivos pequenos no disco, sem passar pela fila."""
    ids: list[uuid.UUID] = []
    with open_db(app.client) as db:
        for n in range(count):
            sid = uuid.uuid4()
            files: dict[str, str] = {}
            for stem in STEMS[:stems]:
                rel = Storage.stem_audio(sid, stem.value, "webm")
                path = root / rel
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(f"{sid}-{stem.value}".encode())
                files[stem.value] = rel
            db.add(
                SessionModel(
                    id=sid,
                    code=f"T-{n:04d}",
                    source_url="https://www.youtube.com/watch?v=x",
                    artist="Artista",
                    title=f"Música {n}",
                    artist_key="artista",
                    search_key=f"musica {n}",
                    state=SessionState.READY,
                    stems=files,
                )
            )
            ids.append(sid)
        db.commit()
    return ids


def live_for(google: FakeGoogle, session_id: uuid.UUID) -> list[FakeFile]:
    return [f for f in google.live(session_id=str(session_id)) if "name" in f.props]


def reconcile(app: CloudApp) -> None:
    response = app.client.post("/api/cloud/sync")
    assert response.status_code == 200, response.text
    wait_until(lambda: jobs_of(app, JobKind.CLOUD_RECONCILE)[-1].state is JobState.DONE)
    wait_idle(app)


def local_md5(root: Path, rel: str) -> str:
    import hashlib

    return hashlib.md5((root / rel).read_bytes()).hexdigest()


# --- processar e enviar ---------------------------------------------------------------------


def test_musica_processada_fica_local_com_tudo_conferido_no_drive(
    cloud: CloudApp, migrated: Settings
) -> None:
    cloud.connect()
    wait_idle(cloud)
    sid = process(cloud)

    rows = files_of(cloud, sid)
    kinds = sorted((r.kind.value, r.name) for r in rows)
    assert kinds == sorted(
        [("source", ""), ("cover", "cover")]
        + [("stem", s.value) for s in STEMS]
        + [("peaks", s.value) for s in STEMS]
    )
    root = migrated.storage_root
    for row in rows:
        assert row.remote_state is RemoteState.VERIFIED
        assert row.local_state is LocalState.PRESENT
        assert row.md5 == row.remote_md5 == local_md5(root, row.rel_path)
        assert row.upload_uri is None
        assert cloud.google.files[row.remote_id or ""].content == (root / row.rel_path).read_bytes()
    assert storage_of(cloud, sid) == "local"

    # Layout: Stemma/musicas/{session_id}/(source, cover, stems/…) com appProperties.
    [root_folder] = cloud.google.live(stemma_root="1")
    [music] = cloud.google.live(kind="musicas_folder")
    [folder] = cloud.google.live(kind="session_folder", session_id=str(sid))
    [stems_folder] = cloud.google.live(kind="stems_folder", session_id=str(sid))
    assert music.parents == [root_folder.id]
    assert folder.parents == [music.id] and folder.name == str(sid)
    assert stems_folder.parents == [folder.id]
    by_name = {f.name: f for f in live_for(cloud.google, sid)}
    assert by_name["source.webm"].parents == [folder.id]
    assert by_name["cover.json"].parents == [folder.id]
    assert by_name["vocals.webm"].parents == [stems_folder.id]
    assert by_name["vocals.peaks.json"].props == {
        "stemma": "1",
        "session_id": str(sid),
        "kind": "peaks",
        "name": "vocals",
    }
    # Fora do dock.
    assert {j["kind"] for j in cloud.client.get("/api/jobs").json()["items"]} == {"process"}
    [upload] = jobs_of(cloud, JobKind.CLOUD_UPLOAD)
    assert upload.dismissed_at is not None
    assert upload.priority == 30

    library = cloud.client.get("/api/cloud").json()["library"]
    assert library["cloud_files"] == len(rows)
    assert library["cloud_bytes"] == sum(r.size_bytes or 0 for r in rows)
    assert library["pending_sessions"] == 0
    assert library["pending_files"] == 0


def test_sem_conta_nada_vai_para_a_nuvem(cloud: CloudApp) -> None:
    sid = process(cloud)
    assert files_of(cloud, sid) == []
    assert jobs_of(cloud, JobKind.CLOUD_UPLOAD) == []
    assert storage_of(cloud, sid) == "local_only"


def test_musica_sem_original_sobe_stems_peaks_e_capa(
    cloud: CloudApp, writer: WritingProcess
) -> None:
    writer.with_source = False  # processada antes da #153
    cloud.connect()
    sid = process(cloud)
    kinds = {r.kind for r in files_of(cloud, sid)}
    assert kinds == {CloudFileKind.STEM, CloudFileKind.PEAKS, CloudFileKind.COVER}
    assert all(r.remote_state is RemoteState.VERIFIED for r in files_of(cloud, sid))
    assert storage_of(cloud, sid) == "local"


def test_upload_grande_em_pedacos_e_progresso(cloud: CloudApp, writer: WritingProcess) -> None:
    writer.stem_bytes = 3 * CHUNK + 100
    cloud.connect()
    sid = process(cloud)
    vocals = next(r for r in files_of(cloud, sid) if r.name == "vocals" and r.kind == "stem")
    assert vocals.size_bytes == 3 * CHUNK + 100
    assert vocals.remote_state is RemoteState.VERIFIED
    assert jobs_of(cloud, JobKind.CLOUD_UPLOAD)[-1].progress == 100


# --- reprocessar ----------------------------------------------------------------------------


def test_reprocessar_marca_stale_e_reenvia_no_mesmo_id(cloud: CloudApp, migrated: Settings) -> None:
    cloud.connect()
    sid = process(cloud)
    before = {(r.kind, r.name): r for r in files_of(cloud, sid)}
    revisions = len(cloud.google.files)

    response = cloud.client.post(f"/api/sessions/{sid}/reprocess")
    assert response.status_code == 201, response.text
    wait_until(lambda: len(jobs_of(cloud, JobKind.CLOUD_UPLOAD)) == 2)
    wait_idle(cloud)

    after = {(r.kind, r.name): r for r in files_of(cloud, sid)}
    for key, row in after.items():
        assert row.remote_state is RemoteState.VERIFIED
        assert row.remote_id == before[key].remote_id, key  # mesmo id
        assert row.md5 == row.remote_md5 == local_md5(migrated.storage_root, row.rel_path)
    vocals = after[(CloudFileKind.STEM, "vocals")]
    assert vocals.md5 != before[(CloudFileKind.STEM, "vocals")].md5
    assert cloud.google.files[vocals.remote_id or ""].content.startswith(b"vocals-2-")
    # O original não mudou: não subiu de novo.
    assert (
        after[(CloudFileKind.SOURCE, "")].uploaded_at
        == before[(CloudFileKind.SOURCE, "")].uploaded_at
    )
    # Nenhum arquivo novo no Drive: versões novas nos mesmos ids.
    assert len(cloud.google.files) == revisions
    assert storage_of(cloud, sid) == "local"


def test_reprocessar_deixa_stale_ate_o_fim_do_job(cloud: CloudApp, migrated: Settings) -> None:
    cloud.connect()
    sid = process(cloud)
    # Fila parada para ver o estado entre o pedido e o fim do job.
    cloud.client.app.state.job_runner.stop()  # type: ignore[attr-defined]
    response = cloud.client.post(f"/api/sessions/{sid}/reprocess")
    assert response.status_code == 201
    states = {(r.kind, r.remote_state) for r in files_of(cloud, sid)}
    assert (CloudFileKind.STEM, RemoteState.STALE) in states
    assert (CloudFileKind.PEAKS, RemoteState.STALE) in states
    assert (CloudFileKind.SOURCE, RemoteState.VERIFIED) in states
    assert storage_of(cloud, sid) == "local_only"


# --- excluir --------------------------------------------------------------------------------


def test_excluir_manda_tudo_para_a_lixeira_do_drive(cloud: CloudApp) -> None:
    cloud.connect()
    sid = process(cloud)
    remote_ids = {r.remote_id for r in files_of(cloud, sid)}
    assert len(live_for(cloud.google, sid)) == len(remote_ids)

    assert cloud.client.delete(f"/api/sessions/{sid}").status_code == 204
    wait_idle(cloud)

    for remote_id in remote_ids:
        assert cloud.google.files[remote_id or ""].trashed  # lixeira, nunca apagado
    assert live_for(cloud.google, sid) == []
    assert cloud.google.live(kind="session_folder", session_id=str(sid)) == []
    assert files_of(cloud, None) == []
    [trash] = jobs_of(cloud, JobKind.CLOUD_TRASH)
    assert trash.state is JobState.DONE


def test_on_delete_set_null_deixa_os_orfaos_ate_o_cloud_trash(cloud: CloudApp) -> None:
    cloud.connect()
    sid = process(cloud)
    count = len(files_of(cloud, sid))
    cloud.google.offline = True

    assert cloud.client.delete(f"/api/sessions/{sid}").status_code == 204

    # Sem internet: as linhas ficam órfãs (session_id nulo) e o job espera em backoff.
    wait_until(lambda: jobs_of(cloud, JobKind.CLOUD_TRASH)[-1].retries >= 1)
    orphans = files_of(cloud, None)
    assert len(orphans) == count
    assert all(r.remote_id for r in orphans)
    assert cloud.client.get("/api/cloud").json()["library"]["trash_pending"] == count
    assert cloud.google.live(session_id=str(sid))  # nada foi para a lixeira ainda

    cloud.google.offline = False
    with open_db(cloud.client) as db:
        db.execute(update(JobModel).values(next_attempt_at=None))
        db.commit()
    cloud.client.app.state.job_runner.wake()  # type: ignore[attr-defined]
    wait_idle(cloud)
    assert files_of(cloud, None) == []
    assert live_for(cloud.google, sid) == []


def test_excluir_no_meio_do_envio_cancela_antes_e_limpa_o_drive(
    cloud: CloudApp, writer: WritingProcess
) -> None:
    writer.stem_bytes = 6 * CHUNK
    cloud.connect()
    wait_idle(cloud)
    cloud.google.chunk_delay = 0.05
    session = create_session(cloud.client)
    sid = uuid.UUID(str(session["id"]))
    assert cloud.client.post(f"/api/sessions/{sid}/process").status_code == 201
    wait_until(
        lambda: any(j.state is JobState.RUNNING for j in jobs_of(cloud, JobKind.CLOUD_UPLOAD))
    )
    wait_until(lambda: any(r.upload_uri for r in files_of(cloud, sid)))

    assert cloud.client.delete(f"/api/sessions/{sid}").status_code == 204

    wait_idle(cloud)
    cloud.google.chunk_delay = 0
    # O envio foi cancelado e a linha do job saiu junto com a música; o que chegou ao Drive
    # foi para a lixeira, e nada ficou órfão no banco.
    assert jobs_of(cloud, JobKind.CLOUD_UPLOAD) == []
    assert live_for(cloud.google, sid) == []
    assert files_of(cloud, None) == []


# --- primeira sincronia ---------------------------------------------------------------------


def test_primeira_sincronia_poe_a_biblioteca_na_fila_em_prioridade_baixa(
    cloud: CloudApp, migrated: Settings
) -> None:
    ids = ready_library(cloud, migrated.storage_root, 3)
    assert all(storage_of(cloud, sid) == "local_only" for sid in ids)

    cloud.connect()
    wait_idle(cloud)

    uploads = jobs_of(cloud, JobKind.CLOUD_UPLOAD)
    assert {j.session_id for j in uploads} == set(ids)
    assert {j.priority for j in uploads} == {SYNC_UPLOAD_PRIORITY}
    for sid in ids:
        rows = files_of(cloud, sid)
        assert len(rows) == 4
        assert all(r.remote_state is RemoteState.VERIFIED for r in rows)
        assert storage_of(cloud, sid) == "local"


def test_primeira_sincronia_de_300_musicas_nao_atrasa_export_nem_separacao(
    migrated: Settings,
) -> None:
    class Quick:
        def __init__(self) -> None:
            self.finished: list[float] = []

        def run(self, ctx: JobContext) -> None:
            self.finished.append(time.monotonic())

    quick_process, quick_export = Quick(), Quick()
    google = FakeGoogle()
    google.chunk_delay = 0.01  # cada arquivo leva um tempo: a fila de nuvem fica cheia
    handlers = {JobKind.PROCESS: quick_process, JobKind.EXPORT: quick_export}
    apps = make_cloud_app(cloud_settings(migrated), google, job_handlers=handlers)
    app = next(apps)
    try:
        ids = ready_library(app, migrated.storage_root, 300, stems=1)
        app.connect()
        wait_until(lambda: len(jobs_of(app, JobKind.CLOUD_UPLOAD)) == 300)
        wait_until(
            lambda: any(j.state is JobState.RUNNING for j in jobs_of(app, JobKind.CLOUD_UPLOAD))
        )

        started = time.monotonic()
        draft = create_session(app.client, title="Nova")
        assert app.client.post(f"/api/sessions/{draft['id']}/process").status_code == 201
        with open_db(app.client) as db:
            export = ExportModel(session_id=ids[-1], format=ExportFormat.MP3, levels={})
            db.add(export)
            db.flush()
            db.add(JobModel(kind=JobKind.EXPORT, session_id=ids[-1], export_id=export.id))
            db.commit()
        app.client.app.state.job_runner.wake()  # type: ignore[attr-defined]
        wait_until(lambda: quick_process.finished and quick_export.finished, timeout=3)
        assert quick_process.finished[0] - started < 3
        assert quick_export.finished[0] - started < 3
        # A sincronia ainda estava longe do fim: as duas não esperaram por ela.
        pending = [j for j in jobs_of(app, JobKind.CLOUD_UPLOAD) if j.state in ACTIVE_JOB_STATES]
        assert len(pending) > 200
    finally:
        apps.close()


# --- reconciliação --------------------------------------------------------------------------


def test_arquivo_apagado_pelo_navegador_e_reenviado(cloud: CloudApp) -> None:
    cloud.connect()
    sid = process(cloud)
    vocals = next(r for r in files_of(cloud, sid) if r.kind == "stem" and r.name == "vocals")
    cloud.google.files[vocals.remote_id or ""].trashed = True  # pelo navegador

    reconcile(cloud)

    again = next(r for r in files_of(cloud, sid) if r.kind == "stem" and r.name == "vocals")
    assert again.remote_state is RemoteState.VERIFIED
    assert again.remote_id != vocals.remote_id
    assert (
        cloud.google.files[again.remote_id or ""].content
        == cloud.google.files[vocals.remote_id or ""].content
    )
    assert storage_of(cloud, sid) == "local"


def test_md5_local_corrompido_e_reenviado_no_mesmo_id(cloud: CloudApp, migrated: Settings) -> None:
    cloud.connect()
    sid = process(cloud)
    drums = next(r for r in files_of(cloud, sid) if r.kind == "stem" and r.name == "drums")
    path = migrated.storage_root / drums.rel_path
    path.write_bytes(b"corrompido" * 100)

    reconcile(cloud)

    again = next(r for r in files_of(cloud, sid) if r.kind == "stem" and r.name == "drums")
    assert again.remote_id == drums.remote_id
    assert again.remote_state is RemoteState.VERIFIED
    assert again.md5 == again.remote_md5 == local_md5(migrated.storage_root, again.rel_path)
    assert cloud.google.files[again.remote_id or ""].content == b"corrompido" * 100


def test_copia_remota_divergente_e_reenviada(cloud: CloudApp) -> None:
    cloud.connect()
    sid = process(cloud)
    bass = next(r for r in files_of(cloud, sid) if r.kind == "stem" and r.name == "bass")
    cloud.google.files[bass.remote_id or ""].content = b"outra coisa"

    reconcile(cloud)

    again = next(r for r in files_of(cloud, sid) if r.kind == "stem" and r.name == "bass")
    assert again.remote_id == bass.remote_id
    assert again.remote_state is RemoteState.VERIFIED
    assert cloud.google.files[again.remote_id or ""].content != b"outra coisa"


def test_sumiu_do_drive_sem_copia_local_vira_missing_e_aparece_na_tela(
    cloud: CloudApp, migrated: Settings
) -> None:
    cloud.connect()
    sid = process(cloud)
    other = next(r for r in files_of(cloud, sid) if r.kind == "stem" and r.name == "other")
    del cloud.google.files[other.remote_id or ""]
    (migrated.storage_root / other.rel_path).unlink()
    total_before = len(cloud.google.files)

    reconcile(cloud)

    row = next(r for r in files_of(cloud, sid) if r.kind == "stem" and r.name == "other")
    assert row.remote_state is RemoteState.MISSING
    assert row.remote_id is None
    assert row.last_error_code == "cloud_missing"
    # Nada foi apagado nem mandado para a lixeira.
    assert len(cloud.google.files) == total_before
    assert not any(f.trashed for f in cloud.google.files.values())
    library = cloud.client.get("/api/cloud").json()["library"]
    assert library["issues_total"] == 1
    [issue] = library["issues"]
    assert issue["session_id"] == str(sid)
    assert issue["kind"] == "stem" and issue["name"] == "other"
    assert issue["remote_state"] == "missing"
    assert "Sumiu do Google Drive" in issue["message"]
    assert storage_of(cloud, sid) == "local_only"

    # Uma segunda reconciliação continua acusando (não some sozinho).
    reconcile(cloud)
    assert cloud.client.get("/api/cloud").json()["library"]["issues_total"] == 1


def test_reconciliacao_adota_arquivo_enviado_sem_o_id_no_banco(cloud: CloudApp) -> None:
    cloud.connect()
    sid = process(cloud)
    vocals = next(r for r in files_of(cloud, sid) if r.kind == "stem" and r.name == "vocals")
    with open_db(cloud.client) as db:
        # Queda entre o fim do envio e a gravação no banco.
        db.execute(
            update(CloudFileModel)
            .where(CloudFileModel.id == vocals.id)
            .values(remote_id=None, remote_md5=None, remote_state=RemoteState.UPLOADING)
        )
        db.commit()
    total = len(cloud.google.files)

    reconcile(cloud)

    again = next(r for r in files_of(cloud, sid) if r.kind == "stem" and r.name == "vocals")
    assert again.remote_id == vocals.remote_id
    assert again.remote_state is RemoteState.VERIFIED
    assert len(cloud.google.files) == total  # nada subiu de novo


def test_reconciliacao_envia_musica_que_ficou_de_fora(cloud: CloudApp, migrated: Settings) -> None:
    cloud.connect()
    wait_idle(cloud)
    [sid] = ready_library(cloud, migrated.storage_root, 1)
    assert files_of(cloud, sid) == []

    reconcile(cloud)

    assert len(files_of(cloud, sid)) == 4
    assert storage_of(cloud, sid) == "local"


def test_upload_retomado_pela_sessao_gravada(cloud: CloudApp, writer: WritingProcess) -> None:
    writer.stem_bytes = 4 * CHUNK
    writer.with_source = False
    cloud.connect()
    wait_idle(cloud)
    # Três quedas seguidas no 2º pedaço: o job volta para a fila com a sessão gravada.
    cloud.google.drop_chunks = {2, 3, 4}
    session = create_session(cloud.client)
    sid = uuid.UUID(str(session["id"]))
    assert cloud.client.post(f"/api/sessions/{sid}/process").status_code == 201
    wait_until(
        lambda: (
            jobs_of(cloud, JobKind.CLOUD_UPLOAD)
            and jobs_of(cloud, JobKind.CLOUD_UPLOAD)[-1].retries == 1
        )
    )

    [pending] = [r for r in files_of(cloud, sid) if r.upload_uri]
    assert pending.remote_state is RemoteState.UPLOADING
    assert pending.upload_offset > 0
    sessions_before = len(cloud.google.uploads)
    assert storage_of(cloud, sid) == "uploading"

    with open_db(cloud.client) as db:
        db.execute(update(JobModel).values(next_attempt_at=None))
        db.commit()
    cloud.client.app.state.job_runner.wake()  # type: ignore[attr-defined]
    wait_idle(cloud)

    row = next(r for r in files_of(cloud, sid) if r.id == pending.id)
    assert row.remote_state is RemoteState.VERIFIED
    assert row.upload_uri is None
    # O arquivo interrompido continuou na mesma sessão do Drive (os outros abriram as suas).
    assert pending.upload_uri in {
        f"https://drive.test/upload/session/{key}" for key in cloud.google.uploads
    }
    others = len([r for r in files_of(cloud, sid) if r.id != pending.id and r.uploaded_at])
    assert len(cloud.google.uploads) - sessions_before <= others
    assert storage_of(cloud, sid) == "local"


# --- pausas ---------------------------------------------------------------------------------


def test_outra_instalacao_pausa_e_nada_mais_sobe(cloud: CloudApp) -> None:
    cloud.connect()
    # Com músicas na biblioteca (vazia, o Drive de outro PC é uma oferta de restauro, #176).
    first = process(cloud)
    assert cloud.client.post("/api/cloud/backup").status_code == 200
    wait_idle(cloud)
    uploads_before = len(jobs_of(cloud, JobKind.CLOUD_UPLOAD))
    [manifest] = cloud.google.live(kind="manifest")
    data = json.loads(manifest.content)
    data["install_id"] = str(uuid.uuid4())
    manifest.content = json.dumps(data).encode()

    reconcile(cloud)
    cloud.wait_state(CloudState.PAUSED)

    sid = process(cloud, title="Outra")
    assert len(jobs_of(cloud, JobKind.CLOUD_UPLOAD)) == uploads_before
    assert first != sid
    assert files_of(cloud, sid) == []
    assert live_for(cloud.google, sid) == []
    # Pausado ainda é "conta": a música está só no PC.
    assert storage_of(cloud, sid) == "local_only"


def test_drive_cheio_pausa_os_envios_e_volta_com_espaco(cloud: CloudApp) -> None:
    cloud.connect()
    wait_idle(cloud)
    cloud.google.full = True
    cloud.google.quota_limit = 1000
    cloud.google.extra_usage = 1000

    sid = process(cloud)

    account = cloud.account()
    assert account.uploads_paused_at is not None
    assert account.last_error_code == "cloud_quota_exceeded"
    body = cloud.client.get("/api/cloud").json()
    assert body["last_error_message"].startswith("Seu Drive está cheio")
    assert body["library"]["uploads_paused"] is True
    assert body["library"]["pending_sessions"] == 1
    assert all(r.remote_state is not RemoteState.VERIFIED for r in files_of(cloud, sid))
    # Pausado: a próxima música nem entra na fila de envio.
    second = process(cloud, title="Outra")
    assert [j.session_id for j in jobs_of(cloud, JobKind.CLOUD_UPLOAD)] == [sid]

    # Ainda sem espaço: a reconciliação mantém a pausa.
    reconcile_job_count = len(jobs_of(cloud, JobKind.CLOUD_RECONCILE))
    with open_db(cloud.client) as db:
        from app.services.cloud import enqueue_cloud_job

        enqueue_cloud_job(db, JobKind.CLOUD_RECONCILE)
        db.commit()
    cloud.client.app.state.job_runner.wake()  # type: ignore[attr-defined]
    wait_until(lambda: len(jobs_of(cloud, JobKind.CLOUD_RECONCILE)) > reconcile_job_count)
    wait_idle(cloud)
    assert cloud.account().uploads_paused_at is not None

    # Liberou espaço: a reconciliação tira a pausa e envia as duas.
    cloud.google.full = False
    cloud.google.quota_limit = None
    with open_db(cloud.client) as db:
        from app.services.cloud import enqueue_cloud_job

        enqueue_cloud_job(db, JobKind.CLOUD_RECONCILE)
        db.commit()
    cloud.client.app.state.job_runner.wake()  # type: ignore[attr-defined]
    wait_until(lambda: cloud.account().uploads_paused_at is None)
    wait_idle(cloud)
    assert cloud.account().last_error_code is None
    assert storage_of(cloud, sid) == "local"
    assert storage_of(cloud, second) == "local"


def test_tentar_de_novo_tira_a_pausa_do_drive_cheio(cloud: CloudApp) -> None:
    cloud.connect()
    wait_idle(cloud)
    cloud.google.full = True
    sid = process(cloud)
    assert cloud.account().uploads_paused_at is not None
    cloud.google.full = False

    body = cloud.client.post("/api/cloud/sync").json()

    assert body["library"]["uploads_paused"] is False
    wait_until(lambda: storage_of(cloud, sid) == "local")


def test_sincronizar_sem_conta_e_recusado(cloud: CloudApp) -> None:
    response = cloud.client.post("/api/cloud/sync")
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "cloud_not_connected"


# --- storage derivado -----------------------------------------------------------------------


def test_storage_derivado(cloud: CloudApp, migrated: Settings) -> None:
    [sid] = ready_library(cloud, migrated.storage_root, 1)
    assert storage_of(cloud, sid) == "local_only"  # sem conta
    cloud.connect()
    wait_idle(cloud)
    assert storage_of(cloud, sid) == "local"

    def set_rows(**values: object) -> None:
        with open_db(cloud.client) as db:
            db.execute(
                update(CloudFileModel)
                .where(CloudFileModel.session_id == sid, CloudFileModel.name == "vocals")
                .values(**values)
            )
            db.commit()

    def add_job(kind: JobKind) -> uuid.UUID:
        with open_db(cloud.client) as db:
            job = JobModel(kind=kind, session_id=sid, priority=99, next_attempt_at=_future())
            db.add(job)
            db.commit()
            return job.id

    set_rows(remote_state=RemoteState.STALE)
    assert storage_of(cloud, sid) == "local_only"
    set_rows(remote_state=RemoteState.NONE)
    assert storage_of(cloud, sid) == "local_only"
    set_rows(remote_state=RemoteState.VERIFIED, local_state=LocalState.ABSENT)
    assert storage_of(cloud, sid) == "cloud_only"
    upload = add_job(JobKind.CLOUD_UPLOAD)
    assert storage_of(cloud, sid) == "uploading"
    fetch = add_job(JobKind.CLOUD_FETCH)
    assert storage_of(cloud, sid) == "downloading"
    with open_db(cloud.client) as db:
        db.execute(delete(JobModel).where(JobModel.id.in_([upload, fetch])))
        db.commit()
    # Peaks e capas fora do PC não tornam a música "só na nuvem" (ficam sempre no PC).
    set_rows(local_state=LocalState.PRESENT)
    with open_db(cloud.client) as db:
        db.execute(
            update(CloudFileModel)
            .where(CloudFileModel.session_id == sid)
            .values(local_state=LocalState.PRESENT)
        )
        db.commit()
    assert storage_of(cloud, sid) == "local"
    # A lista também traz o campo.
    items = cloud.client.get("/api/sessions").json()["items"]
    assert [i["storage"] for i in items] == ["local"]
    # Desconectar: tudo volta a ser "só no PC".
    cloud.client.post("/api/cloud/disconnect")
    assert storage_of(cloud, sid) == "local_only"


def _future() -> object:
    from datetime import timedelta

    from app.db.types import utcnow

    return utcnow() + timedelta(hours=1)


def test_session_updated_leva_o_storage_ao_vivo(cloud: CloudApp) -> None:
    cloud.connect()
    wait_idle(cloud)
    with cloud.client.websocket_connect("/ws") as ws:
        session = create_session(cloud.client)
        cloud.client.post(f"/api/sessions/{session['id']}/process")
        seen: list[str] = []
        deadline = time.monotonic() + 10
        while "local" not in seen and time.monotonic() < deadline:
            message = ws.receive_json()
            data = message["data"]
            if message["type"] == "session.updated" and data["session"]["id"] == session["id"]:
                seen.append(data["session"]["storage"])
        assert "uploading" in seen
        assert seen[-1] == "local"


def test_jobs_de_nuvem_da_musica_nao_bloqueiam_capa_nem_aparecem_no_dock(
    cloud: CloudApp, migrated: Settings
) -> None:
    cloud.connect()
    sid = process(cloud)
    with open_db(cloud.client) as db:
        db.add(JobModel(kind=JobKind.CLOUD_UPLOAD, session_id=sid, next_attempt_at=_future()))
        db.commit()
    assert all(j["kind"] != "cloud_upload" for j in cloud.client.get("/api/jobs").json()["items"])
    # Reprocessar cancela o envio pendente em vez de recusar.
    assert cloud.client.post(f"/api/sessions/{sid}/reprocess").status_code == 201
    cancelled = [j for j in jobs_of(cloud, JobKind.CLOUD_UPLOAD) if j.state is JobState.CANCELLED]
    assert cancelled
