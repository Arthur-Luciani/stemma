"""Classificação das respostas e falhas HTTP do Google, sem nunca registrar corpo nem token."""

import logging
from typing import Any

import httpx2

from app.pipeline.cloud.errors import (
    CloudAuthError,
    CloudError,
    CloudNotFoundError,
    CloudQuotaError,
    CloudTransientError,
)

logger = logging.getLogger(__name__)

TRANSIENT_STATUS = frozenset({408, 429, 500, 502, 503, 504})
RATE_LIMIT_REASONS = frozenset({"rateLimitExceeded", "userRateLimitExceeded"})
QUOTA_REASONS = frozenset({"storageQuotaExceeded", "quotaExceeded"})


def make_client(timeout_s: float, transport: httpx2.BaseTransport | None = None) -> httpx2.Client:
    return httpx2.Client(timeout=timeout_s, transport=transport, follow_redirects=False)


def json_body(response: httpx2.Response) -> dict[str, Any]:
    try:
        body = response.json()
    except ValueError:
        return {}
    return body if isinstance(body, dict) else {}


def drive_reason(response: httpx2.Response) -> str:
    """O `reason` do erro da Drive API (`{"error": {"errors": [{"reason"}]}}`)."""
    error = json_body(response).get("error")
    if isinstance(error, dict):
        errors = error.get("errors")
        if isinstance(errors, list) and errors and isinstance(errors[0], dict):
            return str(errors[0].get("reason") or "")
        return str(error.get("status") or "")
    return ""


def raise_for_drive(response: httpx2.Response, what: str) -> None:
    """Levanta o erro classificado de uma resposta da Drive API que não deu certo."""
    if response.is_success:
        return
    reason = drive_reason(response)
    # Só status e `reason`: nem URL (as de upload levam o id da sessão), nem corpo.
    logger.warning("Drive: %s respondeu %s %s", what, response.status_code, reason)
    status = response.status_code
    if status in TRANSIENT_STATUS or (status == 403 and reason in RATE_LIMIT_REASONS):
        raise CloudTransientError("cloud_unavailable")
    if status == 403 and reason in QUOTA_REASONS:
        raise CloudQuotaError()
    if status == 401:
        raise CloudAuthError()
    if status == 404:
        raise CloudNotFoundError()
    raise CloudError("cloud_drive_error", f"O Google Drive recusou o pedido ({status}).")


def transport_error(exc: httpx2.HTTPError, what: str) -> CloudTransientError:
    """Rede fora ou timeout: transitório."""
    logger.warning("Google: %s falhou na rede (%s)", what, type(exc).__name__)
    return CloudTransientError()
