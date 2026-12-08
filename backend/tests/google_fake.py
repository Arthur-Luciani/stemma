"""Google falso para os testes da nuvem (ADR 0030): OAuth do fluxo de dispositivo e o pedaço da
Drive API v3 que o app usa, em memória, servido por um `httpx2.MockTransport`.

Falhas sob encomenda: rede fora (`offline`), queda num pedaço do upload (`drop_chunks`), MD5
errado (`corrupt_md5`), Drive cheio (`full`), respostas forçadas (`force`) e o roteiro do
polling (`poll_script`).
"""

import hashlib
import itertools
import json
import re
import threading
import time
import urllib.parse
from dataclasses import dataclass, field
from typing import Any

import httpx2

OAUTH_URL = "https://oauth.test"
API_URL = "https://drive.test/drive/v3"
UPLOAD_URL = "https://drive.test/upload/drive/v3"
SESSION_URL = "https://drive.test/upload/session"
FOLDER = "application/vnd.google-apps.folder"


@dataclass
class FakeFile:
    id: str
    name: str
    mime: str
    parents: list[str]
    props: dict[str, str]
    content: bytes = b""
    trashed: bool = False
    created: int = 0

    def meta(self, corrupt: bool = False) -> dict[str, Any]:
        md5 = hashlib.md5(self.content).hexdigest()
        body: dict[str, Any] = {
            "id": self.id,
            "name": self.name,
            "mimeType": self.mime,
            "appProperties": dict(self.props),
            "trashed": self.trashed,
        }
        if self.mime != FOLDER:
            body["md5Checksum"] = "0" * 32 if corrupt else md5
            body["size"] = str(len(self.content))
        return body


@dataclass
class Upload:
    metadata: dict[str, Any]
    total: int
    file_id: str | None
    received: bytearray = field(default_factory=bytearray)
    # Id do arquivo que o envio gerou: perguntar de novo a uma sessão concluída devolve ele.
    done_id: str | None = None


class FakeGoogle:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._ids = itertools.count(1)
        self.files: dict[str, FakeFile] = {}
        self.uploads: dict[str, Upload] = {}
        # OAuth
        self.device_codes: dict[str, str] = {}  # device_code → user_code
        self.approved = False
        self.poll_script: list[str] = []
        self.polls = 0
        self.refresh_tokens: set[str] = set()
        self.access_tokens: set[str] = set()
        self.revoked: list[str] = []
        self.issued_access: list[str] = []
        self.access_ttl = 3600
        self.email = "pessoa@gmail.com"
        self.name = "Pessoa Teste"
        # falhas
        self.offline = False
        self.drop_chunks: set[int] = set()
        self.chunk_puts = 0
        self.corrupt_md5 = False
        # Cota: `full` recusa envios com `403 storageQuotaExceeded`; o `about` mostra o uso.
        self.full = False
        self.quota_limit: int | None = 15 * 1024**3
        self.extra_usage = 0
        # Espera em cada pedaço do upload (para pegar um envio no meio).
        self.chunk_delay = 0.0
        self.force: list[tuple[str, int, dict[str, Any]]] = []
        self.requests: list[httpx2.Request] = []

    def transport(self) -> httpx2.MockTransport:
        return httpx2.MockTransport(self.handle)

    # --- utilidades dos testes ----------------------------------------------------

    def new_id(self, prefix: str = "f") -> str:
        return f"{prefix}{next(self._ids)}"

    def live(self, **props: str) -> list[FakeFile]:
        return [
            f
            for f in self.files.values()
            if not f.trashed and all(f.props.get(k) == v for k, v in props.items())
        ]

    def add_file(self, name: str, parent: str, props: dict[str, str], content: bytes) -> FakeFile:
        file = FakeFile(
            self.new_id(),
            name,
            "application/octet-stream",
            [parent],
            props,
            content,
            created=len(self.files),
        )
        self.files[file.id] = file
        return file

    def expire_access_tokens(self) -> None:
        self.access_tokens.clear()

    def all_secrets(self) -> list[str]:
        """Tudo o que não pode vazar: tokens, códigos de dispositivo e o secret do cliente."""
        return [
            *self.refresh_tokens,
            *self.access_tokens,
            *self.revoked,
            *self.device_codes,
            *self.issued_access,
            "segredo-teste",
        ]

    # --- roteamento -----------------------------------------------------------------

    def handle(self, request: httpx2.Request) -> httpx2.Response:
        with self._lock:
            self.requests.append(request)
            if self.offline:
                raise httpx2.ConnectError("sem rede", request=request)
            url = str(request.url)
            for i, (needle, status, body) in enumerate(self.force):
                if needle in url:
                    self.force.pop(i)
                    return httpx2.Response(status, json=body)
            if url.startswith(OAUTH_URL):
                return self._oauth(request)
            if url.startswith(SESSION_URL):
                return self._authorized(request, self._chunk)
            if url.startswith(UPLOAD_URL):
                return self._authorized(request, self._start_upload)
            if url.startswith(API_URL):
                return self._authorized(request, self._api)
            return httpx2.Response(404)

    def _authorized(self, request: httpx2.Request, route: Any) -> httpx2.Response:
        header = request.headers.get("Authorization", "")
        if header.removeprefix("Bearer ") not in self.access_tokens:
            return httpx2.Response(
                401, json={"error": {"code": 401, "errors": [{"reason": "authError"}]}}
            )
        response: httpx2.Response = route(request)
        return response

    # --- OAuth ---------------------------------------------------------------------

    def _form(self, request: httpx2.Request) -> dict[str, str]:
        return dict(urllib.parse.parse_qsl(request.content.decode()))

    def _issue_access(self) -> str:
        token = f"ya29.acesso-{self.new_id('a')}"
        self.access_tokens.add(token)
        self.issued_access.append(token)
        return token

    def _oauth(self, request: httpx2.Request) -> httpx2.Response:
        path = request.url.path
        form = self._form(request)
        if path == "/device/code":
            assert form["scope"] == "https://www.googleapis.com/auth/drive.file"
            device = f"AH-dispositivo-{self.new_id('d')}"
            user = f"ABCD-{len(self.device_codes) + 1:04d}"
            self.device_codes[device] = user
            return httpx2.Response(
                200,
                json={
                    "device_code": device,
                    "user_code": user,
                    "verification_url": "https://www.google.com/device",
                    "expires_in": 1800,
                    "interval": 1,
                },
            )
        if path == "/token" and form.get("grant_type", "").endswith("device_code"):
            assert form["client_secret"] == "segredo-teste"
            if form["device_code"] not in self.device_codes:
                return httpx2.Response(400, json={"error": "invalid_grant"})
            self.polls += 1
            if self.poll_script:
                return httpx2.Response(428, json={"error": self.poll_script.pop(0)})
            if not self.approved:
                return httpx2.Response(428, json={"error": "authorization_pending"})
            refresh = f"1//renovar-{self.new_id('r')}"
            self.refresh_tokens.add(refresh)
            return httpx2.Response(
                200,
                json={
                    "access_token": self._issue_access(),
                    "expires_in": self.access_ttl,
                    "refresh_token": refresh,
                    "scope": "https://www.googleapis.com/auth/drive.file",
                    "token_type": "Bearer",
                },
            )
        if path == "/token" and form.get("grant_type") == "refresh_token":
            if form.get("refresh_token") not in self.refresh_tokens:
                return httpx2.Response(400, json={"error": "invalid_grant"})
            return httpx2.Response(
                200, json={"access_token": self._issue_access(), "expires_in": self.access_ttl}
            )
        if path == "/revoke":
            token = form.get("token", "")
            self.revoked.append(token)
            self.refresh_tokens.discard(token)
            return httpx2.Response(200)
        return httpx2.Response(404)

    # --- Drive ---------------------------------------------------------------------

    def _matches(self, file: FakeFile, q: str) -> bool:
        for key, value in re.findall(
            r"appProperties has \{ key='([^']*)' and value='([^']*)' \}", q
        ):
            if file.props.get(key) != value:
                return False
        for parent in re.findall(r"'([^']*)' in parents", q):
            if parent not in file.parents:
                return False
        mime = re.search(r"mimeType = '([^']*)'", q)
        if mime and file.mime != mime.group(1):
            return False
        return not ("trashed = false" in q and file.trashed)

    def _api(self, request: httpx2.Request) -> httpx2.Response:
        path = request.url.path.removeprefix("/drive/v3")
        params = request.url.params
        if path == "/about":
            usage = self.extra_usage + sum(len(f.content) for f in self.files.values())
            quota: dict[str, str] = {"usage": str(usage)}
            if self.quota_limit is not None:
                quota["limit"] = str(self.quota_limit)
            return httpx2.Response(
                200,
                json={
                    "user": {"displayName": self.name, "emailAddress": self.email},
                    "storageQuota": quota,
                },
            )
        if path == "/files" and request.method == "GET":
            found = [f for f in self.files.values() if self._matches(f, params["q"])]
            found.sort(key=lambda f: f.created)
            if params.get("orderBy") == "name desc":
                found.sort(key=lambda f: f.name, reverse=True)
            return httpx2.Response(200, json={"files": [f.meta() for f in found]})
        if path == "/files" and request.method == "POST":
            body = json.loads(request.content)
            file = FakeFile(
                self.new_id(),
                body["name"],
                body["mimeType"],
                body.get("parents", []),
                body.get("appProperties", {}),
                created=len(self.files),
            )
            self.files[file.id] = file
            return httpx2.Response(200, json=file.meta())
        match = re.fullmatch(r"/files/([^/]+)", path)
        if match:
            file = self.files.get(match.group(1))
            if file is None:
                return httpx2.Response(
                    404, json={"error": {"code": 404, "errors": [{"reason": "notFound"}]}}
                )
            if request.method == "GET" and params.get("alt") == "media":
                return httpx2.Response(200, content=file.content)
            if request.method == "GET":
                return httpx2.Response(200, json=file.meta())
            if request.method == "PATCH":
                body = json.loads(request.content)
                if "trashed" in body:
                    file.trashed = bool(body["trashed"])
                return httpx2.Response(200, json={"id": file.id})
        return httpx2.Response(404)

    def _start_upload(self, request: httpx2.Request) -> httpx2.Response:
        assert request.url.params["uploadType"] == "resumable"
        if self.full:
            return httpx2.Response(
                403,
                json={"error": {"code": 403, "errors": [{"reason": "storageQuotaExceeded"}]}},
            )
        metadata = json.loads(request.content)
        total = int(request.headers["X-Upload-Content-Length"])
        match = re.fullmatch(r"/upload/drive/v3/files(?:/([^/]+))?", request.url.path)
        assert match
        session = self.new_id("s")
        self.uploads[session] = Upload(metadata, total, match.group(1))
        return httpx2.Response(200, headers={"Location": f"{SESSION_URL}/{session}"})

    def _chunk(self, request: httpx2.Request) -> httpx2.Response:
        if self.chunk_delay and request.content:
            time.sleep(self.chunk_delay)
        upload = self.uploads.get(request.url.path.rsplit("/", 1)[1])
        if upload is None:
            return httpx2.Response(
                404, json={"error": {"code": 404, "errors": [{"reason": "notFound"}]}}
            )
        content_range = request.headers["Content-Range"]
        if request.content:
            self.chunk_puts += 1
            if self.chunk_puts in self.drop_chunks:
                # A conexão cai depois de o Drive receber metade do pedaço.
                upload.received.extend(request.content[: len(request.content) // 2])
                raise httpx2.ReadError("conexão caiu", request=request)
            start = int(re.match(r"bytes (\d+)-", content_range).group(1))  # type: ignore[union-attr]
            assert start == len(upload.received), (start, len(upload.received))
            upload.received.extend(request.content)
        if len(upload.received) < upload.total:
            headers = {"Range": f"bytes=0-{len(upload.received) - 1}"} if upload.received else {}
            return httpx2.Response(308, headers=headers)
        return self._finish_upload(upload)

    def _finish_upload(self, upload: Upload) -> httpx2.Response:
        meta = upload.metadata
        if upload.done_id is not None:
            return httpx2.Response(200, json=self.files[upload.done_id].meta())
        if upload.file_id is not None:
            file = self.files[upload.file_id]
            file.content = bytes(upload.received)
        else:
            file = FakeFile(
                self.new_id(),
                meta["name"],
                meta["mimeType"],
                meta.get("parents", []),
                meta.get("appProperties", {}),
                bytes(upload.received),
                created=len(self.files),
            )
            self.files[file.id] = file
        upload.done_id = file.id
        return httpx2.Response(200, json=file.meta(corrupt=self.corrupt_md5))
