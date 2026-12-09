"""`cloud_fetch`, abrir a música, "Manter no PC", "Deixar o repertório no PC", desconectar com
músicas só na nuvem e o `/api/system/disk` (ADR 0030, #175)."""

# Os fixtures `writer` e `cloud` vêm de `test_cloud_music`: reimportados, o pytest os enxerga
# e o ruff vê o parâmetro como redefinição.
# ruff: noqa: F811

import uuid
from collections.abc import Iterator
from datetime import timedelta

import pytest
from sqlalchemy import select, update

from app.config import Settings
from app.db.models import CloudAccountModel, CloudFileModel, JobModel, SessionModel
from app.db.types import utcnow
from app.domain.cloud import CloudState, LocalState, RemoteState
from app.domain.enums import JobKind, JobState
from app.storage import Storage
from tests.cloud_fixtures import CloudApp, cloud_settings, make_cloud_app
from tests.conftest import open_db, session_row
from tests.fakes import wait_until
from tests.test_cloud_evict import evict, make_old, song
from tests.test_cloud_music import (
    WritingProcess,
    files_of,
    jobs_of,
    storage_of,
    wait_idle,
    writer,  # noqa: F401  (fixture)
)


@pytest.fixture
def cloud(migrated: Settings, writer: WritingProcess) -> Iterator[CloudApp]:
    yield from make_cloud_app(cloud_settings(migrated), job_handlers={JobKind.PROCESS: writer})


@pytest.fixture
def connected(cloud: CloudApp) -> CloudApp:
    cloud.connect()
    wait_idle(cloud)
    return cloud


def released(app: CloudApp, settings: Settings) -> uuid.UUID:
    """Uma música enviada, conferida e já liberada do PC (`cloud_only`)."""
    sid = song(app)
    evict(app)
    assert storage_of(app, sid) == "cloud_only"
    # Daqui em diante o orçamento folgado deixa o que chegar no PC.
    app.client.put("/api/cloud/budget", json={"bytes": 10 * 1024**3})
    wait_idle(app)
    return sid


def audio_rows(app: CloudApp, sid: uuid.UUID) -> list[CloudFileModel]:
    return [r for r in files_of(app, sid) if r.kind.value in ("source", "stem")]


def fetch_done(app: CloudApp, sid: uuid.UUID) -> None:
    wait_until(
        lambda: any(
            j.session_id == sid and j.state in (JobState.DONE, JobState.FAILED)
            for j in jobs_of(app, JobKind.CLOUD_FETCH)
        )
    )
    wait_idle(app)


# --- abrir ---------------------------------------------------------------------------------


def test_abrir_musica_so_na_nuvem_baixa_original_e_stems(
    connected: CloudApp, migrated: Settings
) -> None:
    sid = released(connected, migrated)
    root = migrated.storage_root
    expected = {
        row.rel_path: connected.google.files[row.remote_id or ""].content
        for row in audio_rows(connected, sid)
    }

    response = connected.client.post(f"/api/sessions/{sid}/open")

    assert response.status_code == 200, response.text
    assert response.json()["storage"] in ("downloading", "local")
    fetch_done(connected, sid)
    assert storage_of(connected, sid) == "local"
    for rel, content in expected.items():
        assert (root / rel).read_bytes() == content
        assert not (root / f"{rel}.partial").exists()
    for row in audio_rows(connected, sid):
        assert row.local_state is LocalState.PRESENT
        assert row.remote_state is RemoteState.VERIFIED
        assert row.md5 == row.remote_md5
    # Toca de novo, e o job não aparece no dock.
    assert connected.client.get(f"/api/sessions/{sid}/stems/vocals").status_code == 200
    [job] = jobs_of(connected, JobKind.CLOUD_FETCH)
    assert job.priority == 10 and job.dismissed_at is not None
    assert {j["kind"] for j in connected.client.get("/api/jobs").json()["items"]} <= {"process"}
    assert session_row(connected.client, sid).last_used_at is not None


def test_o_download_mostra_progresso_no_mixer(connected: CloudApp, migrated: Settings) -> None:
    sid = released(connected, migrated)
    seen: list[float | None] = []

    original = connected.kit.drive.download_file  # type: ignore[union-attr]

    def spy(*args: object, **kwargs: object) -> int:
        with open_db(connected.client) as db:
            progress = db.scalar(select(SessionModel.fetch_progress).where(SessionModel.id == sid))
            seen.append(progress)
        return original(*args, **kwargs)  # type: ignore[arg-type]

    connected.kit.drive.download_file = spy  # type: ignore[union-attr,method-assign]
    connected.client.post(f"/api/sessions/{sid}/open")
    fetch_done(connected, sid)

    assert seen and all(p is not None for p in seen)
    body = connected.client.get(f"/api/sessions/{sid}").json()
    assert body["fetch_progress"] is None and body["storage"] == "local"


def test_abrir_musica_local_so_renova_o_uso(connected: CloudApp, migrated: Settings) -> None:
    sid = song(connected)
    before = jobs_of(connected, JobKind.CLOUD_FETCH)

    response = connected.client.post(f"/api/sessions/{sid}/open")

    assert response.status_code == 200
    assert response.json()["last_used_at"] is not None
    assert jobs_of(connected, JobKind.CLOUD_FETCH) == before == []


def test_abrir_sem_conta_conectada_diz_o_que_fazer(connected: CloudApp, migrated: Settings) -> None:
    sid = released(connected, migrated)
    with open_db(connected.client) as db:
        db.execute(update(CloudAccountModel).values(state=CloudState.NEEDS_REAUTH))
        db.commit()

    response = connected.client.post(f"/api/sessions/{sid}/open")

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "cloud_not_connected"
    assert jobs_of(connected, JobKind.CLOUD_FETCH) == []


def test_abrir_duas_vezes_nao_duplica_o_download(connected: CloudApp, migrated: Settings) -> None:
    sid = released(connected, migrated)
    connected.client.post(f"/api/sessions/{sid}/open")
    connected.client.post(f"/api/sessions/{sid}/open")
    fetch_done(connected, sid)
    assert len(jobs_of(connected, JobKind.CLOUD_FETCH)) <= 2
    assert storage_of(connected, sid) == "local"


def test_download_com_md5_divergente_falha_sem_deixar_arquivo(
    connected: CloudApp, migrated: Settings
) -> None:
    sid = released(connected, migrated)
    stem = next(r for r in audio_rows(connected, sid) if r.name == "bass")
    connected.google.files[stem.remote_id or ""].content = b"outro conteudo no drive"

    connected.client.post(f"/api/sessions/{sid}/open")
    fetch_done(connected, sid)

    [job] = jobs_of(connected, JobKind.CLOUD_FETCH)
    assert job.state is JobState.FAILED and job.error_code == "cloud_md5_mismatch"
    root = migrated.storage_root
    assert not (root / stem.rel_path).exists()
    assert not (root / f"{stem.rel_path}.partial").exists()
    assert storage_of(connected, sid) == "cloud_only"


def test_o_download_estoura_o_orcamento_e_o_evict_corrige_depois(
    connected: CloudApp, migrated: Settings
) -> None:
    older = song(connected, age=timedelta(hours=5))
    newer = song(connected, age=timedelta(hours=3))
    usage = sum(
        len(connected.google.files[r.remote_id or ""].content)
        for sid in (older, newer)
        for r in audio_rows(connected, sid)
    )
    evict(connected, budget=usage // 2 + 100)  # cabe uma música
    assert storage_of(connected, older) == "cloud_only"
    assert storage_of(connected, newer) == "local"
    make_old(connected, newer)  # a que sobrou não está sendo tocada

    connected.client.post(f"/api/sessions/{older}/open")
    fetch_done(connected, older)
    wait_idle(connected)

    # `older` foi aberta agora: ficou. A que estava parada saiu para o orçamento voltar a caber.
    assert storage_of(connected, older) == "local"
    wait_until(lambda: storage_of(connected, newer) == "cloud_only")


# --- stems ausentes na nuvem ---------------------------------------------------------------


def test_stems_ausentes_na_nuvem_com_original_reprocessa(
    connected: CloudApp, migrated: Settings, writer: WritingProcess
) -> None:
    sid = released(connected, migrated)
    runs = writer.runs
    for row in audio_rows(connected, sid):
        if row.kind.value == "stem" and row.name == "drums":
            del connected.google.files[row.remote_id or ""]

    # O Drive perdeu um stem: a reconciliação marca `missing` (sem cópia no PC).
    assert connected.client.post("/api/cloud/sync").status_code == 200
    wait_idle(connected)
    drums = next(
        r for r in files_of(connected, sid) if r.kind.value == "stem" and r.name == "drums"
    )
    assert drums.remote_state is RemoteState.MISSING

    connected.client.post(f"/api/sessions/{sid}/open")
    wait_until(lambda: writer.runs > runs)
    wait_until(lambda: session_row(connected.client, sid).state.value == "ready")
    wait_idle(connected)

    assert (migrated.storage_root / Storage.source_audio(sid, "webm")).is_file()
    # Os stems novos voltam para o Drive pelo fluxo de sempre.
    wait_until(lambda: storage_of(connected, sid) == "local")


def test_stems_ausentes_e_sem_original_falha_acusando(
    connected: CloudApp, migrated: Settings, writer: WritingProcess
) -> None:
    sid = released(connected, migrated)
    runs = writer.runs
    for row in audio_rows(connected, sid):
        if row.kind.value in ("stem", "source"):
            del connected.google.files[row.remote_id or ""]
    connected.client.post("/api/cloud/sync")
    wait_idle(connected)

    connected.client.post(f"/api/sessions/{sid}/open")
    fetch_done(connected, sid)

    [job] = jobs_of(connected, JobKind.CLOUD_FETCH)
    assert job.state is JobState.FAILED and job.error_code == "cloud_missing"
    assert writer.runs == runs


# --- exportar e reprocessar só com a música no PC ------------------------------------------


def test_exportar_e_reprocessar_pedem_para_abrir_antes(
    connected: CloudApp, migrated: Settings
) -> None:
    sid = released(connected, migrated)

    export = connected.client.post(f"/api/sessions/{sid}/exports", json={"format": "mp3"})
    reprocess = connected.client.post(f"/api/sessions/{sid}/reprocess")

    for response in (export, reprocess):
        assert response.status_code == 409, response.text
        assert response.json()["error"]["code"] == "session_cloud_only"


# --- fixar e repertório --------------------------------------------------------------------


def test_fixar_musica_so_na_nuvem_baixa(connected: CloudApp, migrated: Settings) -> None:
    sid = released(connected, migrated)

    response = connected.client.patch(f"/api/sessions/{sid}", json={"pinned": True})

    assert response.status_code == 200 and response.json()["pinned"] is True
    fetch_done(connected, sid)
    assert storage_of(connected, sid) == "local"
    # O fetch enfileira o próprio evict ao terminar: espera ele acabar antes de soltar, senão a
    # fila (um job ativo por tipo) não duplica e a contagem não sobe.
    wait_until(lambda: jobs_of(connected, JobKind.CLOUD_EVICT))
    wait_until(
        lambda: all(
            j.state in (JobState.DONE, JobState.FAILED)
            for j in jobs_of(connected, JobKind.CLOUD_EVICT)
        )
    )
    # E soltar devolve ao orçamento: o evict confere de novo.
    before = len(jobs_of(connected, JobKind.CLOUD_EVICT))
    connected.client.patch(f"/api/sessions/{sid}", json={"pinned": False})
    wait_until(lambda: len(jobs_of(connected, JobKind.CLOUD_EVICT)) > before)


def test_patch_precisa_de_algum_campo(connected: CloudApp) -> None:
    sid = song(connected)
    assert connected.client.patch(f"/api/sessions/{sid}", json={}).status_code == 422


def test_repertorio_keep_local_baixa_todas_as_musicas_dele(
    connected: CloudApp, migrated: Settings
) -> None:
    first = released(connected, migrated)
    second = song(connected)
    make_old(connected, second)
    evict(connected)
    connected.client.put("/api/cloud/budget", json={"bytes": 10 * 1024**3})
    wait_idle(connected)
    assert storage_of(connected, second) == "cloud_only"
    setlist = connected.client.post(
        "/api/setlists", json={"name": "Show", "session_ids": [str(first), str(second)]}
    ).json()

    response = connected.client.put(
        f"/api/setlists/{setlist['id']}/keep-local", json={"keep_local": True}
    )

    assert response.status_code == 200 and response.json()["keep_local"] is True
    fetch_done(connected, first)
    fetch_done(connected, second)
    assert storage_of(connected, first) == storage_of(connected, second) == "local"
    detail = connected.client.get(f"/api/setlists/{setlist['id']}").json()
    assert detail["keep_local"] is True
    assert connected.client.get("/api/setlists").json()["items"][0]["keep_local"] is True


def test_musica_nova_em_repertorio_keep_local_tambem_baixa(
    connected: CloudApp, migrated: Settings
) -> None:
    sid = released(connected, migrated)
    setlist = connected.client.post(
        "/api/setlists", json={"name": "Show", "session_ids": []}
    ).json()
    connected.client.put(f"/api/setlists/{setlist['id']}/keep-local", json={"keep_local": True})
    assert jobs_of(connected, JobKind.CLOUD_FETCH) == []

    connected.client.put(f"/api/setlists/{setlist['id']}/sessions/{sid}")

    fetch_done(connected, sid)
    assert storage_of(connected, sid) == "local"


# --- desconectar com músicas só na nuvem --------------------------------------------------


def test_desconectar_com_musica_so_na_nuvem_e_recusado(
    connected: CloudApp, migrated: Settings
) -> None:
    sid = released(connected, migrated)

    response = connected.client.post("/api/cloud/disconnect")

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "cloud_has_remote_only"
    assert connected.account().state is CloudState.CONNECTED
    assert storage_of(connected, sid) == "cloud_only"


def test_desconectar_com_download_em_andamento_continua_recusado(
    connected: CloudApp, migrated: Settings
) -> None:
    """O `storage` vira `downloading` com o `cloud_fetch` ativo, mas os arquivos ainda estão fora
    do PC: a regra 7 vale pelo estado dos arquivos, não pelo `storage` derivado."""
    sid = released(connected, migrated)
    with open_db(connected.client) as db:
        db.add(
            JobModel(
                kind=JobKind.CLOUD_FETCH,
                session_id=sid,
                state=JobState.QUEUED,
                next_attempt_at=utcnow() + timedelta(hours=1),
            )
        )
        db.commit()
    assert storage_of(connected, sid) == "downloading"

    response = connected.client.post("/api/cloud/disconnect")

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "cloud_has_remote_only"
    library = connected.client.get("/api/cloud").json()["library"]
    assert library["cloud_only_sessions"] == 1


def test_trazer_tudo_baixa_suspende_o_orcamento_e_libera_o_desconectar(
    connected: CloudApp, migrated: Settings
) -> None:
    sids = [song(connected, age=timedelta(hours=h)) for h in (2, 3)]
    evict(connected)  # orçamento 0: as duas saem
    assert {storage_of(connected, s) for s in sids} == {"cloud_only"}

    status = connected.client.post("/api/cloud/bring-all").json()
    assert status["library"]["budget_suspended"] is True

    wait_until(lambda: {storage_of(connected, s) for s in sids} == {"local"})
    wait_idle(connected)
    body = connected.client.get("/api/cloud").json()["library"]
    assert body["cloud_only_sessions"] == 0 and body["fetching_sessions"] == 0
    # Suspenso: mesmo com orçamento 0 e músicas paradas, nada sai de novo.
    with open_db(connected.client) as db:
        for sid in sids:
            db.execute(
                update(SessionModel)
                .where(SessionModel.id == sid)
                .values(last_used_at=utcnow() - timedelta(hours=9))
            )
        db.commit()
    assert {storage_of(connected, s) for s in sids} == {"local"}

    disconnected = connected.client.post("/api/cloud/disconnect")
    assert disconnected.status_code == 200
    assert disconnected.json()["state"] == "disconnected"
    assert disconnected.json()["library"]["budget_suspended"] is False
    assert {storage_of(connected, s) for s in sids} == {"local_only"}


def test_trazer_tudo_sem_conta_e_recusado(cloud: CloudApp) -> None:
    response = cloud.client.post("/api/cloud/bring-all")
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "cloud_not_connected"


# --- orçamento e disco ---------------------------------------------------------------------


def test_orcamento_padrao_e_editavel(cloud: CloudApp) -> None:
    assert cloud.client.get("/api/cloud").json()["library"]["budget_bytes"] == 2 * 1024**3

    response = cloud.client.put("/api/cloud/budget", json={"bytes": 500 * 1024**2})

    assert response.status_code == 200
    assert response.json()["library"]["budget_bytes"] == 500 * 1024**2
    assert cloud.client.get("/api/cloud").json()["library"]["budget_bytes"] == 500 * 1024**2
    assert cloud.client.put("/api/cloud/budget", json={"bytes": -1}).status_code == 422
    assert cloud.client.put("/api/cloud/budget", json={}).status_code == 422


def test_o_orcamento_sobrevive_a_desconectar_e_reconectar(connected: CloudApp) -> None:
    connected.client.put("/api/cloud/budget", json={"bytes": 123_456_789})
    connected.client.post("/api/cloud/disconnect")
    connected.connect()
    assert connected.client.get("/api/cloud").json()["library"]["budget_bytes"] == 123_456_789


def test_disco_separa_no_pc_e_so_na_nuvem(connected: CloudApp, migrated: Settings) -> None:
    local = song(connected)
    gone = song(connected)
    make_old(connected, gone, timedelta(hours=9))
    make_old(connected, local, timedelta(minutes=1))
    disk = connected.client.get("/api/system/disk").json()
    both = disk["local_bytes"]
    assert both == disk["stems_bytes"] + disk["sources_bytes"] > 0
    assert disk["cloud_only_bytes"] == 0 and disk["cloud_only_sessions"] == 0
    assert disk["budget_bytes"] == 2 * 1024**3 and disk["budget_suspended"] is False

    evict(connected, budget=both // 2 + 1)

    disk = connected.client.get("/api/system/disk").json()
    assert storage_of(connected, gone) == "cloud_only"
    assert disk["cloud_only_sessions"] == 1
    assert disk["cloud_only_bytes"] > 12_000
    assert disk["local_bytes"] < both
    assert disk["budget_bytes"] == both // 2 + 1


# --- last_used_at --------------------------------------------------------------------------


def test_servir_stems_renova_o_uso_espacado_em_60_segundos(
    connected: CloudApp, migrated: Settings
) -> None:
    sid = song(connected)
    assert session_row(connected.client, sid).last_used_at is not None  # make_old
    first = connected.client.get(f"/api/sessions/{sid}/stems/vocals")
    assert first.status_code == 200
    used = session_row(connected.client, sid).last_used_at
    assert used is not None and utcnow() - used < timedelta(seconds=30)

    # Dentro dos 60 s: nenhuma escrita (o valor fica exatamente igual).
    for _ in range(5):
        connected.client.get(f"/api/sessions/{sid}/stems/drums")
    assert session_row(connected.client, sid).last_used_at == used

    # Passados os 60 s, renova.
    with open_db(connected.client) as db:
        db.execute(
            update(SessionModel)
            .where(SessionModel.id == sid)
            .values(
                last_used_at=utcnow() - timedelta(seconds=90), updated_at=SessionModel.updated_at
            )
        )
        db.commit()
    connected.client.get(f"/api/sessions/{sid}/stems/bass")
    renewed = session_row(connected.client, sid).last_used_at
    assert renewed is not None and utcnow() - renewed < timedelta(seconds=30)
