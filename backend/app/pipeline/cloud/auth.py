"""Access token só na memória do processo (ADR 0030, seção 3), renovado pelo refresh token do
cofre quando faltar menos de 5 min. Não é estado de job: é credencial efêmera."""

import threading
from datetime import timedelta

from app.db.types import utcnow
from app.pipeline.cloud.errors import CloudAuthError
from app.pipeline.cloud.oauth import GoogleOAuth, TokenGrant
from app.pipeline.cloud.vault import TokenVault

REFRESH_MARGIN = timedelta(minutes=5)


class CloudAuth:
    def __init__(self, oauth: GoogleOAuth, vault: TokenVault) -> None:
        self.oauth = oauth
        self.vault = vault
        self._lock = threading.Lock()
        self._grant: TokenGrant | None = None

    def store(self, grant: TokenGrant) -> None:
        """Guarda o resultado da conexão: refresh token no cofre, access token na memória."""
        if grant.refresh_token is None:
            raise CloudAuthError(
                "cloud_no_refresh_token", "O Google não devolveu o acesso permanente."
            )
        with self._lock:
            self.vault.save(grant.refresh_token)
            self._grant = grant

    def access_token(self) -> str:
        with self._lock:
            if self._grant is not None and self._grant.expires_at - utcnow() > REFRESH_MARGIN:
                return self._grant.access_token
            refresh_token = self.vault.load()
            if refresh_token is None:
                raise CloudAuthError()
            grant = self.oauth.refresh(refresh_token)
            if grant.refresh_token and grant.refresh_token != refresh_token:
                self.vault.save(grant.refresh_token)
            self._grant = grant
            return grant.access_token

    def invalidate(self) -> None:
        """Esquece o access token (o Drive respondeu 401): a próxima chamada renova."""
        with self._lock:
            self._grant = None

    def revoke_and_clear(self) -> bool:
        """Desconectar: revoga no Google e apaga o blob e a memória mesmo se a revogação falhar.
        Devolve se a revogação deu certo."""
        with self._lock:
            refresh_token = self.vault.load()
            self._grant = None
            revoked = self.oauth.revoke(refresh_token) if refresh_token else True
            self.vault.clear()
            return revoked

    def forget(self) -> None:
        """Apaga o token sem revogar (o Google já o recusou)."""
        with self._lock:
            self._grant = None
            self.vault.clear()
