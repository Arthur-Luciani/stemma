"""Armazenamento na nuvem (ADR 0030): estado, conectar, desconectar e backup agora."""

from fastapi import APIRouter

from app.api.deps import CloudServiceDep
from app.api.errors import ERROR_RESPONSES
from app.schemas.cloud import CloudBudgetIn, CloudStatusOut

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
    """409 `cloud_has_remote_only` com músicas só na nuvem: `POST /api/cloud/bring-all` primeiro."""
    return service.disconnect()


@router.put("/budget")
def set_budget(data: CloudBudgetIn, service: CloudServiceDep) -> CloudStatusOut:
    """Orçamento do disco local. Também volta a usá-lo se "Trazer tudo" o suspendeu."""
    return service.set_budget(data.bytes)


@router.post("/bring-all")
def bring_all(service: CloudServiceDep) -> CloudStatusOut:
    """ "Trazer tudo para o PC": baixa o que só está na nuvem e suspende o orçamento."""
    return service.bring_all()


@router.post("/backup")
def backup_cloud(service: CloudServiceDep) -> CloudStatusOut:
    return service.backup_now()


@router.post("/sync")
def sync_cloud(service: CloudServiceDep) -> CloudStatusOut:
    """ "Tentar de novo": tira a pausa do Drive cheio e reconcilia as músicas agora."""
    return service.sync_now()
