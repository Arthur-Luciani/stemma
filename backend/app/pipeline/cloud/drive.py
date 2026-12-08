"""Cliente mínimo da Drive API v3 (ADR 0030, seção 2).

- pastas e arquivos achados por `appProperties` (com `drive.file`, o app só enxerga o que criou);
- upload *resumable* em pedaços (múltiplos de 256 KiB), retomado pelo `Range` que o Drive
  devolve, e conferido pelo `md5Checksum` e pelo `size`;
- lixeira com `trashed: true`, nunca `files.delete`.
"""

import hashlib
import json
import logging
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import httpx2

from app.pipeline.cloud.auth import CloudAuth
from app.pipeline.cloud.errors import (
    CloudAuthError,
    CloudError,
    CloudQuotaError,
    CloudTransientError,
)
from app.pipeline.cloud.http import json_body, raise_for_drive, transport_error

logger = logging.getLogger(__name__)

FOLDER_MIME = "application/vnd.google-apps.folder"
FILE_FIELDS = "id,name,md5Checksum,size,appProperties,trashed,createdTime"
# Quedas de rede seguidas aceitas no meio de um upload antes de devolver o job à fila.
UPLOAD_RESUME_ATTEMPTS = 3
MD5_CHUNK = 1024 * 1024
# Bloco do download em streaming (o progresso anda a cada bloco).
DOWNLOAD_BLOCK = 256 * 1024


@dataclass(frozen=True)
class DriveFile:
    id: str
    name: str
    md5: str | None
    size: int | None
    app_properties: dict[str, str]
    trashed: bool = False


@dataclass(frozen=True)
class DriveAccount:
    email: str | None
    name: str | None
    # `about.storageQuota`: uso e limite do Drive inteiro (limite nulo = sem limite).
    usage_bytes: int | None = None
    limit_bytes: int | None = None


class Md5MismatchError(CloudError):
    def __init__(self, file_id: str) -> None:
        # O arquivo errado que ficou no Drive: quem chama manda para a lixeira.
        self.file_id = file_id
        super().__init__(
            "cloud_md5_mismatch",
            "A cópia no Google Drive não bateu com o arquivo do PC. O Stemma tenta de novo.",
        )


def file_md5(path: Path) -> str:
    digest = hashlib.md5(usedforsecurity=False)
    with path.open("rb") as handle:
        while chunk := handle.read(MD5_CHUNK):
            digest.update(chunk)
    return digest.hexdigest()


def _quote(value: str) -> str:
    return value.replace("\\", "\\\\").replace("'", "\\'")


def query(
    *,
    props: dict[str, str] | None = None,
    parent: str | None = None,
    folder: bool | None = None,
) -> str:
    """`q` da `files.list`, sempre sem os da lixeira."""
    parts = [
        f"appProperties has {{ key='{_quote(k)}' and value='{_quote(v)}' }}"
        for k, v in (props or {}).items()
    ]
    if parent is not None:
        parts.append(f"'{_quote(parent)}' in parents")
    if folder is True:
        parts.append(f"mimeType = '{FOLDER_MIME}'")
    parts.append("trashed = false")
    return " and ".join(parts)


def _drive_file(body: dict[str, Any]) -> DriveFile:
    size = body.get("size")
    return DriveFile(
        id=str(body["id"]),
        name=str(body.get("name") or ""),
        md5=str(body["md5Checksum"]) if body.get("md5Checksum") else None,
        size=int(size) if size is not None else None,
        app_properties={str(k): str(v) for k, v in (body.get("appProperties") or {}).items()},
        trashed=bool(body.get("trashed", False)),
    )


class DriveClient:
    def __init__(
        self,
        client: httpx2.Client,
        auth: CloudAuth,
        *,
        api_url: str,
        upload_url: str,
        chunk_bytes: int,
    ) -> None:
        self._client = client
        self._auth = auth
        self._api = api_url.rstrip("/")
        self._upload = upload_url.rstrip("/")
        self._chunk = chunk_bytes

    # --- requisições -----------------------------------------------------------

    def _send(
        self,
        method: str,
        url: str,
        what: str,
        *,
        ok_status: frozenset[int] = frozenset(),
        **kwargs: Any,
    ) -> httpx2.Response:
        """Uma requisição autenticada. Um 401 renova o access token e tenta uma vez mais."""
        for retry in (False, True):
            headers = dict(kwargs.pop("headers", None) or {})
            headers["Authorization"] = f"Bearer {self._auth.access_token()}"
            try:
                response = self._client.request(method, url, headers=headers, **kwargs)
            except httpx2.HTTPError as exc:
                raise transport_error(exc, what) from None
            if response.status_code == 401 and not retry:
                self._auth.invalidate()
                kwargs["headers"] = {k: v for k, v in headers.items() if k != "Authorization"}
                continue
            if response.status_code in ok_status:
                return response
            raise_for_drive(response, what)
            return response
        raise CloudAuthError()  # pragma: no cover - o laço sempre retorna ou levanta

    def _json(self, method: str, url: str, what: str, **kwargs: Any) -> dict[str, Any]:
        return json_body(self._send(method, url, what, **kwargs))

    # --- leitura -----------------------------------------------------------------

    def about(self) -> DriveAccount:
        body = self._json(
            "GET",
            f"{self._api}/about",
            "about",
            params={"fields": "user(displayName,emailAddress),storageQuota(limit,usage)"},
        )
        user = body.get("user") or {}
        quota = body.get("storageQuota") or {}
        return DriveAccount(
            email=str(user["emailAddress"]) if user.get("emailAddress") else None,
            name=str(user["displayName"]) if user.get("displayName") else None,
            usage_bytes=_int_or_none(quota.get("usage")),
            limit_bytes=_int_or_none(quota.get("limit")),
        )

    def list_files(
        self, q: str, *, order_by: str | None = None, page_size: int = 100
    ) -> list[DriveFile]:
        files: list[DriveFile] = []
        page_token: str | None = None
        while True:
            params = {
                "q": q,
                "spaces": "drive",
                "pageSize": str(page_size),
                "fields": f"nextPageToken,files({FILE_FIELDS})",
            }
            if order_by:
                params["orderBy"] = order_by
            if page_token:
                params["pageToken"] = page_token
            body = self._json("GET", f"{self._api}/files", "files.list", params=params)
            files.extend(_drive_file(item) for item in body.get("files") or [])
            page_token = body.get("nextPageToken")
            if not page_token:
                return files

    def get(self, file_id: str) -> DriveFile:
        body = self._json(
            "GET", f"{self._api}/files/{file_id}", "files.get", params={"fields": FILE_FIELDS}
        )
        return _drive_file(body)

    def download(self, file_id: str) -> bytes:
        return self._send(
            "GET", f"{self._api}/files/{file_id}", "files.get (media)", params={"alt": "media"}
        ).content

    def download_file(
        self,
        file_id: str,
        dest: Path,
        *,
        expected_md5: str,
        progress: Callable[[int], None] | None = None,
        block_bytes: int = DOWNLOAD_BLOCK,
    ) -> int:
        """Baixa o arquivo para `dest` (em streaming, com o MD5 calculado na passagem) e confere
        com `expected_md5` (ADR 0030: `.partial` + MD5 + rename, que é de quem chama). Devolve os
        bytes gravados. MD5 divergente apaga `dest` e levanta `Md5MismatchError`; qualquer outra
        falha também não deixa `dest` pela metade."""
        url = f"{self._api}/files/{file_id}"
        for retry in (False, True):
            headers = {"Authorization": f"Bearer {self._auth.access_token()}"}
            try:
                with self._client.stream(
                    "GET", url, params={"alt": "media"}, headers=headers
                ) as response:
                    if response.status_code == 401 and not retry:
                        self._auth.invalidate()
                        continue
                    if not response.is_success:
                        response.read()
                        raise_for_drive(response, "files.get (download)")
                    return self._write_stream(
                        response, dest, file_id, expected_md5, progress, block_bytes
                    )
            except httpx2.HTTPError as exc:
                dest.unlink(missing_ok=True)
                raise transport_error(exc, "files.get (download)") from None
        raise CloudAuthError()  # pragma: no cover - o laço sempre retorna ou levanta

    @staticmethod
    def _write_stream(
        response: httpx2.Response,
        dest: Path,
        file_id: str,
        expected_md5: str,
        progress: Callable[[int], None] | None,
        block_bytes: int,
    ) -> int:
        digest = hashlib.md5(usedforsecurity=False)
        written = 0
        try:
            with dest.open("wb") as out:
                for block in response.iter_bytes(block_bytes):
                    out.write(block)
                    digest.update(block)
                    written += len(block)
                    if progress is not None:
                        progress(written)
        except BaseException:
            dest.unlink(missing_ok=True)
            raise
        if digest.hexdigest() != expected_md5:
            dest.unlink(missing_ok=True)
            logger.warning("Drive: MD5 divergente no download de %s", file_id)
            raise Md5MismatchError(file_id)
        return written

    # --- escrita -----------------------------------------------------------------

    def create_folder(self, name: str, parent: str | None, props: dict[str, str]) -> DriveFile:
        metadata: dict[str, Any] = {"name": name, "mimeType": FOLDER_MIME, "appProperties": props}
        if parent:
            metadata["parents"] = [parent]
        body = self._json(
            "POST",
            f"{self._api}/files",
            "files.create (pasta)",
            params={"fields": FILE_FIELDS},
            json=metadata,
        )
        return _drive_file(body)

    def trash(self, file_id: str) -> None:
        self._send(
            "PATCH",
            f"{self._api}/files/{file_id}",
            "files.update (lixeira)",
            params={"fields": "id"},
            json={"trashed": True},
        )

    def upload_bytes(
        self,
        data: bytes,
        *,
        name: str,
        mime: str,
        parent: str | None,
        props: dict[str, str],
        file_id: str | None = None,
    ) -> DriveFile:
        """Arquivo pequeno (o manifesto): um pedaço só, pelo mesmo caminho resumable."""
        md5 = hashlib.md5(data, usedforsecurity=False).hexdigest()
        return self._upload_resumable(
            lambda offset: _chunks_of(data, offset, self._chunk),
            size=len(data),
            md5=md5,
            name=name,
            mime=mime,
            parent=parent,
            props=props,
            file_id=file_id,
        )

    def upload_file(
        self,
        path: Path,
        *,
        name: str,
        mime: str,
        parent: str | None,
        props: dict[str, str],
        md5: str,
        file_id: str | None = None,
        checkpoint: Callable[[int, int], None] | None = None,
        resume_uri: str | None = None,
        on_session: Callable[[str], None] | None = None,
    ) -> DriveFile:
        """Envia `path` em pedaços e confere o MD5. `checkpoint(enviados, total)` roda entre os
        pedaços (o job checa o cancelamento e grava o progresso ali).

        `resume_uri`: sessão *resumable* de um envio anterior (guardada no banco); o Drive diz
        até onde chegou e o envio continua dali. Vencida ou desconhecida, abre outra.
        `on_session(uri)` roda assim que a sessão existe, para quem chama gravá-la."""
        size = path.stat().st_size

        def chunks(offset: int) -> Iterator[tuple[int, bytes]]:
            with path.open("rb") as handle:
                handle.seek(offset)
                position = offset
                while position < size or size == 0:
                    data = handle.read(self._chunk)
                    yield position, data
                    position += len(data)
                    if size == 0 or not data:
                        return

        return self._upload_resumable(
            chunks,
            size=size,
            md5=md5,
            name=name,
            mime=mime,
            parent=parent,
            props=props,
            file_id=file_id,
            checkpoint=checkpoint,
            resume_uri=resume_uri,
            on_session=on_session,
        )

    def _upload_resumable(
        self,
        chunks: Callable[[int], Iterator[tuple[int, bytes]]],
        *,
        size: int,
        md5: str,
        name: str,
        mime: str,
        parent: str | None,
        props: dict[str, str],
        file_id: str | None,
        checkpoint: Callable[[int, int], None] | None = None,
        resume_uri: str | None = None,
        on_session: Callable[[str], None] | None = None,
    ) -> DriveFile:
        offset = 0
        result: DriveFile | None = None
        session = resume_uri
        if session is not None:
            try:
                status = self._put_chunk(session, b"", f"bytes */{size}")
            except (CloudTransientError, CloudAuthError, CloudQuotaError):
                raise
            except CloudError:
                # Sessão vencida (o Drive guarda cerca de uma semana) ou de outra conta.
                logger.info("Drive: sessão de envio anterior não vale mais; recomeçando")
                session = None
            else:
                if status.status_code in (200, 201):
                    result = _drive_file(json_body(status))
                else:
                    offset = _next_offset(status)
                    logger.info("Drive: envio retomado em %d de %d bytes", offset, size)
        if session is None:
            session = self._start_session(
                size=size, name=name, mime=mime, parent=parent, props=props, file_id=file_id
            )
            if on_session is not None:
                on_session(session)
        drops = 0
        while result is None:
            try:
                for start, data in chunks(offset):
                    end = start + len(data) - 1
                    content_range = f"bytes {start}-{end}/{size}" if data else f"bytes */{size}"
                    response = self._put_chunk(session, data, content_range)
                    if response.status_code in (200, 201):
                        result = _drive_file(json_body(response))
                        break
                    offset = _next_offset(response)
                    if checkpoint is not None:
                        checkpoint(offset, size)
                    if offset != start + len(data):
                        # O Drive guardou menos que o enviado: retoma de onde ele parou.
                        break
                else:
                    # Mandou tudo e o Drive ainda não fechou: pergunta onde ele está.
                    status = self._put_chunk(session, b"", f"bytes */{size}")
                    if status.status_code in (200, 201):
                        result = _drive_file(json_body(status))
                    else:
                        offset = _next_offset(status)
            except CloudTransientError:
                drops += 1
                if drops >= UPLOAD_RESUME_ATTEMPTS:
                    raise
                # Retomada (ADR 0030): `PUT` vazio com `bytes */total` devolve até onde chegou.
                status = self._put_chunk(session, b"", f"bytes */{size}")
                if status.status_code in (200, 201):
                    result = _drive_file(json_body(status))
                else:
                    offset = _next_offset(status)
                logger.info("Drive: upload retomado em %d de %d bytes", offset, size)
        if result.md5 != md5 or (result.size is not None and result.size != size):
            logger.warning("Drive: MD5 ou tamanho divergente no upload de %s", name)
            raise Md5MismatchError(result.id)
        return result

    def _start_session(
        self,
        *,
        size: int,
        name: str,
        mime: str,
        parent: str | None,
        props: dict[str, str],
        file_id: str | None,
    ) -> str:
        metadata: dict[str, Any] = {"name": name, "mimeType": mime, "appProperties": props}
        headers = {"X-Upload-Content-Type": mime, "X-Upload-Content-Length": str(size)}
        params = {"uploadType": "resumable", "fields": FILE_FIELDS}
        if file_id is None:
            if parent:
                metadata["parents"] = [parent]
            response = self._send(
                "POST",
                f"{self._upload}/files",
                "upload (início)",
                params=params,
                json=metadata,
                headers=headers,
            )
        else:
            # Versão nova do mesmo arquivo: mesmo id (o Drive guarda a revisão anterior).
            response = self._send(
                "PATCH",
                f"{self._upload}/files/{file_id}",
                "upload (início, versão nova)",
                params=params,
                json=metadata,
                headers=headers,
            )
        location = response.headers.get("Location")
        if not location:
            raise CloudError("cloud_drive_error", "O Google Drive não abriu o envio.")
        return location

    def _put_chunk(self, session: str, data: bytes, content_range: str) -> httpx2.Response:
        # A URI da sessão já autoriza o envio; o Bearer vai junto, como a API documenta.
        return self._send(
            "PUT",
            session,
            "upload (pedaço)",
            ok_status=frozenset({308}),
            content=data,
            headers={"Content-Range": content_range},
        )


def _chunks_of(data: bytes, offset: int, chunk: int) -> Iterator[tuple[int, bytes]]:
    if not data:
        yield 0, b""
        return
    for start in range(offset, len(data), chunk):
        yield start, data[start : start + chunk]


def _next_offset(response: httpx2.Response) -> int:
    """`308` com `Range: bytes=0-N` → o próximo byte é N+1; sem `Range`, nada foi guardado."""
    header = response.headers.get("Range")
    if not header or "-" not in header:
        return 0
    try:
        return int(header.rsplit("-", 1)[1]) + 1
    except ValueError:
        return 0


def _int_or_none(value: object) -> int | None:
    try:
        return int(str(value)) if value is not None else None
    except ValueError:
        return None


def manifest_bytes(manifest: dict[str, Any]) -> bytes:
    return json.dumps(manifest, ensure_ascii=False, indent=2).encode()
