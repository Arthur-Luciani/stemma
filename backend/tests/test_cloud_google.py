"""Cliente do Google (ADR 0030): fluxo de dispositivo, renovação do token e Drive."""

from datetime import timedelta
from pathlib import Path

import httpx2
import pytest

from app.db.types import utcnow
from app.domain.cloud import DEFAULT_UPLOAD_CHUNK
from app.pipeline.cloud.auth import CloudAuth
from app.pipeline.cloud.drive import DriveClient, Md5MismatchError, file_md5, query
from app.pipeline.cloud.errors import CloudAuthError, CloudQuotaError, CloudTransientError
from app.pipeline.cloud.oauth import DeviceCode, DeviceFlowError, GoogleOAuth
from app.pipeline.cloud.vault import MemoryVault
from tests.cloud_fixtures import CHUNK
from tests.google_fake import API_URL, OAUTH_URL, UPLOAD_URL, FakeGoogle

STEP = 5.0


@pytest.fixture
def google() -> FakeGoogle:
    return FakeGoogle()


def make_oauth(google: FakeGoogle) -> GoogleOAuth:
    return GoogleOAuth(
        httpx2.Client(transport=google.transport()),
        base_url=OAUTH_URL,
        client_id="cliente",
        client_secret="segredo-teste",
        slow_down_step_s=STEP,
    )


def make_drive(
    google: FakeGoogle, vault: MemoryVault | None = None
) -> tuple[DriveClient, CloudAuth]:
    oauth = make_oauth(google)
    auth = CloudAuth(oauth, vault or MemoryVault())
    drive = DriveClient(
        httpx2.Client(transport=google.transport()),
        auth,
        api_url=API_URL,
        upload_url=UPLOAD_URL,
        chunk_bytes=CHUNK,
    )
    return drive, auth


def connected(google: FakeGoogle) -> tuple[DriveClient, CloudAuth]:
    """Drive com uma conta já conectada (refresh token no cofre)."""
    google.approved = True
    oauth = make_oauth(google)
    code = oauth.request_device_code()
    grant = oauth.poll_token(code.device_code)
    assert not isinstance(grant, str)
    drive, auth = make_drive(google)
    auth.store(grant)
    return drive, auth


# --- fluxo de dispositivo --------------------------------------------------------------


def test_fluxo_de_dispositivo_espera_pending_e_slow_down(google: FakeGoogle) -> None:
    oauth = make_oauth(google)
    code = oauth.request_device_code()
    assert code.user_code == "ABCD-0001"
    assert code.verification_url == "https://www.google.com/device"
    assert code.interval_s == 1

    google.poll_script = ["authorization_pending", "slow_down", "authorization_pending"]
    sleeps: list[float] = []

    def sleep(seconds: float) -> None:
        sleeps.append(seconds)
        if not google.poll_script:
            google.approved = True

    grant = oauth.wait_for_token(code, sleep=sleep)

    # slow_down soma 5 s ao intervalo, para sempre (RFC 8628).
    assert sleeps == [1, 1 + STEP, 1 + STEP]
    assert grant.refresh_token is not None
    assert grant.access_token.startswith("ya29.")
    assert google.polls == 4


@pytest.mark.parametrize(
    ("error", "code"),
    [("access_denied", "cloud_access_denied"), ("expired_token", "cloud_code_expired")],
)
def test_fluxo_de_dispositivo_recusado_ou_expirado(
    google: FakeGoogle, error: str, code: str
) -> None:
    oauth = make_oauth(google)
    device = oauth.request_device_code()
    google.poll_script = ["authorization_pending", error]

    with pytest.raises(DeviceFlowError) as exc:
        oauth.wait_for_token(device, sleep=lambda _s: None)

    assert exc.value.code == code


def test_codigo_vencido_nao_consulta_mais(google: FakeGoogle) -> None:
    oauth = make_oauth(google)
    device = oauth.request_device_code()
    old = DeviceCode(device.device_code, device.user_code, "", utcnow() - timedelta(seconds=1), 1)

    with pytest.raises(DeviceFlowError) as exc:
        oauth.wait_for_token(old, sleep=lambda _s: None)

    assert exc.value.code == "cloud_code_expired"
    assert google.polls == 0


def test_rede_fora_no_polling_nao_encerra_a_espera(google: FakeGoogle) -> None:
    oauth = make_oauth(google)
    device = oauth.request_device_code()
    google.offline = True

    def sleep(_seconds: float) -> None:
        google.offline = False
        google.approved = True

    assert oauth.wait_for_token(device, sleep=sleep).refresh_token


def test_device_code_sem_rede_e_transitorio(google: FakeGoogle) -> None:
    google.offline = True
    with pytest.raises(CloudTransientError):
        make_oauth(google).request_device_code()


# --- token -----------------------------------------------------------------------------


def test_access_token_renovado_pelo_refresh_e_guardado_so_em_memoria(google: FakeGoogle) -> None:
    google.access_ttl = 60  # menos que a margem de 5 min: toda chamada renova
    _drive, auth = connected(google)
    first = auth.access_token()
    second = auth.access_token()
    assert first != second
    assert auth.vault.load() in google.refresh_tokens

    google.access_ttl = 3600
    third = auth.access_token()
    assert auth.access_token() == third


def test_invalid_grant_vira_erro_de_autenticacao(google: FakeGoogle) -> None:
    drive, auth = connected(google)
    google.refresh_tokens.clear()  # revogado pelo usuário no myaccount.google.com
    auth.invalidate()

    with pytest.raises(CloudAuthError) as exc:
        drive.about()
    assert exc.value.code == "cloud_needs_reauth"


def test_sem_token_no_cofre_e_erro_de_autenticacao(google: FakeGoogle) -> None:
    drive, _auth = make_drive(google)
    with pytest.raises(CloudAuthError):
        drive.about()


def test_401_do_drive_renova_e_tenta_de_novo(google: FakeGoogle) -> None:
    drive, _auth = connected(google)
    google.expire_access_tokens()

    assert drive.about().email == "pessoa@gmail.com"


def test_desconectar_revoga_e_apaga_o_cofre(google: FakeGoogle) -> None:
    _drive, auth = connected(google)
    refresh = auth.vault.load()

    assert auth.revoke_and_clear() is True
    assert google.revoked == [refresh]
    assert auth.vault.load() is None


def test_revogacao_sem_rede_apaga_local_mesmo_assim(google: FakeGoogle) -> None:
    _drive, auth = connected(google)
    google.offline = True

    assert auth.revoke_and_clear() is False
    assert auth.vault.load() is None


# --- Drive -----------------------------------------------------------------------------


def make_file(tmp_path: Path, size: int) -> Path:
    path = tmp_path / "stemma.db"
    path.write_bytes(bytes(i % 251 for i in range(size)))
    return path


def test_upload_em_pedacos_confere_md5(google: FakeGoogle, tmp_path: Path) -> None:
    drive, _auth = connected(google)
    path = make_file(tmp_path, 2 * CHUNK + 1000)
    progress: list[tuple[int, int]] = []

    uploaded = drive.upload_file(
        path,
        name="a.db",
        mime="application/x",
        parent="p",
        props={"kind": "x"},
        md5=file_md5(path),
        checkpoint=lambda done, total: progress.append((done, total)),
    )

    assert google.chunk_puts == 3
    assert google.files[uploaded.id].content == path.read_bytes()
    assert uploaded.md5 == file_md5(path)
    assert progress == [(CHUNK, path.stat().st_size), (2 * CHUNK, path.stat().st_size)]


def test_upload_retomado_no_meio(google: FakeGoogle, tmp_path: Path) -> None:
    drive, _auth = connected(google)
    path = make_file(tmp_path, 3 * CHUNK)
    google.drop_chunks = {2}  # cai no 2º pedaço, com metade dele já no Drive

    uploaded = drive.upload_file(
        path, name="a.db", mime="application/x", parent="p", props={}, md5=file_md5(path)
    )

    assert google.files[uploaded.id].content == path.read_bytes()
    # 3 pedaços + o 2º de novo, a partir de onde o Drive disse que parou.
    assert google.chunk_puts == 4


def test_upload_desiste_depois_de_quedas_seguidas(google: FakeGoogle, tmp_path: Path) -> None:
    drive, _auth = connected(google)
    path = make_file(tmp_path, 2 * CHUNK)
    google.drop_chunks = set(range(1, 20))

    with pytest.raises(CloudTransientError):
        drive.upload_file(
            path, name="a.db", mime="application/x", parent="p", props={}, md5=file_md5(path)
        )


def test_upload_retomado_por_sessao_guardada(google: FakeGoogle, tmp_path: Path) -> None:
    """Restart no meio (#174): a URI da sessão vem do banco e o envio continua de onde o Drive
    parou, sem abrir outra sessão."""
    drive, _auth = connected(google)
    path = make_file(tmp_path, 3 * CHUNK)
    sessions: list[str] = []
    google.drop_chunks = {2, 3, 4}  # o processo "cai" no 2º pedaço

    with pytest.raises(CloudTransientError):
        drive.upload_file(
            path,
            name="a.webm",
            mime="audio/webm",
            parent="p",
            props={},
            md5=file_md5(path),
            on_session=sessions.append,
        )
    [uri] = sessions
    google.drop_chunks = set()
    puts = google.chunk_puts

    uploaded = drive.upload_file(
        path,
        name="a.webm",
        mime="audio/webm",
        parent="p",
        props={},
        md5=file_md5(path),
        resume_uri=uri,
        on_session=sessions.append,
    )

    assert sessions == [uri]  # nenhuma sessão nova
    assert google.files[uploaded.id].content == path.read_bytes()
    assert google.chunk_puts - puts < 3  # só o que faltava


def test_sessao_guardada_vencida_abre_outra(google: FakeGoogle, tmp_path: Path) -> None:
    drive, _auth = connected(google)
    path = make_file(tmp_path, CHUNK + 10)
    sessions: list[str] = []

    uploaded = drive.upload_file(
        path,
        name="a.webm",
        mime="audio/webm",
        parent="p",
        props={},
        md5=file_md5(path),
        resume_uri="https://drive.test/upload/session/vencida",
        on_session=sessions.append,
    )

    assert len(sessions) == 1
    assert google.files[uploaded.id].content == path.read_bytes()


def test_sessao_guardada_ja_concluida_devolve_o_arquivo(google: FakeGoogle, tmp_path: Path) -> None:
    drive, _auth = connected(google)
    path = make_file(tmp_path, 1000)
    sessions: list[str] = []
    first = drive.upload_file(
        path,
        name="a",
        mime="x",
        parent="p",
        props={},
        md5=file_md5(path),
        on_session=sessions.append,
    )
    total = len(google.files)

    again = drive.upload_file(
        path, name="a", mime="x", parent="p", props={}, md5=file_md5(path), resume_uri=sessions[0]
    )

    assert again.id == first.id
    assert len(google.files) == total


def test_about_traz_a_cota_do_drive(google: FakeGoogle) -> None:
    drive, _auth = connected(google)
    google.extra_usage = 500
    google.quota_limit = 2000
    who = drive.about()
    assert (who.usage_bytes, who.limit_bytes) == (500, 2000)
    google.quota_limit = None
    assert drive.about().limit_bytes is None


def test_drive_cheio_no_envio(google: FakeGoogle, tmp_path: Path) -> None:
    drive, _auth = connected(google)
    path = make_file(tmp_path, 10)
    google.full = True
    with pytest.raises(CloudQuotaError):
        drive.upload_file(path, name="a", mime="x", parent="p", props={}, md5=file_md5(path))


def test_md5_divergente(google: FakeGoogle, tmp_path: Path) -> None:
    drive, _auth = connected(google)
    path = make_file(tmp_path, 1000)
    google.corrupt_md5 = True

    with pytest.raises(Md5MismatchError) as exc:
        drive.upload_file(
            path, name="a.db", mime="application/x", parent="p", props={}, md5=file_md5(path)
        )
    assert exc.value.file_id in google.files


def test_versao_nova_no_mesmo_id(google: FakeGoogle) -> None:
    drive, _auth = connected(google)
    first = drive.upload_bytes(b"v1", name="m.json", mime="application/json", parent="p", props={})
    second = drive.upload_bytes(
        b"v2", name="m.json", mime="application/json", parent="p", props={}, file_id=first.id
    )
    assert second.id == first.id
    assert google.files[first.id].content == b"v2"


def test_lista_por_appproperties_e_lixeira(google: FakeGoogle) -> None:
    drive, _auth = connected(google)
    root = drive.create_folder("Stemma", None, {"stemma_root": "1"})
    google.add_file("outro", root.id, {"kind": "outra"}, b"x")
    backup = google.add_file("b.db", root.id, {"kind": "db_backup"}, b"x")

    assert [f.id for f in drive.list_files(query(props={"kind": "db_backup"}, parent=root.id))] == [
        backup.id
    ]
    drive.trash(backup.id)
    assert google.files[backup.id].trashed
    assert drive.list_files(query(props={"kind": "db_backup"}, parent=root.id)) == []


@pytest.mark.parametrize(
    ("status", "reason", "error"),
    [
        (429, "rateLimitExceeded", CloudTransientError),
        (503, "backendError", CloudTransientError),
        (403, "userRateLimitExceeded", CloudTransientError),
        (403, "storageQuotaExceeded", CloudQuotaError),
    ],
)
def test_erros_do_drive_classificados(
    google: FakeGoogle, status: int, reason: str, error: type[Exception]
) -> None:
    drive, _auth = connected(google)
    google.force.append(
        ("/about", status, {"error": {"code": status, "errors": [{"reason": reason}]}})
    )
    with pytest.raises(error):
        drive.about()


def test_pedaco_padrao_e_multiplo_de_256k() -> None:
    assert DEFAULT_UPLOAD_CHUNK == 8 * 1024 * 1024
    assert DEFAULT_UPLOAD_CHUNK % (256 * 1024) == 0
