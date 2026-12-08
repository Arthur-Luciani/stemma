"""`cloud_evict` (ADR 0030, #175): o único job que apaga arquivo local com base na nuvem.

Todo teste de regra parte do **mesmo** caso base, em que a música é liberada de verdade, e muda
uma condição só: assim "nada foi liberado" nunca passa por falta de motivo (orçamento folgado,
música nova demais…)."""

# Os fixtures `writer` e `cloud` vêm de `test_cloud_music`: reimportados, o pytest os enxerga
# e o ruff vê o parâmetro como redefinição.
# ruff: noqa: F811

import hashlib
import threading
import uuid
from collections.abc import Callable, Iterator
from datetime import timedelta
from pathlib import Path

import httpx2
import pytest
from sqlalchemy import delete, select, update

from app.config import Settings
from app.db.models import (
    CloudFileModel,
    JobModel,
    SessionModel,
    SystemUpdateModel,
)
from app.db.types import utcnow
from app.domain.cloud import CloudState, LocalState, RemoteState
from app.domain.enums import (
    JobKind,
    JobState,
    SessionState,
    UpdateComponent,
    UpdateState,
)
from app.services.cloud import library_fingerprint
from app.services.local_usage import local_usage
from app.storage import Storage
from tests.cloud_fixtures import CloudApp, cloud_settings, make_cloud_app
from tests.conftest import open_db
from tests.fakes import wait_until
from tests.google_fake import FakeGoogle
from tests.test_cloud_music import (
    WritingProcess,
    files_of,
    jobs_of,
    process,
    storage_of,
    wait_idle,
    writer,  # noqa: F401  (fixture)
)

OLD = timedelta(hours=2)


class HookedGoogle(FakeGoogle):
    """Google falso que avisa o teste a cada `files.get` (para mexer no banco entre a conferência
    do Drive e o commit da liberação)."""

    def __init__(self) -> None:
        super().__init__()
        self.on_get: Callable[[], None] | None = None

    def handle(self, request: httpx2.Request) -> httpx2.Response:
        hook = self.on_get
        if (
            hook is not None
            and request.method == "GET"
            and request.url.path.startswith("/drive/v3/files/")
            and request.url.params.get("alt") != "media"
        ):
            self.on_get = None
            hook()
        return super().handle(request)


@pytest.fixture
def hooked(migrated: Settings, writer: WritingProcess) -> Iterator[CloudApp]:
    from app.domain.enums import JobKind as Kind

    yield from make_cloud_app(
        cloud_settings(migrated), HookedGoogle(), job_handlers={Kind.PROCESS: writer}
    )


@pytest.fixture
def cloud(migrated: Settings, writer: WritingProcess) -> Iterator[CloudApp]:
    yield from make_cloud_app(cloud_settings(migrated), job_handlers={JobKind.PROCESS: writer})


# --- utilidades ----------------------------------------------------------------------------


def make_old(app: CloudApp, session_id: uuid.UUID, age: timedelta = OLD) -> None:
    with open_db(app.client) as db:
        db.execute(
            update(SessionModel)
            .where(SessionModel.id == session_id)
            .values(last_used_at=utcnow() - age, updated_at=SessionModel.updated_at)
        )
        db.commit()


def put_budget(app: CloudApp, value: int) -> None:
    response = app.client.put("/api/cloud/budget", json={"bytes": value})
    assert response.status_code == 200, response.text


def evict(app: CloudApp, budget: int = 0) -> None:
    """Muda o orçamento (que põe o `cloud_evict` na fila) e espera a rodada terminar."""
    before = len(jobs_of(app, JobKind.CLOUD_EVICT))
    put_budget(app, budget)
    wait_until(lambda: len(jobs_of(app, JobKind.CLOUD_EVICT)) > before)
    wait_until(lambda: all(j.state is JobState.DONE for j in jobs_of(app, JobKind.CLOUD_EVICT)))
    wait_idle(app)


def song(app: CloudApp, *, age: timedelta | None = OLD) -> uuid.UUID:
    """Uma música pronta, enviada e conferida no Drive, sem uso há `age`."""
    rounds = len(jobs_of(app, JobKind.CLOUD_EVICT))
    sid = process(app)
    # O fim do envio põe um `cloud_evict` na fila: espera ele passar, para o teste não disputar
    # com ele o mesmo job (um só ativo por vez).
    wait_until(lambda: len(jobs_of(app, JobKind.CLOUD_EVICT)) > rounds)
    wait_until(lambda: all(j.state is JobState.DONE for j in jobs_of(app, JobKind.CLOUD_EVICT)))
    wait_idle(app)
    if age is not None:
        make_old(app, sid, age)
    return sid


@pytest.fixture
def connected(cloud: CloudApp) -> CloudApp:
    cloud.connect()
    wait_idle(cloud)
    return cloud


def audio_present(app: CloudApp, settings: Settings, session_id: uuid.UUID) -> bool:
    return all(
        (settings.storage_root / row.rel_path).is_file()
        for row in files_of(app, session_id)
        if row.kind.value in ("source", "stem")
    )


def stays_local(app: CloudApp, settings: Settings, session_id: uuid.UUID) -> None:
    assert storage_of(app, session_id) != "cloud_only"
    assert audio_present(app, settings, session_id)
    assert all(
        row.local_state is LocalState.PRESENT
        for row in files_of(app, session_id)
        if row.kind.value in ("source", "stem")
    )


def evicted_ok(app: CloudApp, settings: Settings, session_id: uuid.UUID) -> None:
    assert storage_of(app, session_id) == "cloud_only"
    root = settings.storage_root
    for row in files_of(app, session_id):
        if row.kind.value in ("source", "stem"):
            assert row.local_state is LocalState.ABSENT
            assert not (root / row.rel_path).exists()
        else:  # peaks e capas nunca saem
            assert row.local_state is LocalState.PRESENT
            assert (root / row.rel_path).is_file()
        assert row.remote_state is RemoteState.VERIFIED
    # Nada sobrou na lixeira da liberação.
    trash = root / ".trash" / "evict"
    assert not trash.exists() or not any(trash.rglob("*"))


# --- o caso base ---------------------------------------------------------------------------


def test_base_libera_stems_e_original_e_mantem_peaks_e_capa(
    connected: CloudApp, migrated: Settings
) -> None:
    sid = song(connected)
    used = local_usage(Storage(migrated.storage_root)).total
    assert used > 12_000

    evict(connected)

    evicted_ok(connected, migrated, sid)
    # Sobram só os peaks (JSON pequeno) na pasta dos stems.
    assert local_usage(Storage(migrated.storage_root)).total < 100
    # O Drive continua com tudo.
    assert {f.props.get("kind") for f in connected.google.live(session_id=str(sid))} >= {
        "source",
        "stem",
        "peaks",
        "cover",
    }
    # A Biblioteca e a onda continuam aparecendo (peaks e capa), e o resto mudou só no storage.
    assert connected.client.get(f"/api/sessions/{sid}/peaks/vocals.json").status_code == 200
    assert connected.client.get(f"/api/sessions/{sid}/cover.json").status_code == 200
    assert connected.client.get(f"/api/sessions/{sid}/stems/vocals").status_code == 404
    assert all(j.dismissed_at is not None for j in jobs_of(connected, JobKind.CLOUD_EVICT))


def test_libera_as_menos_usadas_ate_caber_no_orcamento(
    connected: CloudApp, migrated: Settings
) -> None:
    sids = [song(connected, age=timedelta(hours=h)) for h in (3, 2, 5)]
    # Mais antiga primeiro: sids[2] (5 h), depois sids[0] (3 h), depois sids[1] (2 h).
    usage = local_usage(Storage(migrated.storage_root)).total
    each = usage // 3

    evict(connected, budget=usage - each // 2)  # basta liberar uma
    assert storage_of(connected, sids[2]) == "cloud_only"
    assert storage_of(connected, sids[0]) == "local"
    assert storage_of(connected, sids[1]) == "local"

    evict(connected, budget=each + each // 2)  # sobra uma e meia: libera mais uma
    assert storage_of(connected, sids[0]) == "cloud_only"
    assert storage_of(connected, sids[1]) == "local"
    assert local_usage(Storage(migrated.storage_root)).total <= each + each // 2


def test_dentro_do_orcamento_nem_consulta_o_drive(connected: CloudApp, migrated: Settings) -> None:
    sid = song(connected)
    requests = len(connected.google.requests)

    evict(connected, budget=10 * 1024**3)

    assert len(connected.google.requests) == requests
    stays_local(connected, migrated, sid)


# --- uma regra por teste -------------------------------------------------------------------


def test_regra1_copia_nao_conferida_nao_e_liberada(connected: CloudApp, migrated: Settings) -> None:
    sid = song(connected)
    with open_db(connected.client) as db:
        # Sem reenvio possível (Drive cheio), o estado fica como está.
        db.execute(
            update(CloudFileModel)
            .where(CloudFileModel.session_id == sid, CloudFileModel.name == "vocals")
            .values(remote_state=RemoteState.STALE)
        )
        block_reuploads(db)
        db.commit()

    evict(connected)

    stays_local(connected, migrated, sid)


def block_reuploads(db: object) -> None:
    from app.db.models import CloudAccountModel

    db.execute(  # type: ignore[attr-defined]
        update(CloudAccountModel).values(uploads_paused_at=utcnow())
    )


def test_regra1_md5_remoto_divergente_no_momento_da_liberacao(
    connected: CloudApp, migrated: Settings
) -> None:
    """O banco diz `verified`, mas o Drive mudou depois: a conferência é feita agora."""
    sid = song(connected)
    with open_db(connected.client) as db:
        block_reuploads(db)
        db.commit()
    stem = next(r for r in files_of(connected, sid) if r.name == "drums" and r.kind.value == "stem")
    remote = connected.google.files[stem.remote_id or ""]
    remote.content = b"x" * len(remote.content)  # mesmo tamanho, outro MD5

    evict(connected)

    stays_local(connected, migrated, sid)
    row = next(r for r in files_of(connected, sid) if r.id == stem.id)
    assert row.remote_state is RemoteState.STALE
    assert row.remote_md5 == hashlib.md5(remote.content).hexdigest() != row.md5


def test_regra1_tamanho_remoto_diferente_nao_e_liberada(
    connected: CloudApp, migrated: Settings
) -> None:
    sid = song(connected)
    with open_db(connected.client) as db:
        block_reuploads(db)
        db.commit()
    stem = next(r for r in files_of(connected, sid) if r.name == "bass" and r.kind.value == "stem")
    connected.google.files[stem.remote_id or ""].content = b"curto"

    evict(connected)

    stays_local(connected, migrated, sid)


def test_regra1_copia_remota_na_lixeira_nao_vale(connected: CloudApp, migrated: Settings) -> None:
    """Um arquivo na lixeira ainda responde com o MD5 certo, mas não é uma cópia."""
    sid = song(connected)
    with open_db(connected.client) as db:
        block_reuploads(db)
        db.commit()
    source = next(r for r in files_of(connected, sid) if r.kind.value == "source")
    connected.google.files[source.remote_id or ""].trashed = True

    evict(connected)

    stays_local(connected, migrated, sid)
    row = next(r for r in files_of(connected, sid) if r.id == source.id)
    assert row.remote_state is RemoteState.NONE and row.remote_id is None


def test_regra1_copia_remota_apagada_nao_e_liberada(
    connected: CloudApp, migrated: Settings
) -> None:
    sid = song(connected)
    with open_db(connected.client) as db:
        block_reuploads(db)
        db.commit()
    stem = next(
        r for r in files_of(connected, sid) if r.name == "vocals" and r.kind.value == "stem"
    )
    del connected.google.files[stem.remote_id or ""]

    evict(connected)

    stays_local(connected, migrated, sid)


def test_regra1_arquivo_do_pc_alterado_nao_e_liberado(
    connected: CloudApp, migrated: Settings
) -> None:
    """O arquivo do PC já não é o que foi conferido: vira `stale` e reenvia, sem liberar."""
    sid = song(connected)
    with open_db(connected.client) as db:
        block_reuploads(db)
        db.commit()
    stem = next(r for r in files_of(connected, sid) if r.name == "other" and r.kind.value == "stem")
    (migrated.storage_root / stem.rel_path).write_bytes(b"mudou no disco")

    evict(connected)

    stays_local(connected, migrated, sid)
    row = next(r for r in files_of(connected, sid) if r.id == stem.id)
    assert row.remote_state is RemoteState.STALE


def test_regra1_audio_sem_linha_na_nuvem_nao_e_liberado(
    connected: CloudApp, migrated: Settings
) -> None:
    sid = song(connected)
    with open_db(connected.client) as db:
        db.execute(
            delete(CloudFileModel).where(
                CloudFileModel.session_id == sid, CloudFileModel.name == "vocals"
            )
        )
        block_reuploads(db)
        db.commit()

    evict(connected)

    assert audio_present(connected, migrated, sid)
    assert (migrated.storage_root / Storage.stem_audio(sid, "vocals", "webm")).is_file()


def test_regra2_so_stems_e_original_saem(connected: CloudApp, migrated: Settings) -> None:
    sid = song(connected)
    evict(connected)
    kept = {
        row.kind.value
        for row in files_of(connected, sid)
        if (migrated.storage_root / row.rel_path).is_file()
    }
    assert kept == {"peaks", "cover"}


def test_regra3_fixada_nao_e_liberada(connected: CloudApp, migrated: Settings) -> None:
    sid = song(connected)
    response = connected.client.patch(f"/api/sessions/{sid}", json={"pinned": True})
    assert response.status_code == 200 and response.json()["pinned"] is True

    evict(connected)

    stays_local(connected, migrated, sid)


def test_regra3_repertorio_keep_local_nao_e_liberado(
    connected: CloudApp, migrated: Settings
) -> None:
    sid = song(connected)
    setlist = connected.client.post(
        "/api/setlists", json={"name": "Show", "session_ids": [str(sid)]}
    ).json()
    response = connected.client.put(
        f"/api/setlists/{setlist['id']}/keep-local", json={"keep_local": True}
    )
    assert response.status_code == 200 and response.json()["keep_local"] is True

    evict(connected)

    stays_local(connected, migrated, sid)


def test_regra3_sem_keep_local_o_repertorio_nao_protege(
    connected: CloudApp, migrated: Settings
) -> None:
    sid = song(connected)
    connected.client.post("/api/setlists", json={"name": "Show", "session_ids": [str(sid)]})

    evict(connected)

    evicted_ok(connected, migrated, sid)


@pytest.mark.parametrize("kind", [JobKind.PROCESS, JobKind.EXPORT, JobKind.CLOUD_UPLOAD])
def test_regra3_com_job_ativo_nao_e_liberada(
    connected: CloudApp, migrated: Settings, kind: JobKind
) -> None:
    sid = song(connected)
    with open_db(connected.client) as db:
        # Um job ativo que ninguém executa (espera muito para ser pego): a música fica
        # "ocupada" durante o teste.
        db.add(
            JobModel(
                kind=kind,
                session_id=sid,
                state=JobState.QUEUED,
                next_attempt_at=utcnow() + timedelta(hours=1),
            )
        )
        db.commit()

    evict(connected)

    stays_local(connected, migrated, sid)


def test_regra3_usada_nos_ultimos_30_minutos_nao_e_liberada(
    connected: CloudApp, migrated: Settings
) -> None:
    sid = song(connected, age=timedelta(minutes=5))

    evict(connected)

    stays_local(connected, migrated, sid)


def test_regra3_recem_processada_e_nunca_aberta_nao_e_a_primeira_a_sair(
    connected: CloudApp, migrated: Settings
) -> None:
    sid = song(connected, age=None)  # last_used_at nulo: vale o `processed_at`
    assert connected.client.get(f"/api/sessions/{sid}").json()["last_used_at"] is None

    evict(connected)

    stays_local(connected, migrated, sid)


def test_regra3_musica_nao_pronta_nao_e_liberada(connected: CloudApp, migrated: Settings) -> None:
    sid = song(connected)
    with open_db(connected.client) as db:
        db.execute(
            update(SessionModel).where(SessionModel.id == sid).values(state=SessionState.FAILED)
        )
        db.commit()

    evict(connected)

    assert audio_present(connected, migrated, sid)


def test_sem_conta_conectada_nada_e_liberado(connected: CloudApp, migrated: Settings) -> None:
    sid = song(connected)
    with open_db(connected.client) as db:
        from app.db.models import CloudAccountModel

        db.execute(update(CloudAccountModel).values(state=CloudState.NEEDS_REAUTH))
        db.add(JobModel(kind=JobKind.CLOUD_EVICT, state=JobState.QUEUED))
        db.commit()
    connected.client.app.state.job_runner.wake()  # type: ignore[attr-defined]
    wait_idle(connected)

    assert audio_present(connected, migrated, sid)
    assert storage_of(connected, sid) != "cloud_only"


def test_regra8_com_atualizacao_do_app_rodando_nada_e_liberado(
    connected: CloudApp, migrated: Settings
) -> None:
    sid = song(connected)
    with open_db(connected.client) as db:
        db.add(
            SystemUpdateModel(
                component=UpdateComponent.APP,
                from_version="1.0.0",
                target_version="1.1.0",
                state=UpdateState.RUNNING,
            )
        )
        db.commit()

    evict(connected)

    stays_local(connected, migrated, sid)


def test_orcamento_suspenso_por_trazer_tudo_nao_libera(
    connected: CloudApp, migrated: Settings
) -> None:
    sid = song(connected)
    assert connected.client.post("/api/cloud/bring-all").json()["library"]["budget_suspended"]

    before = len(jobs_of(connected, JobKind.CLOUD_EVICT))
    with open_db(connected.client) as db:
        from app.db.models import AppSettingModel

        db.merge(AppSettingModel(key="local_budget_bytes", value=0))
        db.add(JobModel(kind=JobKind.CLOUD_EVICT, state=JobState.QUEUED))
        db.commit()
    connected.client.app.state.job_runner.wake()  # type: ignore[attr-defined]
    wait_until(lambda: len(jobs_of(connected, JobKind.CLOUD_EVICT)) > before)
    wait_idle(connected)

    stays_local(connected, migrated, sid)


# --- a conferência e a liberação são uma coisa só (corridas e falhas) -----------------------


def test_fixar_entre_a_conferencia_do_drive_e_o_commit_impede_a_liberacao(
    hooked: CloudApp, migrated: Settings
) -> None:
    hooked.connect()
    wait_idle(hooked)
    sid = song(hooked)
    google = hooked.google
    assert isinstance(google, HookedGoogle)

    def pin_now() -> None:
        with open_db(hooked.client) as db:
            db.execute(update(SessionModel).where(SessionModel.id == sid).values(pinned=True))
            db.commit()

    google.on_get = pin_now
    evict(hooked)

    assert google.on_get is None  # o gancho rodou, no meio da conferência
    stays_local(hooked, migrated, sid)


def test_musica_aberta_entre_a_conferencia_do_drive_e_o_commit_nao_e_liberada(
    hooked: CloudApp, migrated: Settings
) -> None:
    hooked.connect()
    wait_idle(hooked)
    sid = song(hooked)
    google = hooked.google
    assert isinstance(google, HookedGoogle)

    def open_now() -> None:
        with open_db(hooked.client) as db:
            db.execute(
                update(SessionModel).where(SessionModel.id == sid).values(last_used_at=utcnow())
            )
            db.commit()

    google.on_get = open_now
    evict(hooked)

    stays_local(hooked, migrated, sid)


def test_falha_ao_mover_devolve_tudo_ao_lugar(
    connected: CloudApp, migrated: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    """No Windows, mover um arquivo que o player está lendo falha: nada pode ficar pela metade."""
    sid = song(connected)
    before = {
        row.rel_path: (migrated.storage_root / row.rel_path).read_bytes()
        for row in files_of(connected, sid)
        if row.kind.value in ("source", "stem")
    }
    real_replace = Path.replace
    moves = 0
    lock = threading.Lock()

    def flaky(self: Path, target: Path) -> Path:
        nonlocal moves
        if ".trash" in str(target) and "evict" in str(target):
            with lock:
                moves += 1
                if moves == 3:
                    raise PermissionError("arquivo em uso")
        return real_replace(self, target)

    monkeypatch.setattr(Path, "replace", flaky)

    evict(connected)

    monkeypatch.undo()
    assert moves >= 3
    stays_local(connected, migrated, sid)
    for rel, content in before.items():
        assert (migrated.storage_root / rel).read_bytes() == content
    trash = migrated.storage_root / ".trash" / "evict"
    assert not trash.exists() or not any(trash.rglob("*"))


def test_liberar_nao_agenda_backup_do_banco(connected: CloudApp, migrated: Settings) -> None:
    """Nem liberar nem tocar mudam a biblioteca (`library_fingerprint`): só mexem no uso."""
    sid = song(connected)
    with open_db(connected.client) as db:
        before = library_fingerprint(db)

    assert connected.client.get(f"/api/sessions/{sid}/stems/vocals").status_code == 200
    assert connected.client.post(f"/api/sessions/{sid}/open").status_code == 200
    make_old(connected, sid)
    evict(connected)

    with open_db(connected.client) as db:
        assert library_fingerprint(db) == before
        assert (
            db.scalar(select(SessionModel.last_used_at).where(SessionModel.id == sid)) is not None
        )
