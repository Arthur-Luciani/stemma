"""OAuth do Google pelo fluxo de dispositivo (RFC 8628; ADR 0030, seção 1).

O app mostra o código e o link (`google.com/device`, com QR); a pessoa autoriza em qualquer
aparelho e o backend consulta o endpoint de token no intervalo pedido. Escopo único:
`drive.file`. Nenhum token sai daqui para o log.
"""

import logging
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta

import httpx2

from app.db.types import utcnow
from app.domain.cloud import DEVICE_GRANT, DRIVE_SCOPE
from app.pipeline.cloud.errors import CloudAuthError, CloudError, CloudTransientError
from app.pipeline.cloud.http import TRANSIENT_STATUS, json_body, transport_error

logger = logging.getLogger(__name__)

# `slow_down` soma isto ao intervalo (RFC 8628, seção 3.5).
SLOW_DOWN_STEP_S = 5.0
DEFAULT_INTERVAL_S = 5.0


@dataclass(frozen=True)
class DeviceCode:
    device_code: str
    user_code: str
    verification_url: str
    expires_at: datetime
    interval_s: float


@dataclass(frozen=True)
class TokenGrant:
    access_token: str
    expires_at: datetime
    # Só vem na troca do código (e às vezes numa renovação).
    refresh_token: str | None


class DeviceFlowError(CloudError):
    """A pessoa recusou (`access_denied`) ou o código expirou (`expired_token`)."""

    status = 409


def _denied() -> DeviceFlowError:
    return DeviceFlowError(
        "cloud_access_denied", "A conexão foi recusada na tela do Google. Tente de novo."
    )


def _expired() -> DeviceFlowError:
    return DeviceFlowError(
        "cloud_code_expired", "O código expirou antes da autorização. Tente de novo."
    )


class GoogleOAuth:
    def __init__(
        self,
        client: httpx2.Client,
        *,
        base_url: str,
        client_id: str,
        client_secret: str,
        slow_down_step_s: float = SLOW_DOWN_STEP_S,
    ) -> None:
        self._client = client
        self._base = base_url.rstrip("/")
        self._client_id = client_id
        self._client_secret = client_secret
        self._slow_down_step_s = slow_down_step_s

    @property
    def configured(self) -> bool:
        return bool(self._client_id and self._client_secret)

    def _post(self, path: str, data: dict[str, str], what: str) -> httpx2.Response:
        try:
            response = self._client.post(f"{self._base}{path}", data=data)
        except httpx2.HTTPError as exc:
            raise transport_error(exc, what) from None
        if response.status_code in TRANSIENT_STATUS:
            logger.warning("Google: %s respondeu %s", what, response.status_code)
            raise CloudTransientError("cloud_unavailable")
        return response

    def request_device_code(self) -> DeviceCode:
        response = self._post(
            "/device/code", {"client_id": self._client_id, "scope": DRIVE_SCOPE}, "device/code"
        )
        body = json_body(response)
        if not response.is_success:
            error = str(body.get("error") or response.status_code)
            logger.warning("Google: device/code recusado (%s)", error)
            raise CloudError(
                "cloud_oauth_error",
                f"O Google recusou o pedido de conexão ({error}). Tente de novo mais tarde.",
            )
        try:
            return DeviceCode(
                device_code=str(body["device_code"]),
                user_code=str(body["user_code"]),
                verification_url=str(
                    body.get("verification_url") or body.get("verification_uri") or ""
                ),
                expires_at=utcnow() + timedelta(seconds=float(body["expires_in"])),
                interval_s=float(body.get("interval") or DEFAULT_INTERVAL_S),
            )
        except (KeyError, TypeError, ValueError):
            raise CloudError(
                "cloud_oauth_error", "Resposta inesperada do Google. Tente de novo."
            ) from None

    def poll_token(self, device_code: str) -> TokenGrant | str:
        """Uma consulta ao endpoint de token: o `TokenGrant`, ou `authorization_pending` /
        `slow_down` para continuar. Recusa e expiração levantam `DeviceFlowError`."""
        response = self._post(
            "/token",
            {
                "client_id": self._client_id,
                "client_secret": self._client_secret,
                "device_code": device_code,
                "grant_type": DEVICE_GRANT,
            },
            "token (dispositivo)",
        )
        body = json_body(response)
        if response.is_success:
            return _grant(body)
        error = str(body.get("error") or "")
        if error in ("authorization_pending", "slow_down"):
            return error
        if error == "access_denied":
            raise _denied()
        if error in ("expired_token", "invalid_grant"):
            raise _expired()
        logger.warning("Google: token (dispositivo) recusado (%s)", error or response.status_code)
        raise CloudError(
            "cloud_oauth_error", f"O Google recusou a conexão ({error or response.status_code})."
        )

    def wait_for_token(
        self,
        code: DeviceCode,
        *,
        sleep: Callable[[float], None],
        now: Callable[[], datetime] = utcnow,
    ) -> TokenGrant:
        """Consulta no intervalo pedido até a pessoa autorizar, recusar ou o código expirar.
        `sleep` é interrompível (o `ctx.sleep` do job); a rede fora não encerra a espera."""
        interval = code.interval_s
        while True:
            if now() >= code.expires_at:
                raise _expired()
            try:
                result = self.poll_token(code.device_code)
            except CloudTransientError:
                result = "authorization_pending"
            if isinstance(result, TokenGrant):
                return result
            if result == "slow_down":
                interval += self._slow_down_step_s
            sleep(interval)

    def refresh(self, refresh_token: str) -> TokenGrant:
        response = self._post(
            "/token",
            {
                "client_id": self._client_id,
                "client_secret": self._client_secret,
                "refresh_token": refresh_token,
                "grant_type": "refresh_token",
            },
            "token (renovação)",
        )
        body = json_body(response)
        if response.is_success:
            return _grant(body)
        error = str(body.get("error") or response.status_code)
        logger.warning("Google: renovação do token recusada (%s)", error)
        if error in ("invalid_grant", "unauthorized_client", "invalid_client"):
            raise CloudAuthError()
        raise CloudError("cloud_oauth_error", f"O Google recusou a renovação do acesso ({error}).")

    def revoke(self, token: str) -> bool:
        """Revoga o token no Google. `False` se não deu (sem internet): quem chama avisa."""
        try:
            response = self._client.post(f"{self._base}/revoke", data={"token": token})
        except httpx2.HTTPError as exc:
            logger.warning("Google: revogação falhou na rede (%s)", type(exc).__name__)
            return False
        if response.is_success:
            return True
        # 400 invalid_token: já revogado ou expirado. Para a pessoa, o efeito é o mesmo.
        error = str(json_body(response).get("error") or "")
        logger.warning("Google: revogação respondeu %s %s", response.status_code, error)
        return error == "invalid_token"


def _grant(body: dict[str, object]) -> TokenGrant:
    try:
        return TokenGrant(
            access_token=str(body["access_token"]),
            expires_at=utcnow() + timedelta(seconds=float(str(body.get("expires_in", 3600)))),
            refresh_token=str(body["refresh_token"]) if body.get("refresh_token") else None,
        )
    except (KeyError, ValueError):
        raise CloudError("cloud_oauth_error", "Resposta inesperada do Google.") from None
