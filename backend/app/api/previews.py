"""Prévia de 30 s no Adicionar (#79). O áudio não passa pelo `AudioEngine` do mixer."""

import asyncio
from typing import Annotated

from fastapi import APIRouter, Path, Request, Response
from fastapi.responses import FileResponse
from starlette.concurrency import run_in_threadpool

from app.api.deps import PreviewServiceDep
from app.api.errors import ERROR_RESPONSES
from app.pipeline.proc import CancelToken
from app.schemas.previews import PreviewCreate, PreviewOut
from app.services.previews import PREVIEW_ID_PATTERN

router = APIRouter(prefix="/api/previews", tags=["previews"], responses=ERROR_RESPONSES)

PreviewId = Annotated[str, Path(pattern=PREVIEW_ID_PATTERN)]
_DISCONNECT_POLL_S = 0.25


@router.post("", status_code=201)
async def create_preview(
    body: PreviewCreate, request: Request, service: PreviewServiceDep
) -> PreviewOut:
    """Baixa os primeiros 30 s do áudio do vídeo (alguns segundos). Se o cliente desistir do
    pedido (tocar de novo cancela), o download é interrompido."""
    token = CancelToken()

    async def cancel_on_disconnect() -> None:
        while not await request.is_disconnected():
            await asyncio.sleep(_DISCONNECT_POLL_S)
        token.cancel()

    watcher = asyncio.create_task(cancel_on_disconnect())
    try:
        return await run_in_threadpool(service.create, body.source_url, token)
    finally:
        watcher.cancel()


@router.get(
    "/{preview_id}/audio",
    response_class=FileResponse,
    responses={200: {"content": {"audio/mp4": {}, "audio/webm": {}}}},
)
def preview_audio(preview_id: PreviewId, service: PreviewServiceDep) -> FileResponse:
    path, media_type = service.audio(preview_id)
    return FileResponse(path, media_type=media_type, headers={"Cache-Control": "no-store"})


@router.delete("/{preview_id}", status_code=204)
def delete_preview(preview_id: PreviewId, service: PreviewServiceDep) -> Response:
    """Apaga a prévia (o app saiu do Adicionar ou escolheu o vídeo). Já apagada também é 204."""
    service.delete(preview_id)
    return Response(status_code=204)
