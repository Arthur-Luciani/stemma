import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Response, status

from app.api.deps import SetlistServiceDep
from app.api.errors import ERROR_RESPONSES
from app.schemas.setlists import (
    SetlistDetailOut,
    SetlistKeepLocal,
    SetlistListOut,
    SetlistOut,
    SetlistSave,
)

router = APIRouter(prefix="/api/setlists", tags=["setlists"], responses=ERROR_RESPONSES)


@router.get("")
def list_setlists(
    service: SetlistServiceDep,
    q: Annotated[str | None, Query(max_length=200)] = None,
    session_id: uuid.UUID | None = None,
) -> SetlistListOut:
    """Repertórios com a contagem; com `session_id`, diz em quais a música está."""
    return service.list_all(q=q, session_id=session_id)


@router.post("", status_code=status.HTTP_201_CREATED)
def create_setlist(data: SetlistSave, service: SetlistServiceDep) -> SetlistOut:
    return service.create(data)


@router.get("/{setlist_id}")
def get_setlist(setlist_id: uuid.UUID, service: SetlistServiceDep) -> SetlistDetailOut:
    return service.get(setlist_id)


@router.put("/{setlist_id}")
def save_setlist(
    setlist_id: uuid.UUID, data: SetlistSave, service: SetlistServiceDep
) -> SetlistOut:
    """Troca o nome e as músicas, na ordem dada (o Salvar do editor)."""
    return service.save(setlist_id, data)


@router.put("/{setlist_id}/keep-local")
def keep_setlist_local(
    setlist_id: uuid.UUID, data: SetlistKeepLocal, service: SetlistServiceDep
) -> SetlistOut:
    """ "Deixar o repertório no PC": baixa as músicas que só estão na nuvem e impede que o
    orçamento do disco as libere."""
    return service.set_keep_local(setlist_id, data.keep_local)


@router.delete("/{setlist_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_setlist(setlist_id: uuid.UUID, service: SetlistServiceDep) -> Response:
    service.delete(setlist_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put("/{setlist_id}/sessions/{session_id}")
def add_to_setlist(
    setlist_id: uuid.UUID, session_id: uuid.UUID, service: SetlistServiceDep
) -> SetlistOut:
    """Põe a música no fim do repertório (já estando, nada muda)."""
    return service.add_session(setlist_id, session_id)


@router.delete("/{setlist_id}/sessions/{session_id}")
def remove_from_setlist(
    setlist_id: uuid.UUID, session_id: uuid.UUID, service: SetlistServiceDep
) -> SetlistOut:
    """Tira a música do repertório (não estando, nada muda)."""
    return service.remove_session(setlist_id, session_id)
