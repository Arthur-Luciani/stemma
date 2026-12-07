"""Arquivos do player. O `FileResponse` atende `Range` (206), o que o `<audio>` e o
`fetch` parcial do AudioEngine usam."""

import uuid

from fastapi import APIRouter
from fastapi.responses import FileResponse

from app.api.deps import MediaServiceDep
from app.api.errors import ERROR_RESPONSES
from app.domain.enums import Stem

router = APIRouter(prefix="/api/sessions", tags=["media"], responses=ERROR_RESPONSES)

# Reprocessar troca o arquivo na mesma URL: o navegador revalida (ETag) a cada uso.
_CACHE = {"Cache-Control": "no-cache"}


# URL antiga, de antes do Opus (#167): só para uma aba aberta com o app anterior. Declarada
# antes da neutra, senão "vocals.mp3" cairia nela e daria 422 no `Stem`.
@router.get("/{session_id}/stems/{stem}.mp3", include_in_schema=False)
def stem_audio_legacy(session_id: uuid.UUID, stem: Stem, service: MediaServiceDep) -> FileResponse:
    return stem_audio(session_id, stem, service)


@router.get(
    "/{session_id}/stems/{stem}",
    response_class=FileResponse,
    responses={200: {"content": {"audio/webm": {}, "audio/mpeg": {}}}},
)
def stem_audio(session_id: uuid.UUID, stem: Stem, service: MediaServiceDep) -> FileResponse:
    """O áudio do stem, no formato em que foi gerado: Opus em WebM (`audio/webm`) ou, nas
    músicas de antes da #167, MP3 (`audio/mpeg`)."""
    media = service.stem_audio(session_id, stem)
    return FileResponse(media.path, media_type=media.media_type, headers=_CACHE)


# Declarada antes da `{stem}.json`: senão "source" cairia nela e daria 422 no `Stem`.
@router.get(
    "/{session_id}/peaks/source.json",
    response_class=FileResponse,
    responses={200: {"content": {"application/json": {}}}},
)
def source_peaks(session_id: uuid.UUID, service: MediaServiceDep) -> FileResponse:
    """Peaks do áudio baixado, no mesmo formato dos stems. Só existem do download até o fim do
    processamento (a espera da tela de acompanhamento); depois é 404."""
    return FileResponse(
        service.source_peaks(session_id), media_type="application/json", headers=_CACHE
    )


@router.get(
    "/{session_id}/peaks/{stem}.json",
    response_class=FileResponse,
    responses={200: {"content": {"application/json": {}}}},
)
def stem_peaks(session_id: uuid.UUID, stem: Stem, service: MediaServiceDep) -> FileResponse:
    """`{"duration_s": float, "peaks": [0–1, ...]}` (pico absoluto por ponto, ~1600 pontos)."""
    return FileResponse(
        service.stem_peaks(session_id, stem), media_type="application/json", headers=_CACHE
    )


@router.get(
    "/{session_id}/cover.json",
    response_class=FileResponse,
    responses={200: {"content": {"application/json": {}}}},
)
def cover_panel(session_id: uuid.UUID, service: MediaServiceDep) -> FileResponse:
    """Painel da capa em LED para a porta: `{"cols", "rows", "rgb": base64}` (48x48 ou 60x34)."""
    return FileResponse(
        service.cover_panel(session_id), media_type="application/json", headers=_CACHE
    )
