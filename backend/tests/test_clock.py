import threading
from datetime import UTC, datetime, timedelta

import pytest

from app.db import types
from app.db.types import utcnow


def test_utcnow_tem_timezone_e_acompanha_o_relogio() -> None:
    now = utcnow()

    assert now.tzinfo is UTC
    assert abs(now - datetime.now(UTC)) < timedelta(seconds=1)


def test_utcnow_nao_empata_em_chamadas_seguidas() -> None:
    # O relógio de parede do Windows anda de 15,6 em 15,6 ms e o `datetime` só vai ao µs;
    # a fila depende da ordem, então nenhuma chamada pode empatar com a anterior.
    stamps = [utcnow() for _ in range(1000)]

    assert stamps == sorted(stamps)
    assert len(set(stamps)) == len(stamps)


def test_utcnow_nao_empata_entre_threads() -> None:
    stamps: list[datetime] = []
    lock = threading.Lock()

    def worker() -> None:
        local = [utcnow() for _ in range(500)]
        with lock:
            stamps.extend(local)

    threads = [threading.Thread(target=worker) for _ in range(8)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()

    assert len(set(stamps)) == len(stamps) == 4000


def test_utcnow_nao_volta_quando_o_relogio_de_parede_atrasa(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    before = utcnow()
    # NTP atrasa o relógio de parede em 1 h: a reancoragem não pode fazer o valor diminuir.
    monkeypatch.setattr(types.time, "time_ns", lambda: _ns(before) - 3600 * 10**9)

    after = [utcnow() for _ in range(10)]

    assert all(a > before for a in after)
    assert after == sorted(after)
    assert len(set(after)) == len(after)


def _ns(moment: datetime) -> int:
    return int(moment.timestamp()) * 10**9 + moment.microsecond * 1000
