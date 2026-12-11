"""Fila persistente de jobs (ADR 0003): o estado vive na tabela `jobs`; aqui só se executa.

Cada worker é uma thread com um conjunto de kinds; o de GPU (`process`) roda um job por vez.
Toda escrita do runner é condicional a `state = 'running'`: se a API cancelou o job no meio,
nada do runner sobrescreve o cancelamento.

O job `process` espelha estado/progresso na sessão; o `export`, na linha de `exports`. Os jobs
de nuvem (ADR 0030) não têm sessão, rodam na lane `cloud` em ordem de `priority` e não
aparecem no dock; um erro transitório (`RetryLaterError`) os devolve à fila com
`next_attempt_at` em backoff, sem gastar tentativa.
"""

import logging
import threading
import time
import uuid
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Protocol

from sqlalchemy import or_, select, update
from sqlalchemy.orm import Session, sessionmaker

from app.db.models import ExportModel, JobModel, SessionModel
from app.db.types import utcnow
from app.domain.cloud import backoff_seconds
from app.domain.enums import (
    CLOUD_JOB_KINDS,
    SESSION_CLOUD_JOB_KINDS,
    CoverSource,
    ExportFormat,
    ExportState,
    JobKind,
    JobState,
    SessionState,
    TempoStatus,
)
from app.domain.errors import AppError
from app.pipeline.eta import RUN_STAGE
from app.services.events import EventBus, EventPublisher

logger = logging.getLogger(__name__)

# Workers: nome → kinds que ele executa (um job por vez em cada worker).
LANES: dict[str, tuple[JobKind, ...]] = {
    "gpu": (JobKind.PROCESS,),
    "light": (JobKind.EXPORT,),
    # Rede (nuvem): thread própria para a primeira sincronia não segurar os exports.
    "cloud": CLOUD_JOB_KINDS,
}
# Rede de segurança caso um aviso de "job novo" se perca.
POLL_INTERVAL_S = 1.0
# Intervalo mínimo entre gravações de progresso da mesma etapa.
PROGRESS_INTERVAL_S = 0.5
STOP_TIMEOUT_S = 10.0


class CancellableTask(Protocol):
    """Algo em execução que pode ser interrompido (na F2b, um subprocess)."""

    def cancel(self) -> None: ...


class JobCancelledError(Exception):
    """O job foi cancelado (pela API ou pelo desligamento do servidor)."""


class RetryLaterError(Exception):
    """Erro transitório (rede fora, 429, 5xx): o job volta para a fila com `next_attempt_at` em
    backoff exponencial, sem gastar tentativa e sem marcar falha (ADR 0030)."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass(frozen=True)
class SessionInfo:
    """Dados da sessão de que o handler precisa, lidos ao começar o job."""

    id: uuid.UUID
    code: str
    source_url: str
    artist: str
    title: str
    duration_s: float | None
    # {stem: path relativo ao STORAGE_ROOT}; vazio antes de processar.
    stems: dict[str, str]
    # Capa escolhida no Trocar capa: o job não troca (ADR 0025).
    cover_manual: bool = False
    # Resultado guardado da busca do álbum (`sessions.cover_album`); nulo = nunca buscou.
    cover_album: dict[str, Any] | None = None
    # Origem da capa atual (ADR 0025); nula sem capa.
    cover_source: CoverSource | None = None
    # Áudio original guardado (#153), relativo ao STORAGE_ROOT; nulo = baixar.
    source_audio: str | None = None
    # Andamento (#212): `manual` (informado à mão) não é trocado ao reprocessar.
    bpm_status: TempoStatus | None = None


@dataclass(frozen=True)
class ExportInfo:
    """Pedido de export (job `export`), lido ao começar o job."""

    id: uuid.UUID
    format: ExportFormat
    preset: str | None
    # Snapshot dos níveis: {stem: {volume, pan, mute, solo}}
    levels: dict[str, Any]


class JobHandler(Protocol):
    def run(self, ctx: "JobContext") -> None: ...


# Chamado depois que um job termina (já gravado), na thread do worker: (db, kind, sessão,
# estado). Ex.: o fim do `process` põe o envio da música para a nuvem na fila (#174).
JobFinishedHook = Callable[[Session, JobKind, uuid.UUID | None, JobState], None]


class JobContext:
    """O que o handler enxerga do job: etapa, progresso e cancelamento."""

    def __init__(
        self,
        *,
        job_id: uuid.UUID,
        kind: JobKind,
        session: SessionInfo | None,
        db: Session,
        bus: EventBus,
        export: ExportInfo | None = None,
    ) -> None:
        self.job_id = job_id
        self.kind = kind
        self._session = session
        self.export = export
        self._db = db
        self._events = EventPublisher(db, bus)
        self._cancel = threading.Event()
        self._lock = threading.Lock()
        self._task: CancellableTask | None = None
        self.shutting_down = False
        self._last_progress_at = 0.0

    @property
    def session(self) -> SessionInfo:
        """A sessão do job. Jobs de nuvem não têm (use `session_id`)."""
        if self._session is None:
            raise RuntimeError(f"O job {self.kind} não tem sessão")
        return self._session

    @property
    def session_id(self) -> uuid.UUID | None:
        return self._session.id if self._session else None

    @property
    def label(self) -> str:
        """Como o job aparece no log: o código da música ou o kind."""
        return self._session.code if self._session else self.kind.value

    # --- cancelamento --------------------------------------------------------

    @property
    def cancelled(self) -> bool:
        return self._cancel.is_set()

    def check_cancelled(self) -> None:
        if self._cancel.is_set():
            raise JobCancelledError

    def sleep(self, seconds: float) -> None:
        """Espera interrompível: levanta `JobCancelledError` se o job for cancelado."""
        if self._cancel.wait(seconds):
            raise JobCancelledError

    def attach(self, task: CancellableTask | None) -> None:
        """Registra o que deve ser encerrado num cancelamento (ou `None` para soltar)."""
        with self._lock:
            self._task = task
        if task is not None and self._cancel.is_set():
            task.cancel()

    def request_cancel(self, *, shutdown: bool = False) -> None:
        with self._lock:
            if shutdown:
                self.shutting_down = True
            self._cancel.set()
            task = self._task
        if task is not None:
            try:
                task.cancel()
            except Exception:
                logger.exception("Falha ao interromper o job %s", self.job_id)

    # --- etapa e progresso ---------------------------------------------------

    def set_stage(self, stage: SessionState, *, record_previous: bool = True) -> None:
        """Começa uma etapa (ex.: `SEPARATING`): fecha a duração da anterior e zera o progresso.

        `record_previous=False` não grava a duração da anterior, que então não entra no ETA
        (ex.: o "baixando" que usou o original guardado, #153, e não baixou nada)."""
        self.check_cancelled()
        job = self._db.get(JobModel, self.job_id, populate_existing=True)
        now = utcnow()
        durations = dict(job.stage_durations or {}) if job else {}
        if record_previous and job is not None and job.stage is not None:
            durations[job.stage.value] = _seconds_since(job.stage_started_at, now)
        self._write(
            {
                "stage": stage,
                "stage_started_at": now,
                "stage_durations": durations,
                "progress": 0.0,
                "stems_done": 0,
            },
            session={"state": stage, "progress": 0.0},
        )
        self._last_progress_at = 0.0

    def progress(self, percent: float, *, stems_done: int | None = None) -> None:
        """Progresso da etapa atual, 0–100. Gravações são espaçadas; 100 sempre grava.

        `stems_done` (0–4) é quantos stems já foram gravados (ADR 0026): nunca é pulado pelo
        espaçamento, e vai na mesma gravação do progresso (um evento só)."""
        self.check_cancelled()
        percent = min(max(percent, 0.0), 100.0)
        now = time.monotonic()
        if (
            percent < 100
            and stems_done is None
            and now - self._last_progress_at < PROGRESS_INTERVAL_S
        ):
            return
        self._last_progress_at = now
        values: dict[str, Any] = {"progress": percent}
        if stems_done is not None:
            values["stems_done"] = stems_done
        self._write(values, session={"progress": percent}, export={"progress": percent})

    def save(
        self, *, session: dict[str, Any] | None = None, export: dict[str, Any] | None = None
    ) -> None:
        """Grava o resultado do handler (ex.: `stems`/`metrics` da sessão, `path` do export),
        só se o job ainda estiver rodando."""
        self.check_cancelled()
        self._write({"updated_at": utcnow()}, session=session or {}, export=export or {})

    @property
    def export_id(self) -> uuid.UUID | None:
        return self.export.id if self.export else None

    def _write(
        self,
        job_values: dict[str, Any],
        *,
        session: dict[str, Any],
        export: dict[str, Any] | None = None,
    ) -> None:
        updated = self._db.scalar(
            update(JobModel)
            .where(JobModel.id == self.job_id, JobModel.state == JobState.RUNNING)
            .values(**job_values)
            .returning(JobModel.id)
        )
        if updated is None:
            # Cancelado pela API entre uma gravação e outra.
            self._db.rollback()
            self._cancel.set()
            raise JobCancelledError
        if self.kind is JobKind.PROCESS and session and self._session is not None:
            self._db.execute(
                update(SessionModel).where(SessionModel.id == self._session.id).values(**session)
            )
        if self.export is not None and export:
            self._db.execute(
                update(ExportModel).where(ExportModel.id == self.export.id).values(**export)
            )
        self._db.commit()
        _publish_target(self._events, self.kind, self.session_id, self.export_id)
        if self.kind not in CLOUD_JOB_KINDS:
            self._events.jobs_changed(self.job_id)


class JobRunner:
    def __init__(
        self,
        sessionmaker: sessionmaker[Session],
        bus: EventBus,
        handlers: Mapping[JobKind, JobHandler],
        *,
        max_attempts: int = 2,
        on_finished: JobFinishedHook | None = None,
    ) -> None:
        self._sessionmaker = sessionmaker
        self._bus = bus
        self._handlers = dict(handlers)
        self._max_attempts = max_attempts
        self._on_finished = on_finished
        self._stop = threading.Event()
        self._wakeups = {lane: threading.Event() for lane in LANES}
        self._threads: list[threading.Thread] = []
        self._running: dict[uuid.UUID, JobContext] = {}
        self._lock = threading.Lock()

    # --- ciclo de vida -------------------------------------------------------

    def start(self) -> None:
        try:
            self.recover()
        except Exception:
            # Banco ausente ou sem migration: o /health acusa; a API sobe mesmo assim.
            logger.exception("Não deu para recuperar a fila; confira o banco")
        self._stop.clear()
        for lane, kinds in LANES.items():
            thread = threading.Thread(
                target=self._work, args=(lane, kinds), name=f"stemma-{lane}", daemon=True
            )
            thread.start()
            self._threads.append(thread)
        logger.info("Fila iniciada (handlers: %s)", ", ".join(self._handlers) or "nenhum")

    def stop(self, timeout: float = STOP_TIMEOUT_S) -> None:
        """Para os workers. O job em execução é interrompido e volta para a fila sem gastar
        tentativa (um restart normal não conta como falha)."""
        self._stop.set()
        with self._lock:
            running = list(self._running.values())
        for ctx in running:
            ctx.request_cancel(shutdown=True)
        for wakeup in self._wakeups.values():
            wakeup.set()
        for thread in self._threads:
            thread.join(timeout)
            if thread.is_alive():
                logger.warning("Worker %s não parou em %.0f s", thread.name, timeout)
        self._threads.clear()

    def wake(self) -> None:
        """Avisa os workers de que há job novo na fila."""
        for wakeup in self._wakeups.values():
            wakeup.set()

    def cancel(self, job_id: uuid.UUID) -> None:
        """Interrompe o job se estiver rodando. O estado `cancelled` já foi gravado pela API."""
        with self._lock:
            ctx = self._running.get(job_id)
        if ctx is not None:
            ctx.request_cancel()

    def wait_stopped(self, job_ids: list[uuid.UUID], timeout: float) -> bool:
        """Espera os jobs saírem de execução (depois de `cancel`). Devolve se saíram."""
        deadline = time.monotonic() + timeout
        while True:
            with self._lock:
                running = any(job_id in self._running for job_id in job_ids)
            if not running:
                return True
            if time.monotonic() >= deadline:
                return False
            time.sleep(0.02)

    def recover(self) -> None:
        """Jobs `running` no startup são de uma execução que caiu: voltam para a fila até
        `max_attempts` tentativas; depois disso falham como interrompidos."""
        with self._sessionmaker() as db:
            jobs = db.scalars(select(JobModel).where(JobModel.state == JobState.RUNNING)).all()
            for job in jobs:
                if job.attempt < self._max_attempts:
                    _requeue(db, job)
                    logger.warning(
                        "Job %s interrompido; de volta à fila (%d de %d tentativas usadas)",
                        job.id,
                        job.attempt,
                        self._max_attempts,
                    )
                else:
                    _fail(
                        db,
                        job,
                        "interrupted",
                        "O processamento foi interrompido. Tente de novo.",
                    )
                    logger.warning("Job %s interrompido %d vezes; falhou", job.id, job.attempt)
            db.commit()

    # --- worker --------------------------------------------------------------

    def _work(self, lane: str, kinds: tuple[JobKind, ...]) -> None:
        wakeup = self._wakeups[lane]
        failing = False
        while not self._stop.is_set():
            try:
                ctx = self._claim(kinds)
                failing = False
            except Exception:
                # Loga só a primeira falha seguida (ex.: banco sem migration), sem inundar o log.
                if not failing:
                    logger.exception("Falha ao buscar o próximo job (%s)", lane)
                failing = True
                ctx = None
            if ctx is None:
                wakeup.wait(POLL_INTERVAL_S)
                wakeup.clear()
                continue
            try:
                self._execute(ctx)
            except Exception:
                # Ex.: banco travado ao gravar o fim. O worker segue; o job fica `running`
                # e a recuperação do próximo startup cuida dele.
                logger.exception("Falha ao encerrar o job %s", ctx.job_id)
            finally:
                with self._lock:
                    self._running.pop(ctx.job_id, None)
                ctx._db.close()

    def _claim(self, kinds: tuple[JobKind, ...]) -> JobContext | None:
        db = self._sessionmaker()
        try:
            now = utcnow()
            next_id = (
                select(JobModel.id)
                .where(
                    JobModel.state == JobState.QUEUED,
                    JobModel.kind.in_(kinds),
                    or_(JobModel.next_attempt_at.is_(None), JobModel.next_attempt_at <= now),
                )
                .order_by(JobModel.priority, JobModel.created_at, JobModel.id)
                .limit(1)
                .scalar_subquery()
            )
            job_id = db.scalar(
                update(JobModel)
                .where(JobModel.id == next_id, JobModel.state == JobState.QUEUED)
                .values(
                    state=JobState.RUNNING,
                    attempt=JobModel.attempt + 1,
                    started_at=now,
                    stage=None,
                    stage_started_at=now,
                    stage_durations=None,
                    progress=0.0,
                    stems_done=0,
                    error_code=None,
                    error_message=None,
                )
                .returning(JobModel.id)
            )
            if job_id is None:
                db.rollback()
                db.close()
                return None
            db.commit()
            job = db.get(JobModel, job_id, populate_existing=True)
            if job is None:
                db.close()
                return None
            session = db.get(SessionModel, job.session_id) if job.session_id else None
            if session is None and job.kind not in CLOUD_JOB_KINDS:
                # Sessão excluída no meio (cascade); nada a fazer.
                db.close()
                return None
            export = None
            if job.kind is JobKind.EXPORT:
                row = db.get(ExportModel, job.export_id) if job.export_id else None
                if row is None:
                    # Job de export sem o pedido (não deveria acontecer): falha em vez de travar.
                    _fail(db, job, "export_not_found", "Export não encontrado.")
                    db.commit()
                    db.close()
                    return None
                row.state = ExportState.RUNNING
                row.progress = 0.0
                db.commit()
                export = ExportInfo(
                    id=row.id, format=row.format, preset=row.preset, levels=dict(row.levels)
                )
            ctx = JobContext(
                job_id=job.id,
                kind=job.kind,
                session=_session_info(session) if session is not None else None,
                db=db,
                bus=self._bus,
                export=export,
            )
        except Exception:
            db.close()
            raise
        with self._lock:
            self._running[ctx.job_id] = ctx
        if self._stop.is_set():
            ctx.request_cancel(shutdown=True)
        logger.info("Job %s (%s, %s) começou", ctx.job_id, ctx.kind, ctx.label)
        if ctx.export_id is not None:
            ctx._events.export_updated(ctx.export_id)
        if ctx.kind not in CLOUD_JOB_KINDS:
            ctx._events.jobs_changed(ctx.job_id)
        return ctx

    def _execute(self, ctx: JobContext) -> None:
        try:
            handler = self._handlers.get(ctx.kind)
            if handler is None:
                raise AppError(
                    "pipeline_unavailable", "O pipeline de áudio ainda não está disponível."
                )
            handler.run(ctx)
            ctx.check_cancelled()
        except JobCancelledError:
            self._finish_interrupted(ctx)
        except RetryLaterError as exc:
            if ctx.cancelled:
                self._finish_interrupted(ctx)
            else:
                self._retry_later(ctx, exc)
        except AppError as exc:
            if ctx.cancelled:
                self._finish_interrupted(ctx)
            else:
                self._finish(ctx, JobState.FAILED, exc.code, exc.message)
        except Exception:
            if ctx.cancelled:
                self._finish_interrupted(ctx)
            else:
                logger.exception("Job %s falhou com erro inesperado", ctx.job_id)
                self._finish(
                    ctx, JobState.FAILED, "internal_error", "Erro inesperado no processamento."
                )
        else:
            self._finish(ctx, JobState.DONE)

    def _finish(
        self,
        ctx: JobContext,
        state: JobState,
        error_code: str | None = None,
        error_message: str | None = None,
    ) -> None:
        db = ctx._db
        db.rollback()
        job = db.get(JobModel, ctx.job_id, populate_existing=True)
        if job is None or job.state is not JobState.RUNNING:
            return
        now = utcnow()
        durations = dict(job.stage_durations or {})
        durations[job.stage.value if job.stage else RUN_STAGE] = _seconds_since(
            job.stage_started_at, now
        )
        updated = db.scalar(
            update(JobModel)
            .where(JobModel.id == ctx.job_id, JobModel.state == JobState.RUNNING)
            .values(
                state=state,
                progress=100.0 if state is JobState.DONE else job.progress,
                stage_durations=durations,
                error_code=error_code,
                error_message=error_message,
                finished_at=now,
                # Export e nuvem encerrados não ficam no dock (a lista de exports e a tela de
                # armazenamento são o lugar deles).
                dismissed_at=now if ctx.kind is not JobKind.PROCESS else None,
                retries=0,
                next_attempt_at=None,
            )
            .returning(JobModel.id)
        )
        if updated is None:
            db.rollback()
            return
        if ctx.kind is JobKind.PROCESS and ctx.session_id is not None:
            values: dict[str, Any] = (
                {
                    "state": SessionState.READY,
                    "progress": 100.0,
                    "processed_at": now,
                    "error_code": None,
                    "error_message": None,
                }
                if state is JobState.DONE
                else {
                    "state": SessionState.FAILED,
                    "error_code": error_code,
                    "error_message": error_message,
                }
            )
            db.execute(update(SessionModel).where(SessionModel.id == ctx.session_id).values(values))
        if ctx.export_id is not None:
            done = state is JobState.DONE
            db.execute(
                update(ExportModel)
                .where(ExportModel.id == ctx.export_id)
                .values(
                    state=ExportState.DONE if done else ExportState.FAILED,
                    progress=100.0 if done else job.progress,
                    error_code=error_code,
                    error_message=error_message,
                    finished_at=now,
                )
            )
        db.commit()
        logger.info("Job %s terminou: %s %s", ctx.job_id, state, error_code or "")
        _publish_target(ctx._events, ctx.kind, ctx.session_id, ctx.export_id)
        if ctx.kind not in CLOUD_JOB_KINDS:
            ctx._events.jobs_changed(ctx.job_id)
        if self._on_finished is not None:
            try:
                self._on_finished(db, ctx.kind, ctx.session_id, state)
            except Exception:
                db.rollback()
                logger.exception("Falha no que vem depois do job %s", ctx.job_id)
            else:
                self.wake()

    def _retry_later(self, ctx: JobContext, exc: RetryLaterError) -> None:
        """Erro transitório: volta para a fila com backoff, devolvendo a tentativa."""
        db = ctx._db
        db.rollback()
        job = db.get(JobModel, ctx.job_id, populate_existing=True)
        if job is None:
            return
        delay = backoff_seconds(job.retries)
        if not _requeue(db, job, refund_attempt=True):
            db.rollback()
            return
        db.execute(
            update(JobModel)
            .where(JobModel.id == ctx.job_id)
            .values(
                retries=JobModel.retries + 1,
                next_attempt_at=utcnow() + timedelta(seconds=delay),
                error_code=exc.code,
                error_message=exc.message,
            )
        )
        db.commit()
        logger.warning(
            "Job %s (%s): erro transitório (%s); nova tentativa em %.0f s",
            ctx.job_id,
            ctx.kind,
            exc.code,
            delay,
        )

    def _finish_interrupted(self, ctx: JobContext) -> None:
        """Cancelado pela API (estado já gravado) ou desligamento (volta para a fila)."""
        db = ctx._db
        db.rollback()
        if not ctx.shutting_down:
            logger.info("Job %s cancelado", ctx.job_id)
            return
        job = db.get(JobModel, ctx.job_id, populate_existing=True)
        if job is not None and _requeue(db, job, refund_attempt=True):
            db.commit()
            logger.info("Job %s devolvido à fila (servidor parando)", ctx.job_id)


def _requeue(db: Session, job: JobModel, *, refund_attempt: bool = False) -> bool:
    """Devolve à fila um job `running`. Condicional: não mexe num job já cancelado."""
    attempt = max(job.attempt - 1, 0) if refund_attempt else job.attempt
    updated = db.scalar(
        update(JobModel)
        .where(JobModel.id == job.id, JobModel.state == JobState.RUNNING)
        .values(
            state=JobState.QUEUED,
            stage=None,
            progress=0.0,
            stems_done=0,
            attempt=attempt,
            started_at=None,
            stage_started_at=None,
            stage_durations=None,
        )
        .returning(JobModel.id)
    )
    if updated is None:
        return False
    if job.kind is JobKind.PROCESS and job.session_id is not None:
        db.execute(
            update(SessionModel)
            .where(SessionModel.id == job.session_id)
            .values(state=SessionState.QUEUED, progress=0.0)
        )
    if job.export_id is not None:
        db.execute(
            update(ExportModel)
            .where(ExportModel.id == job.export_id)
            .values(state=ExportState.QUEUED, progress=0.0)
        )
    return True


def _fail(db: Session, job: JobModel, code: str, message: str) -> None:
    job.state = JobState.FAILED
    job.error_code = code
    job.error_message = message
    job.finished_at = utcnow()
    if job.kind is JobKind.PROCESS and job.session_id is not None:
        db.execute(
            update(SessionModel)
            .where(SessionModel.id == job.session_id)
            .values(state=SessionState.FAILED, error_code=code, error_message=message)
        )
    if job.export_id is not None or job.kind in CLOUD_JOB_KINDS:
        job.dismissed_at = job.finished_at
    if job.export_id is not None:
        db.execute(
            update(ExportModel)
            .where(ExportModel.id == job.export_id)
            .values(
                state=ExportState.FAILED,
                error_code=code,
                error_message=message,
                finished_at=job.finished_at,
            )
        )


def _publish_target(
    events: EventPublisher,
    kind: JobKind,
    session_id: uuid.UUID | None,
    export_id: uuid.UUID | None,
) -> None:
    """Publica a entidade que o job espelha (sessão ou export). Os jobs de nuvem publicam o
    próprio `cloud.updated` pelo handler; os de uma música, também a sessão (o `storage`
    derivado muda quando o envio termina)."""
    if (kind is JobKind.PROCESS or kind in SESSION_CLOUD_JOB_KINDS) and session_id is not None:
        events.session_updated(session_id)
    elif export_id is not None:
        events.export_updated(export_id)


def _session_info(session: SessionModel) -> SessionInfo:
    return SessionInfo(
        id=session.id,
        code=session.code,
        source_url=session.source_url,
        artist=session.artist,
        title=session.title,
        duration_s=session.duration_s,
        stems=dict(session.stems or {}),
        cover_manual=session.cover_manual,
        cover_album=session.cover_album,
        cover_source=session.cover_source,
        source_audio=session.source_audio,
        bpm_status=session.bpm_status,
    )


def _seconds_since(start: datetime | None, end: datetime) -> float:
    return max((end - start).total_seconds(), 0.0) if start else 0.0
