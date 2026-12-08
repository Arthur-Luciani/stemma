"""Armazenamento na nuvem (ADR 0030): estado, conectar, desconectar e backup agora."""

from fastapi import APIRouter

from app.api.deps import CloudServiceDep
from app.api.errors import ERROR_RESPONSES
from app.schemas.cloud import CloudStatusOut

router = APIRouter(prefix="/api/cloud", tags=["cloud"], responses=ERROR_RESPONSES)


@router.get("")
def get_cloud(service: CloudServiceDep) -> CloudStatusOut:
    return service.status()


@router.post("/connect")
def connect_cloud(service: CloudServiceDep) -> CloudStatusOut:
    """Pede o código do fluxo de dispositivo; a autorização chega pelo `cloud.updated`."""
    return service.connect()


@router.post("/disconnect")
def disconnect_cloud(service: CloudServiceDep) -> CloudStatusOut:
    return service.disconnect()


@router.post("/backup")
def backup_cloud(service: CloudServiceDep) -> CloudStatusOut:
    return service.backup_now()


@router.post("/sync")
def sync_cloud(service: CloudServiceDep) -> CloudStatusOut:
    """ "Tentar de novo": tira a pausa do Drive cheio e reconcilia as músicas agora."""
    return service.sync_now()
