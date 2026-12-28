"""Refaz a conta das tentativas de um banco com as regras de agora, sem mudar o banco.

Serve para conferir uma regra nova da avaliação nas tentativas que já foram tocadas (#359). O banco
é copiado para uma pasta temporária, e a conta é a mesma do app (`PracticeService.recalculate`).
"""

import shutil
import tempfile
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any

from sqlalchemy import select

from app.db.engine import make_engine, make_sessionmaker
from app.db.models import PracticeAttemptModel, PracticeAttemptRawModel
from app.domain.errors import NotFoundError
from app.services.practice import PracticeService


@dataclass(frozen=True, slots=True)
class ForceCheck:
    """O que a força deu numa das contas; `None` = não julgada."""

    accents_strong: int | None
    strong_misplaced: int | None
    threshold: float | None
    clean: bool

    @classmethod
    def of(cls, result: dict[str, Any]) -> "ForceCheck":
        t = result["totals"]
        return cls(
            accents_strong=t["accents_strong"],
            strong_misplaced=t["strong_misplaced"],
            threshold=t.get("strong_threshold"),
            clean=t["clean"],
        )


@dataclass(frozen=True, slots=True)
class AttemptRecheck:
    at: datetime
    rudiment: int
    bpm: int
    input: str
    bars_played: int
    bars_requested: int
    pct_in_time: float
    accents: int
    before: ForceCheck
    after: ForceCheck
    # A força passa na folga da limpa, com a regra de agora.
    force_ok: bool | None

    @property
    def exact(self) -> bool:
        """Todos os acentos fortes e nenhuma outra nota forte, sem folga."""
        return self.after.accents_strong == self.accents and self.after.strong_misplaced == 0


def recheck(database: Path) -> list[AttemptRecheck]:
    """As tentativas com o bruto guardado, na ordem em que foram tocadas."""
    if not database.is_file():
        raise NotFoundError("practice_recheck_no_database", f"Banco não encontrado: {database}")
    with tempfile.TemporaryDirectory(prefix="stemma-recheck-") as folder:
        copy = Path(folder) / "stemma.db"
        shutil.copyfile(database, copy)
        # O que ainda não entrou no arquivo principal, se o app não fechou o banco.
        wal = database.with_name(database.name + "-wal")
        if wal.is_file():
            shutil.copyfile(wal, copy.with_name(copy.name + "-wal"))
        engine = make_engine(f"sqlite:///{copy.as_posix()}")
        try:
            with make_sessionmaker(engine)() as db:
                rows = db.scalars(
                    select(PracticeAttemptModel)
                    .join(
                        PracticeAttemptRawModel,
                        PracticeAttemptRawModel.attempt_id == PracticeAttemptModel.id,
                    )
                    .order_by(PracticeAttemptModel.created_at)
                ).all()
                service = PracticeService(db)
                out: list[AttemptRecheck] = []
                for row in rows:
                    before = ForceCheck.of(row.result)
                    service.recalculate(row.id)
                    totals = row.result["totals"]
                    out.append(
                        AttemptRecheck(
                            at=row.created_at,
                            rudiment=row.rudiment,
                            bpm=row.bpm,
                            input=row.input,
                            bars_played=row.bars_played,
                            bars_requested=row.bars_requested,
                            pct_in_time=totals["pct_in_time"],
                            accents=totals["accents"],
                            before=before,
                            after=ForceCheck.of(row.result),
                            force_ok=totals["force_ok"],
                        )
                    )
                return out
        finally:
            engine.dispose()


def _force(check: ForceCheck, accents: int) -> str:
    if check.accents_strong is None:
        return "não julgada"
    return f"{check.accents_strong}/{accents} +{check.strong_misplaced or 0}"


def table(checks: Sequence[AttemptRecheck]) -> str:
    """Uma linha por tentativa e o total, para ler no terminal."""
    header = (
        f"{'tentativa (UTC)':<17}{'nº':>3}{'BPM':>5}{'comp.':>7}{'tempo':>7}"
        f"  {'antes':<13}{'agora':<13}{'corte':>6}  {'força':<6}{'exata':<6}limpa"
    )
    yes: dict[bool | None, str] = {True: "sim", False: "não", None: "–"}
    lines = [header]
    for c in checks:
        threshold = "–" if c.after.threshold is None else f"{c.after.threshold:.3f}"
        lines.append(
            f"{c.at:%d/%m/%Y %H:%M} {c.rudiment:>3}{c.bpm:>5}"
            f"{f'{c.bars_played}/{c.bars_requested}':>7}{c.pct_in_time:>6.1f}%"
            f"  {_force(c.before, c.accents):<13}{_force(c.after, c.accents):<13}{threshold:>6}"
            f"  {yes[c.force_ok]:<6}{yes[c.exact]:<6}{yes[c.after.clean]}"
        )
    lines.append(
        f"Tentativas: {len(checks)}. A força passa em {sum(c.force_ok is True for c in checks)}"
        f" e está exata em {sum(c.exact for c in checks)}."
    )
    return "\n".join(lines)
