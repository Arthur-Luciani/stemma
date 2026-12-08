"""Erros do Google (OAuth e Drive), já classificados para a fila e para a tela."""

from app.domain.errors import AppError


class CloudError(AppError):
    """Erro do Google que não se resolve esperando (vai para `last_error` da conta)."""

    status = 502


class CloudTransientError(CloudError):
    """Rede fora, timeout, 429, 5xx ou limite de requisições: tenta de novo mais tarde."""

    status = 503

    def __init__(self, code: str = "cloud_offline", message: str | None = None) -> None:
        super().__init__(
            code, message or "Sem conexão com o Google Drive. O Stemma tenta de novo sozinho."
        )


class CloudAuthError(CloudError):
    """O Google recusou o token (`invalid_grant`, 401 depois de renovar): conectar de novo."""

    status = 409

    def __init__(self, code: str = "cloud_needs_reauth", message: str | None = None) -> None:
        super().__init__(code, message or "O Google pediu para conectar a conta de novo.")


class CloudQuotaError(CloudError):
    """`403 storageQuotaExceeded`: o Drive da pessoa está cheio."""

    status = 507

    def __init__(self) -> None:
        super().__init__(
            "cloud_quota_exceeded", "Seu Google Drive está cheio. Libere espaço para o backup."
        )


class CloudNotFoundError(CloudError):
    """404 num arquivo ou pasta conhecida (apagada pelo navegador, por exemplo)."""

    status = 404

    def __init__(self) -> None:
        super().__init__("cloud_not_found", "O arquivo não existe mais no Google Drive.")
