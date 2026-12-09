"""Restaurar a biblioteca do Google Drive num PC novo (ADR 0030, seção 8; #176): a oferta com o
banco vazio, o job que baixa o backup, a troca do banco no startup (com `pending.json` válido,
MD5 errado, revisão mais nova e backup de revisão anterior), a conexão preservada, o `install_id`
novo, o manifesto reescrito (o PC antigo pausa), capas e ondas de volta e a recusa com músicas."""

import json
import uuid
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

import pytest
from alembic import command
from fastapi.testclient import TestClient
from sqlalchemy import select, text, update

from app.config import Settings
from app.db.engine import make_engine
from app.db.models import (
    AppSettingModel,
    CloudAccountModel,
    CloudFileModel,
    JobModel,
    SessionModel,
)
from app.domain.cloud import (
    RESTORE_DB_NAME,
    RESTORE_DIR,
    RESTORE_EXIT_CODE,
    RESTORE_PENDING_NAME,
    SETTING_RESTORE_CLAIM,
    SETTING_RESTORE_ERROR,
    SETTING_RESTORE_OFFER,
    CloudFileKind,
    CloudState,
    LocalState,
    RemoteState,
)
from app.domain.enums import JobKind, JobState, SessionState
from app.main import create_app
from app.pipeline.cloud.drive import file_md5
from app.pipeline.cloud.vault import MemoryVault
from app.services.backup import backup_database
from app.services.restore_swap import (
    PendingBackup,
    PendingRestore,
    apply_pending_restore,
    known_revisions,
    write_pending,
)
from app.storage import Storage
from tests.cloud_fixtures import CloudApp, cloud_settings, make_cloud_app
from tests.conftest import alembic_config, create_session, open_db
from tests.fakes import wait_until
from tests.google_fake import FakeGoogle
from tests.test_cloud_music import WritingProcess, files_of, jobs_of, process, wait_idle

# Pouca espera entre o fim do job e a saída do processo (em produção, 1,5 s).
FAST_EXIT = 0.05


@pytest.fixture(autouse=True)
def _fast_exit(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("app.main.RESTORE_EXIT_DELAY_S", FAST_EXIT)


def settings_in(tmp_path: Path, name: str) -> Settings:
    base = Settings(_env_file=None, storage_root=tmp_path / name, database_url="")
    command.upgrade(alembic_config(base.database_url), "head")
    return base


def restore_state(app: CloudApp) -> dict[str, object]:
    response = app.client.get("/api/cloud/restore")
    assert response.status_code == 200, response.text
    body: dict[str, object] = response.json()
    return body


@dataclass
class Pcs:
    """O PC antigo (com uma música e o backup no Drive) e o PC novo (biblioteca vazia)."""

    google: FakeGoogle
    old: CloudApp
    old_sid: uuid.UUID
    new_settings: Settings
    vault: MemoryVault
    exits: list[int]
    new: CloudApp
    new_gen: Iterator[CloudApp]


def start_new(
    settings: Settings, google: FakeGoogle, vault: MemoryVault, exits: list[int]
) -> tuple[Iterator[CloudApp], CloudApp]:
    gen = make_cloud_app(cloud_settings(settings), google, vault=vault, exit_fn=exits.append)
    return gen, next(gen)


@pytest.fixture
def pcs(tmp_path: Path) -> Iterator[Pcs]:
    google = FakeGoogle()
    old_settings = settings_in(tmp_path, "pc-antigo")
    writer = WritingProcess(old_settings.storage_root)
    old_gen = make_cloud_app(
        cloud_settings(old_settings), google, job_handlers={JobKind.PROCESS: writer}
    )
    old = next(old_gen)
    old.connect()
    wait_idle(old)
    old_sid = process(old)
    assert old.client.post("/api/cloud/backup").status_code == 200
    wait_idle(old)
    assert len(google.live(kind="db_backup")) >= 1

    new_settings = settings_in(tmp_path, "pc-novo")
    vault = MemoryVault()
    exits: list[int] = []
    new_gen, new = start_new(new_settings, google, vault, exits)
    new.connect()
    wait_idle(new)
    try:
        yield Pcs(google, old, old_sid, new_settings, vault, exits, new, new_gen)
    finally:
        for gen in (new_gen, old_gen):
            next(gen, None)


def restart(pcs: Pcs, tmp: Iterator[CloudApp] | None = None) -> tuple[Iterator[CloudApp], CloudApp]:
    """O mesmo PC novo de volta, com o mesmo cofre (o token fica fora do banco)."""
    del tmp
    return start_new(pcs.new_settings, pcs.google, pcs.vault, pcs.exits)


# --- a oferta ------------------------------------------------------------------------------


def test_pc_novo_com_biblioteca_vazia_recebe_a_oferta_sem_pausar(pcs: Pcs) -> None:
    # O Drive é de outro PC, mas aqui não há música: não é motivo para pausar, é uma oferta.
    assert pcs.new.account().state is CloudState.CONNECTED
    body = restore_state(pcs.new)
    assert body["state"] == "offer"
    assert body["sessions"] == 1
    assert body["backup_at"] is not None
    assert body["error_message"] is None
    # Nada de backup por cima do manifesto do PC antigo.
    manifest = json.loads(pcs.google.live(kind="manifest")[0].content)
    assert manifest["install_id"] == str(pcs.old.account().install_id)
    assert jobs_of(pcs.new, JobKind.CLOUD_BACKUP) == []


def test_com_oferta_pendente_a_conferencia_conta_e_nao_se_repete(pcs: Pcs) -> None:
    scheduler = pcs.new.client.app.state.cloud_scheduler  # type: ignore[attr-defined]
    # A primeira conferência depois de subir é do startup; a seguinte não pode repetir (antes,
    # o caminho da oferta saía sem gravar `last_reconcile_at` e o agendador a punha a cada minuto).
    scheduler.tick()
    wait_idle(pcs.new)
    assert pcs.new.account().last_reconcile_at is not None
    assert scheduler.tick() == []


def test_sem_backup_no_drive_nao_ha_oferta(tmp_path: Path) -> None:
    settings = settings_in(tmp_path, "sozinho")
    gen = make_cloud_app(cloud_settings(settings))
    app = next(gen)
    try:
        app.connect()
        wait_idle(app)
        assert restore_state(app)["state"] == "none"
        response = app.client.post("/api/cloud/restore")
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "restore_no_backup"
    finally:
        next(gen, None)


def test_a_oferta_some_quando_a_biblioteca_deixa_de_estar_vazia(pcs: Pcs) -> None:
    assert restore_state(pcs.new)["state"] == "offer"
    create_session(pcs.new.client)
    assert restore_state(pcs.new)["state"] == "none"
    response = pcs.new.client.post("/api/cloud/restore")
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "restore_library_not_empty"


def test_backup_de_versao_mais_nova_pede_para_atualizar(pcs: Pcs) -> None:
    [manifest] = pcs.google.live(kind="manifest")
    data = json.loads(manifest.content)
    data["alembic_revision"] = "9999_do_futuro"
    manifest.content = json.dumps(data).encode()
    with open_db(pcs.new.client) as db:
        from app.services.cloud import enqueue_cloud_job

        enqueue_cloud_job(db, JobKind.CLOUD_RECONCILE)
        db.commit()
    pcs.new.client.app.state.job_runner.wake()  # type: ignore[attr-defined]
    wait_until(lambda: restore_state(pcs.new)["state"] == "needs_update")

    response = pcs.new.client.post("/api/cloud/restore")

    assert response.status_code == 409
    body = response.json()["error"]
    assert body["code"] == "restore_needs_update"
    assert body["message"] == (
        "Este backup é de uma versão mais nova do Stemma. Atualize o Stemma antes de restaurar."
    )
    assert not (pcs.new_settings.storage_root / RESTORE_DIR / RESTORE_PENDING_NAME).exists()


# --- de ponta a ponta ----------------------------------------------------------------------


def test_restaurar_ponta_a_ponta(pcs: Pcs) -> None:
    root = pcs.new_settings.storage_root
    old_account = pcs.old.account()
    new_account = pcs.new.account()

    response = pcs.new.client.post("/api/cloud/restore")
    assert response.status_code == 200, response.text
    assert response.json()["state"] in ("downloading", "offer")

    # O job baixa o backup, grava o pedido e o processo sai com código ≠ 0.
    wait_until(lambda: pcs.exits == [RESTORE_EXIT_CODE])
    pending = root / RESTORE_DIR / RESTORE_PENDING_NAME
    assert pending.is_file()
    staged = root / RESTORE_DIR / RESTORE_DB_NAME
    data = json.loads(pending.read_text(encoding="utf-8"))
    assert file_md5(staged) == data["backup"]["md5"]
    # O job já estava gravado como feito quando o processo saiu (senão voltaria à fila).
    [job] = jobs_of(pcs.new, JobKind.CLOUD_RESTORE)
    assert job.state is JobState.DONE and job.dismissed_at is not None
    assert len(pcs.exits) == 1
    # Entre o fim do download e a saída a tela continua em "restaurando", nunca de volta à oferta;
    # e pedir de novo não apaga o pedido de troca.
    assert restore_state(pcs.new)["state"] == "downloading"
    assert pcs.new.client.post("/api/cloud/restore").status_code == 200
    assert pending.is_file() and staged.is_file()

    # --- reinício: o app de antes é fechado (runner, conexões) e o `lifespan` do novo troca o
    # banco antes do engine ---
    next(pcs.new_gen, None)
    gen, again = restart(pcs)
    try:
        wait_until(lambda: restore_state(again)["state"] == "none", timeout=15)
        wait_idle(again)

        with open_db(again.client) as db:
            sessions = list(db.scalars(select(SessionModel)))
            assert [s.id for s in sessions] == [pcs.old_sid]
            account = db.get(CloudAccountModel, 1)
            assert account is not None
            # A conexão é a deste PC (a conta e o cofre), o `install_id` é novo.
            assert account.state is CloudState.CONNECTED
            assert account.account_email == new_account.account_email
            assert account.connected_at == new_account.connected_at
            assert account.install_id not in (old_account.install_id, new_account.install_id)
            assert account.last_error_code is None
            assert db.get(AppSettingModel, SETTING_RESTORE_CLAIM) is None
            assert db.get(AppSettingModel, SETTING_RESTORE_OFFER) is None
        # O que sobrou do pedido foi limpo e o banco antigo está guardado.
        assert not (root / RESTORE_DIR / RESTORE_PENDING_NAME).exists()
        assert not (root / RESTORE_DIR / RESTORE_DB_NAME).exists()
        assert list((root / "backups").glob("pre-restauro-*.db"))

        # Capas e ondas voltaram; original e stems ficam na nuvem.
        rows = files_of(again, pcs.old_sid)
        for row in rows:
            path = root / row.rel_path
            if row.kind in (CloudFileKind.SOURCE, CloudFileKind.STEM):
                assert row.local_state is LocalState.ABSENT and not path.exists()
            else:
                assert row.local_state is LocalState.PRESENT and path.is_file(), row.rel_path
            assert row.remote_state is RemoteState.VERIFIED
        listed = again.client.get("/api/sessions").json()["items"]
        assert [item["storage"] for item in listed] == ["cloud_only"]
        assert again.client.get(f"/api/sessions/{pcs.old_sid}").json()["storage"] == "cloud_only"

        # O manifesto agora é deste PC: o PC antigo, ao conferir, pausa.
        [manifest] = pcs.google.live(kind="manifest")
        manifest_data = json.loads(manifest.content)
        with open_db(again.client) as db:
            account = db.get(CloudAccountModel, 1)
            assert account is not None
            assert manifest_data["install_id"] == str(account.install_id)
        assert pcs.old.client.post("/api/cloud/sync").status_code == 200
        pcs.old.wait_state(CloudState.PAUSED)
        assert pcs.old.account().last_error_message is not None
        assert "outro PC" in (pcs.old.account().last_error_message or "")

        # Abrir a música baixa o original e os stems e ela toca.
        assert again.client.post(f"/api/sessions/{pcs.old_sid}/open").status_code == 200
        wait_until(
            lambda: again.client.get(f"/api/sessions/{pcs.old_sid}").json()["storage"] == "local"
        )
        assert again.client.get(f"/api/sessions/{pcs.old_sid}/stems/vocals").status_code == 200
    finally:
        next(gen, None)


def test_depois_de_restaurar_o_pc_novo_volta_a_fazer_backup(pcs: Pcs) -> None:
    pcs.new.client.post("/api/cloud/restore")
    wait_until(lambda: pcs.exits == [RESTORE_EXIT_CODE])
    next(pcs.new_gen, None)
    gen, again = restart(pcs)
    try:
        wait_until(lambda: restore_state(again)["state"] == "none", timeout=15)
        wait_idle(again)
        assert again.client.post("/api/cloud/backup").status_code == 200
        wait_idle(again)
        with open_db(again.client) as db:
            account = db.get(CloudAccountModel, 1)
            assert account is not None and account.state is CloudState.CONNECTED
            assert account.last_backup_at is not None
    finally:
        next(gen, None)


# --- a troca do banco no startup (direto, sem a rede) --------------------------------------


@dataclass
class Staged:
    settings: Settings
    sid: uuid.UUID
    backup: Path


def make_backup(
    tmp_path: Path, *, downgrade_to: str | None = None, install_id: uuid.UUID | None = None
) -> tuple[Path, uuid.UUID]:
    """O banco do "PC antigo": uma música pronta com arquivos na nuvem, um job na fila e a
    conta conectada de lá. `downgrade_to` o deixa numa revisão anterior (backup velho)."""
    settings = settings_in(tmp_path, "origem")
    with TestClient(create_app(settings, job_handlers={})) as client:
        sid = uuid.UUID(str(create_session(client)["id"]))
        with open_db(client) as db:
            db.execute(
                update(SessionModel)
                .where(SessionModel.id == sid)
                .values(state=SessionState.READY, stems={"vocals": "x"})
            )
            for kind, name, rel in (
                (CloudFileKind.SOURCE, "", Storage.source_audio(sid, "webm")),
                (CloudFileKind.STEM, "vocals", Storage.stem_audio(sid, "vocals", "webm")),
                (CloudFileKind.PEAKS, "vocals", Storage.stem_peaks(sid, "vocals")),
                (CloudFileKind.COVER, "cover", Storage.cover_panel(sid)),
            ):
                db.add(
                    CloudFileModel(
                        session_id=sid,
                        kind=kind,
                        name=name,
                        rel_path=rel,
                        size_bytes=10,
                        md5="a" * 32,
                        local_state=LocalState.PRESENT,
                        remote_state=RemoteState.VERIFIED,
                        remote_id=f"remote-{kind.value}-{name}",
                        remote_md5="a" * 32,
                        upload_uri="https://x/y",
                        upload_offset=5,
                    )
                )
            # Sem cópia no Drive: não tem de onde voltar.
            db.add(
                CloudFileModel(
                    session_id=sid,
                    kind=CloudFileKind.COVER,
                    name="cover.auto",
                    rel_path=Storage.cover_auto(sid),
                    local_state=LocalState.PRESENT,
                    remote_state=RemoteState.NONE,
                )
            )
            db.add(JobModel(kind=JobKind.CLOUD_UPLOAD, session_id=sid, priority=30))
            account = db.get(CloudAccountModel, 1)
            assert account is not None
            account.state = CloudState.CONNECTED
            account.account_email = "antigo@example.com"
            account.install_id = install_id or uuid.uuid4()
            account.last_backup_name = "stemma-antigo.db"
            db.commit()
    if downgrade_to is not None:
        command.downgrade(alembic_config(settings.database_url), downgrade_to)
    dest = tmp_path / "backup-do-drive.db"
    backup_database(settings.database_url, dest)
    return dest, sid


def new_pc(tmp_path: Path, *, connected: bool = True) -> Settings:
    settings = settings_in(tmp_path, "destino")
    engine = make_engine(settings.database_url)
    with engine.begin() as conn:
        conn.execute(
            text(
                "UPDATE cloud_accounts SET state = :state, account_email = 'novo@example.com', "
                "root_folder_id = 'root-daqui', last_backup_name = 'stemma-daqui.db'"
            ),
            {"state": "connected" if connected else "disconnected"},
        )
    engine.dispose()
    return settings


def stage(settings: Settings, backup: Path, **overrides: object) -> Path:
    folder = settings.storage_root / RESTORE_DIR
    folder.mkdir(parents=True, exist_ok=True)
    staged = folder / RESTORE_DB_NAME
    staged.write_bytes(backup.read_bytes())
    values: dict[str, object] = {
        "backup": PendingBackup(
            file_id="drive-file",
            name="stemma-antigo.db",
            md5=file_md5(staged),
            size=staged.stat().st_size,
        ),
        "alembic_revision": None,
        "backup_at": "2026-12-07T15:30:00Z",
        "sessions": 1,
        "created_at": "2026-12-08T10:00:00+00:00",
    }
    values.update(overrides)
    return write_pending(settings.storage_root, PendingRestore.model_validate(values))


def swap(settings: Settings) -> object:
    engine = make_engine(settings.database_url)
    try:
        return apply_pending_restore(settings, engine)
    finally:
        engine.dispose()


def live_value(settings: Settings, sql: str) -> object:
    engine = make_engine(settings.database_url)
    try:
        with engine.connect() as conn:
            return conn.execute(text(sql)).scalar()
    finally:
        engine.dispose()


def stored_error(settings: Settings) -> dict[str, str] | None:
    engine = make_engine(settings.database_url)
    try:
        with engine.connect() as conn:
            raw = conn.execute(
                text("SELECT value FROM app_settings WHERE key = :k"), {"k": SETTING_RESTORE_ERROR}
            ).scalar()
    finally:
        engine.dispose()
    return json.loads(raw) if raw else None


def test_sem_pedido_nao_faz_nada(tmp_path: Path) -> None:
    settings = new_pc(tmp_path)
    assert swap(settings) is None


def test_pending_valido_troca_o_banco_e_arruma_o_estado(tmp_path: Path) -> None:
    backup, sid = make_backup(tmp_path)
    settings = new_pc(tmp_path)
    stage(settings, backup)

    result = swap(settings)

    assert result is not None and result.applied  # type: ignore[attr-defined]
    assert live_value(settings, "SELECT COUNT(*) FROM sessions") == 1
    # A conexão é a deste PC; o install_id não é nenhum dos dois de antes.
    assert live_value(settings, "SELECT state FROM cloud_accounts") == "connected"
    assert live_value(settings, "SELECT account_email FROM cloud_accounts") == "novo@example.com"
    assert live_value(settings, "SELECT root_folder_id FROM cloud_accounts") == "root-daqui"
    assert live_value(settings, "SELECT last_backup_name FROM cloud_accounts") is None
    install = str(live_value(settings, "SELECT install_id FROM cloud_accounts"))
    assert len(install) == 32 and install != "0" * 32
    # Originais e stems ausentes; peaks e capa também (voltam pelo cloud_fetch).
    states = dict(text_rows(settings, "SELECT kind || ':' || name, local_state FROM cloud_files"))
    assert states == {
        "source:": "absent",
        "stem:vocals": "absent",
        "peaks:vocals": "absent",
        "cover:cover": "absent",
    }
    # O que não tinha cópia no Drive (cover.auto) saiu da lista.
    assert (
        live_value(settings, "SELECT COUNT(*) FROM cloud_files WHERE upload_uri IS NOT NULL") == 0
    )
    # Os jobs do PC antigo foram cancelados; só o cloud_restore (assumir o Drive) está na fila.
    active = text_rows(settings, "SELECT kind, state FROM jobs WHERE state IN ('queued','running')")
    assert active == [("cloud_restore", "queued")]
    assert (
        live_value(
            settings, f"SELECT COUNT(*) FROM app_settings WHERE key = '{SETTING_RESTORE_CLAIM}'"
        )
        == 1
    )
    assert stored_error(settings) is None
    # Banco antigo guardado; restore/ limpo.
    assert list((settings.storage_root / "backups").glob("pre-restauro-*.db"))
    folder = settings.storage_root / RESTORE_DIR
    assert not any(folder.iterdir())
    assert live_value(settings, "SELECT COUNT(*) FROM sessions WHERE id = ''") == 0
    assert sid


def text_rows(settings: Settings, sql: str) -> list[tuple[object, ...]]:
    engine = make_engine(settings.database_url)
    try:
        with engine.connect() as conn:
            return [tuple(row) for row in conn.execute(text(sql))]
    finally:
        engine.dispose()


def test_backup_de_revisao_anterior_sobe_para_a_atual(tmp_path: Path) -> None:
    backup, _ = make_backup(tmp_path, downgrade_to="0015")
    settings = new_pc(tmp_path)
    stage(settings, backup)

    result = swap(settings)

    assert result is not None and result.applied  # type: ignore[attr-defined]
    head = max(known_revisions())
    assert live_value(settings, "SELECT version_num FROM alembic_version") == head
    # A coluna da revisão nova (0016) existe e a música está lá.
    assert live_value(settings, "SELECT COUNT(*) FROM sessions WHERE pinned = 0") == 1


def test_md5_errado_nao_troca_nada_e_diz_o_motivo(tmp_path: Path) -> None:
    backup, _ = make_backup(tmp_path)
    settings = new_pc(tmp_path)
    pending = stage(settings, backup)
    data = json.loads(pending.read_text(encoding="utf-8"))
    data["backup"]["md5"] = "0" * 32
    pending.write_text(json.dumps(data), encoding="utf-8")

    result = swap(settings)

    assert result is not None and not result.applied  # type: ignore[attr-defined]
    assert live_value(settings, "SELECT COUNT(*) FROM sessions") == 0
    assert live_value(settings, "SELECT account_email FROM cloud_accounts") == "novo@example.com"
    error = stored_error(settings)
    assert error is not None and error["code"] == "restore_corrupt"
    assert "MD5" not in error["message"]
    # O pedido foi consumido: o próximo startup não tenta de novo.
    folder = settings.storage_root / RESTORE_DIR
    assert not (folder / RESTORE_PENDING_NAME).exists()
    assert not (folder / RESTORE_DB_NAME).exists()
    assert swap(settings) is None


def test_revisao_mais_nova_e_recusada_com_mensagem_clara(tmp_path: Path) -> None:
    backup, _ = make_backup(tmp_path)
    import sqlite3

    with sqlite3.connect(backup) as conn:
        conn.execute("UPDATE alembic_version SET version_num = '9999_do_futuro'")
    conn.close()
    settings = new_pc(tmp_path)
    stage(settings, backup)

    result = swap(settings)

    assert result is not None and not result.applied  # type: ignore[attr-defined]
    assert live_value(settings, "SELECT COUNT(*) FROM sessions") == 0
    error = stored_error(settings)
    assert error == {
        "code": "restore_needs_update",
        "message": (
            "Este backup é de uma versão mais nova do Stemma. Atualize o Stemma antes de restaurar."
        ),
        "at": error["at"] if error else "",
    }


def test_pending_ilegivel_e_consumido_e_nao_mexe_no_banco(tmp_path: Path) -> None:
    backup, _ = make_backup(tmp_path)
    settings = new_pc(tmp_path)
    pending = stage(settings, backup)
    pending.write_text("{isto não é json", encoding="utf-8")

    result = swap(settings)

    assert result is not None and not result.applied  # type: ignore[attr-defined]
    assert live_value(settings, "SELECT COUNT(*) FROM sessions") == 0
    error = stored_error(settings)
    assert error is not None and error["code"] == "restore_invalid"
    assert not pending.exists()


def test_com_musicas_no_banco_atual_nao_restaura_por_cima(tmp_path: Path) -> None:
    backup, _ = make_backup(tmp_path)
    settings = new_pc(tmp_path)
    with TestClient(create_app(settings, job_handlers={})) as client:
        create_session(client, title="Já estava aqui")
    stage(settings, backup)

    result = swap(settings)

    assert result is not None and not result.applied  # type: ignore[attr-defined]
    assert live_value(settings, "SELECT COUNT(*) FROM sessions") == 1
    assert live_value(settings, "SELECT title FROM sessions") == "Já estava aqui"
    error = stored_error(settings)
    assert error is not None and error["code"] == "restore_library_not_empty"
    assert not (settings.storage_root / "backups").exists() or not list(
        (settings.storage_root / "backups").glob("pre-restauro-*.db")
    )


def test_conta_desconectada_no_meio_recusa_a_troca(tmp_path: Path) -> None:
    backup, _ = make_backup(tmp_path)
    settings = new_pc(tmp_path, connected=False)
    stage(settings, backup)

    result = swap(settings)

    assert result is not None and not result.applied  # type: ignore[attr-defined]
    assert live_value(settings, "SELECT COUNT(*) FROM sessions") == 0
    error = stored_error(settings)
    assert error is not None and error["code"] == "restore_not_connected"


def test_o_startup_aplica_o_pedido_antes_de_qualquer_job(tmp_path: Path) -> None:
    backup, sid = make_backup(tmp_path)
    settings = new_pc(tmp_path)
    stage(settings, backup)

    with TestClient(create_app(settings, job_handlers={})) as client:
        body = client.get("/api/sessions").json()
        assert [item["id"] for item in body["items"]] == [str(sid)]
        # O job do PC antigo não voltou à fila (foi cancelado na troca).
        with open_db(client) as db:
            kinds = {
                job.kind
                for job in db.scalars(
                    select(JobModel).where(JobModel.state.in_((JobState.QUEUED, JobState.RUNNING)))
                )
            }
            assert JobKind.CLOUD_UPLOAD not in kinds


def test_musica_pronta_que_nunca_chegou_ao_drive_volta_como_falhou(tmp_path: Path) -> None:
    backup, sid = make_backup(tmp_path)
    settings = new_pc(tmp_path)
    stage(settings, backup)
    # Uma segunda música pronta, sem nenhuma linha de arquivo na nuvem, no mesmo backup.
    source = tmp_path / "origem" / "stemma.db"
    with TestClient(
        create_app(Settings(_env_file=None, storage_root=source.parent), job_handlers={})
    ) as client:
        other = uuid.UUID(str(create_session(client, title="Sem nuvem")["id"]))
        with open_db(client) as db:
            db.execute(
                update(SessionModel)
                .where(SessionModel.id == other)
                .values(state=SessionState.READY, stems={"vocals": "x"})
            )
            db.commit()
    backup2 = tmp_path / "backup-2.db"
    backup_database(f"sqlite:///{source.as_posix()}", backup2)
    stage(settings, backup2)

    result = swap(settings)

    assert result is not None and result.applied  # type: ignore[attr-defined]
    states = dict(text_rows(settings, "SELECT title, state FROM sessions"))
    assert states["Sem nuvem"] == "failed"
    assert (
        live_value(settings, "SELECT error_code FROM sessions WHERE title = 'Sem nuvem'")
        == "restore_missing_audio"
    )
    assert sid
