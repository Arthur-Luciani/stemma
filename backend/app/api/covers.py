"""Trocar capa (ADR 0025). A imagem do aparelho vem no corpo cru (sem multipart)."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Path, Request
from starlette.concurrency import run_in_threadpool

from app.api.deps import CoverServiceDep, SettingsDep
from app.api.errors import ERROR_RESPONSES
from app.domain.covers import SEED_MAX, SEED_MIN
from app.domain.errors import AppError
from app.schemas.covers import CoverChoice, CoverOptionOut, CoverOptionsOut
from app.schemas.sessions import SessionOut

router = APIRouter(prefix="/api/sessions", tags=["covers"], responses=ERROR_RESPONSES)

_IMAGE_BODY = {"schema": {"type": "string", "format": "binary"}}


@router.get("/{session_id}/cover/options")
def cover_options(session_id: uuid.UUID, service: CoverServiceDep) -> CoverOptionsOut:
    """Capas possíveis com as grades para a prévia (409 com job andando). Busca o álbum se a
    música nunca buscou."""
    return service.options(session_id)


@router.get("/{session_id}/cover/generated/{seed}")
def generated_cover(
    session_id: uuid.UUID,
    seed: Annotated[int, Path(ge=SEED_MIN, le=SEED_MAX)],
    service: CoverServiceDep,
) -> CoverOptionOut:
    """Prévia da capa gerada com o nº dado (404 sem os stems)."""
    return service.generated(session_id, seed)


@router.post(
    "/{session_id}/cover/upload",
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {
                "image/jpeg": _IMAGE_BODY,
                "image/png": _IMAGE_BODY,
                "image/webp": _IMAGE_BODY,
            },
        }
    },
)
async def upload_cover(
    session_id: uuid.UUID, request: Request, service: CoverServiceDep, settings: SettingsDep
) -> CoverOptionOut:
    """Imagem do aparelho (JPEG, PNG ou WebP): conferida, reduzida e guardada como prévia."""
    limit = settings.cover_upload_max_bytes
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > limit:
            raise AppError(
                "cover_too_large", f"A imagem passa de {limit // (1024 * 1024)} MB.", 413
            )
    return await run_in_threadpool(service.upload, session_id, bytes(data))


@router.put("/{session_id}/cover")
def choose_cover(session_id: uuid.UUID, data: CoverChoice, service: CoverServiceDep) -> SessionOut:
    """Usa a capa escolhida; `auto` volta para a automática."""
    return SessionOut.model_validate(service.choose(session_id, data))
