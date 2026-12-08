"""Onde fica o refresh token (ADR 0030, seção 3): fora do banco, que vai para a nuvem.

- `DpapiVault` (Windows): cifrado com a DPAPI do usuário do processo (SYSTEM, no serviço), com
  entropia fixa, em `<STORAGE_ROOT>/secrets/google-drive.bin`. A pasta `secrets/` é criada
  pelo instalador com ACL só para SYSTEM e Administradores; sem ela, o cofre recusa gravar.
- `PlainVault`: texto puro, só para dev fora do Windows (`CLOUD_TOKEN_STORE=plain`).
- `MemoryVault`: testes.

O access token (1 h) nunca é guardado: vive só na memória (`CloudAuth`).
"""

import ctypes
import logging
import sys
import threading
from pathlib import Path
from typing import Protocol

from app.domain.errors import AppError

logger = logging.getLogger(__name__)

SECRETS_DIR = "secrets"
DPAPI_FILE = "google-drive.bin"
PLAIN_FILE = "google-drive.txt"
# Sem ela, uma chamada genérica de `CryptUnprotectData` não abre o blob.
DPAPI_ENTROPY = b"stemma-cloud-google-v1"
CRYPTPROTECT_UI_FORBIDDEN = 0x1


class TokenVault(Protocol):
    def save(self, refresh_token: str) -> None: ...

    def load(self) -> str | None:
        """O refresh token, ou `None` se não houver (ou não abrir neste PC/usuário)."""
        ...

    def clear(self) -> None: ...


class MemoryVault:
    def __init__(self, token: str | None = None) -> None:
        self._token = token
        self._lock = threading.Lock()

    def save(self, refresh_token: str) -> None:
        with self._lock:
            self._token = refresh_token

    def load(self) -> str | None:
        with self._lock:
            return self._token

    def clear(self) -> None:
        with self._lock:
            self._token = None


def _write_atomic(path: Path, data: bytes) -> None:
    partial = path.with_name(path.name + ".partial")
    partial.write_bytes(data)
    partial.replace(path)


class PlainVault:
    """Texto puro: só para desenvolvimento fora do Windows."""

    def __init__(self, storage_root: Path) -> None:
        self.path = storage_root / SECRETS_DIR / PLAIN_FILE
        logger.warning(
            "CLOUD_TOKEN_STORE=plain: o token da nuvem fica em texto puro em %s (só para dev)",
            self.path,
        )

    def save(self, refresh_token: str) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        _write_atomic(self.path, refresh_token.encode())

    def load(self) -> str | None:
        try:
            return self.path.read_text(encoding="utf-8").strip() or None
        except FileNotFoundError:
            return None

    def clear(self) -> None:
        self.path.unlink(missing_ok=True)


class DpapiVault:
    """DPAPI no escopo do usuário do processo: no serviço (LocalSystem), só o SYSTEM abre."""

    def __init__(self, storage_root: Path) -> None:
        self.path = storage_root / SECRETS_DIR / DPAPI_FILE

    def save(self, refresh_token: str) -> None:
        if not self.path.parent.is_dir():
            # Quem cria (com a ACL privada) é o instalador; o backend não improvisa a pasta.
            raise AppError(
                "cloud_secrets_missing",
                "A pasta de segredos do Stemma não existe. Atualize ou reinstale o Stemma.",
                500,
            )
        _write_atomic(self.path, dpapi_protect(refresh_token.encode()))

    def load(self) -> str | None:
        try:
            blob = self.path.read_bytes()
        except FileNotFoundError:
            return None
        try:
            return dpapi_unprotect(blob).decode()
        except (OSError, UnicodeDecodeError):
            # Blob de outro usuário ou de outro PC: como se não houvesse token.
            logger.warning("O token da nuvem em %s não abre neste PC/usuário", self.path)
            return None

    def clear(self) -> None:
        self.path.unlink(missing_ok=True)


class _DataBlob(ctypes.Structure):
    _fields_ = (("cbData", ctypes.c_uint32), ("pbData", ctypes.POINTER(ctypes.c_char)))


def _blob(data: bytes) -> tuple[_DataBlob, ctypes.Array[ctypes.c_char]]:
    buffer = ctypes.create_string_buffer(data, len(data))
    return _DataBlob(len(data), ctypes.cast(buffer, ctypes.POINTER(ctypes.c_char))), buffer


def _dpapi(data: bytes, *, protect: bool) -> bytes:
    """`CryptProtectData`/`CryptUnprotectData` do `crypt32.dll`, sem `pywin32`."""
    if sys.platform != "win32":
        raise OSError("A DPAPI só existe no Windows")
    crypt32 = ctypes.windll.crypt32
    kernel32 = ctypes.windll.kernel32
    data_in, _keep_in = _blob(data)
    entropy, _keep_entropy = _blob(DPAPI_ENTROPY)
    data_out = _DataBlob()
    if protect:
        ok = crypt32.CryptProtectData(
            ctypes.byref(data_in),
            None,
            ctypes.byref(entropy),
            None,
            None,
            CRYPTPROTECT_UI_FORBIDDEN,
            ctypes.byref(data_out),
        )
    else:
        ok = crypt32.CryptUnprotectData(
            ctypes.byref(data_in),
            None,
            ctypes.byref(entropy),
            None,
            None,
            CRYPTPROTECT_UI_FORBIDDEN,
            ctypes.byref(data_out),
        )
    if not ok:
        raise ctypes.WinError()
    try:
        return ctypes.string_at(data_out.pbData, data_out.cbData)
    finally:
        kernel32.LocalFree(data_out.pbData)


def dpapi_protect(data: bytes) -> bytes:
    return _dpapi(data, protect=True)


def dpapi_unprotect(blob: bytes) -> bytes:
    return _dpapi(blob, protect=False)


def make_vault(store: str, storage_root: Path) -> TokenVault | None:
    """O cofre configurado (`CLOUD_TOKEN_STORE`); `None` = nuvem indisponível aqui."""
    if store == "plain":
        return PlainVault(storage_root)
    if store == "dpapi" or (store == "auto" and sys.platform == "win32"):
        return DpapiVault(storage_root)
    return None
