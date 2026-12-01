"""Regras do SectionService direto, sem HTTP (banco migrado pelo fixture `client`)."""

import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.config import Settings
from app.domain.errors import AppError
from app.schemas.sections import SectionCreate, SectionUpdate
from app.services.events import EventBus
from app.services.sections import SectionService
from app.services.sessions import SessionService
from app.storage import Storage
from tests.conftest import create_session


@pytest.fixture
def service(db: Session, migrated: Settings) -> SectionService:
    return SectionService(SessionService(db, Storage(migrated.storage_root), EventBus()))


def _session(client: TestClient, duration_s: float | None = 100.0) -> uuid.UUID:
    return uuid.UUID(str(create_session(client, duration_s=duration_s)["id"]))


def test_cria_e_ajusta_uma_ponta_de_cada_vez(client: TestClient, service: SectionService) -> None:
    session_id = _session(client)
    created = service.create(session_id, SectionCreate(name="Solo", start_s=10, end_s=20))

    service.update(session_id, created.id, SectionUpdate(start_s=10.1))
    updated = service.update(session_id, created.id, SectionUpdate(end_s=19.9))

    assert (updated.name, updated.start_s, updated.end_s) == ("Solo", 10.1, 19.9)
    assert updated.updated_at >= created.updated_at
    assert updated.created_at.tzinfo is not None


def test_b_ate_o_fim_exato_vale(client: TestClient, service: SectionService) -> None:
    session_id = _session(client)

    section = service.create(session_id, SectionCreate(name="Fim", start_s=99.5, end_s=100))

    assert section.end_s == 100


def test_meio_segundo_exato_vale_mesmo_com_o_erro_do_float(
    client: TestClient, service: SectionService
) -> None:
    session_id = _session(client)
    created = service.create(session_id, SectionCreate(name="Curto", start_s=1.2, end_s=3))

    # 1.7 - 1.2 == 0.4999999999999998 (#105).
    updated = service.update(session_id, created.id, SectionUpdate(end_s=1.7))

    assert updated.end_s == 1.7


def test_b_pode_passar_um_pouco_da_duracao_dos_metadados(
    client: TestClient, service: SectionService
) -> None:
    # O áudio decodificado tem 100,37 s; o yt-dlp disse 100 (#106).
    session_id = _session(client)

    section = service.create(session_id, SectionCreate(name="Fim", start_s=95, end_s=100.3))

    assert section.end_s == 100.3


def test_sem_duracao_nao_limita_o_fim(client: TestClient, service: SectionService) -> None:
    session_id = _session(client, duration_s=None)

    section = service.create(session_id, SectionCreate(name="Longe", start_s=0, end_s=9999))

    assert section.end_s == 9999


@pytest.mark.parametrize(
    ("patch", "code"),
    [
        (SectionUpdate(end_s=10.4), "section_too_short"),
        (SectionUpdate(start_s=19.6), "section_too_short"),
        (SectionUpdate(end_s=101.1), "section_out_of_range"),
    ],
)
def test_ajuste_invalido_nao_muda_nada(
    client: TestClient, service: SectionService, patch: SectionUpdate, code: str
) -> None:
    session_id = _session(client)
    created = service.create(session_id, SectionCreate(name="Solo", start_s=10, end_s=20))

    with pytest.raises(AppError) as error:
        service.update(session_id, created.id, patch)

    assert error.value.code == code
    service.db.rollback()
    [kept] = service.list(session_id)
    assert (kept.start_s, kept.end_s) == (10, 20)


def test_lista_empata_pelo_criado_primeiro(client: TestClient, service: SectionService) -> None:
    session_id = _session(client)
    service.create(session_id, SectionCreate(name="Primeiro", start_s=5, end_s=10))
    service.create(session_id, SectionCreate(name="Segundo", start_s=5, end_s=8))

    assert [s.name for s in service.list(session_id)] == ["Primeiro", "Segundo"]


def test_renomear_vale_mesmo_com_o_trecho_alem_do_fim(
    client: TestClient, service: SectionService
) -> None:
    session_id = _session(client)
    created = service.create(session_id, SectionCreate(name="Fim", start_s=90, end_s=100))
    # A música foi reprocessada e ficou mais curta.
    service.sessions.get(session_id).duration_s = 95
    service.db.commit()

    renamed = service.update(session_id, created.id, SectionUpdate(name="Final"))

    assert (renamed.name, renamed.end_s) == ("Final", 100)
    with pytest.raises(AppError) as error:
        service.update(session_id, created.id, SectionUpdate(start_s=89))
    assert error.value.code == "section_out_of_range"
