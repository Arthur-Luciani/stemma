import uuid
from typing import Annotated

from fastapi import APIRouter, Query, status

from app.api.deps import JobServiceDep, SessionServiceDep, TempoServiceDep
from app.api.errors import ERROR_RESPONSES
from app.domain.enums import SessionSort, SessionState
from app.schemas.jobs import JobOut
from app.schemas.sessions import (
    BeatsOut,
    DownbeatIn,
    SessionCreate,
    SessionListOut,
    SessionOut,
    SessionPatch,
    SessionSourceReplace,
    TempoIn,
)

router = APIRouter(prefix="/api/sessions", tags=["sessions"], responses=ERROR_RESPONSES)


@router.get("")
def list_sessions(
    service: SessionServiceDep,
    q: Annotated[str | None, Query(max_length=200)] = None,
    artist: Annotated[str | None, Query(max_length=200)] = None,
    setlist: uuid.UUID | None = None,
    state: Annotated[list[SessionState] | None, Query()] = None,
    sort: SessionSort = SessionSort.NEWEST,
    limit: Annotated[int, Query(ge=1, le=100)] = 30,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> SessionListOut:
    items, total, counts, show_order = service.list(
        q=q, artist=artist, setlist=setlist, states=state, sort=sort, limit=limit, offset=offset
    )
    return SessionListOut(
        items=[SessionOut.model_validate(s) for s in items],
        total=total,
        counts=counts,
        show_order=show_order,
    )


@router.post("", status_code=status.HTTP_201_CREATED)
def create_session(data: SessionCreate, service: SessionServiceDep) -> SessionOut:
    return SessionOut.model_validate(service.create_draft(data))


@router.get("/{session_id}")
def get_session(session_id: uuid.UUID, service: SessionServiceDep) -> SessionOut:
    return SessionOut.model_validate(service.get(session_id))


@router.patch("/{session_id}")
def update_session(
    session_id: uuid.UUID, data: SessionPatch, service: SessionServiceDep
) -> SessionOut:
    return SessionOut.model_validate(service.update(session_id, data))


@router.post("/{session_id}/open")
def open_session(session_id: uuid.UUID, service: SessionServiceDep) -> SessionOut:
    """Abrir o mixer: renova o uso da música e, se ela só está no Google Drive, começa a baixar
    (`storage` vira `downloading`, com `fetch_progress`)."""
    return SessionOut.model_validate(service.open(session_id))


@router.post("/{session_id}/tempo/measure")
def measure_tempo(session_id: uuid.UUID, service: TempoServiceDep) -> SessionOut:
    """Mede o andamento (BPM) de uma música que nunca foi medida (#212). Se já foi, devolve a
    música como está. Roda na thread da rota: decodifica a bateria e analisa em ~2 s."""
    return SessionOut.model_validate(service.measure(session_id))


@router.get("/{session_id}/beats")
def get_beats(session_id: uuid.UUID, service: TempoServiceDep) -> BeatsOut:
    """As batidas reais da música para o clique do Treino (#214); 404 sem elas."""
    return service.beats(session_id)


@router.put("/{session_id}/tempo")
def set_tempo(session_id: uuid.UUID, data: TempoIn, service: TempoServiceDep) -> SessionOut:
    """O BPM informado pelo usuário: fica como `manual` e a detecção não o troca."""
    return SessionOut.model_validate(service.set_manual(session_id, data.bpm))


@router.put("/{session_id}/downbeat")
def set_downbeat(session_id: uuid.UUID, data: DownbeatIn, service: TempoServiceDep) -> SessionOut:
    """O ajuste manual do Tempo 1 do clique (#228); 404 sem batidas."""
    return SessionOut.model_validate(service.set_downbeat(session_id, data.offset))


@router.delete("/{session_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_session(session_id: uuid.UUID, service: SessionServiceDep) -> None:
    service.delete(session_id)


@router.post("/{session_id}/process", status_code=status.HTTP_201_CREATED)
def process_session(session_id: uuid.UUID, service: JobServiceDep) -> JobOut:
    """Confirma o rascunho e o põe na fila de processamento."""
    return service.process(session_id)


@router.post("/{session_id}/reprocess", status_code=status.HTTP_201_CREATED)
def reprocess_session(session_id: uuid.UUID, service: JobServiceDep) -> JobOut:
    """Processa de novo uma sessão pronta ou que falhou (409 se já houver job ativo)."""
    return service.reprocess(session_id)


@router.post("/{session_id}/source", status_code=status.HTTP_201_CREATED)
def replace_session_source(
    session_id: uuid.UUID, data: SessionSourceReplace, service: JobServiceDep
) -> JobOut:
    """Troca o vídeo de uma sessão que falhou e a põe na fila (409 fora de "Falhou")."""
    return service.replace_source(session_id, data)
