import uuid

from fastapi import APIRouter, Response, status

from app.api.deps import SectionServiceDep
from app.api.errors import ERROR_RESPONSES
from app.schemas.sections import SectionCreate, SectionListOut, SectionOut, SectionUpdate

router = APIRouter(prefix="/api/sessions", tags=["sections"], responses=ERROR_RESPONSES)


@router.get("/{session_id}/sections")
def list_sections(session_id: uuid.UUID, service: SectionServiceDep) -> SectionListOut:
    return SectionListOut(items=service.list(session_id))


@router.post("/{session_id}/sections", status_code=status.HTTP_201_CREATED)
def create_section(
    session_id: uuid.UUID, data: SectionCreate, service: SectionServiceDep
) -> SectionOut:
    return service.create(session_id, data)


@router.patch("/{session_id}/sections/{section_id}")
def update_section(
    session_id: uuid.UUID, section_id: uuid.UUID, data: SectionUpdate, service: SectionServiceDep
) -> SectionOut:
    return service.update(session_id, section_id, data)


@router.delete("/{session_id}/sections/{section_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_section(
    session_id: uuid.UUID, section_id: uuid.UUID, service: SectionServiceDep
) -> Response:
    service.delete(session_id, section_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
