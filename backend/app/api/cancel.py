"""Trabalho bloqueante que desiste junto com o cliente (a prévia de 30 s, ADR 0026)."""

import asyncio
from collections.abc import Callable

from fastapi import Request
from starlette.concurrency import run_in_threadpool

from app.pipeline.proc import CancelToken

_DISCONNECT_POLL_S = 0.25


async def run_cancellable[T](request: Request, fn: Callable[[CancelToken], T]) -> T:
    """Roda `fn(token)` numa thread; se o cliente fechar a conexão, `token.cancel()`."""
    token = CancelToken()

    async def cancel_on_disconnect() -> None:
        while not await request.is_disconnected():
            await asyncio.sleep(_DISCONNECT_POLL_S)
        token.cancel()

    watcher = asyncio.create_task(cancel_on_disconnect())
    try:
        return await run_in_threadpool(fn, token)
    finally:
        watcher.cancel()
