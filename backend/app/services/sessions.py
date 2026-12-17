"""Regras de negócio das sessões: rascunho, listagem, identidade e exclusão."""

import logging
import shutil
import uuid
from datetime import timedelta
from typing import Any

from sqlalchemy import ColumnElement, delete, func, or_, select, update
from sqlalchemy.orm import Session

from app.db.engine import TEXT_COLLATION
from app.db.models import (
    CounterModel,
    ExportModel,
    JobModel,
    MixStateModel,
    SectionModel,
    SessionEventModel,
    SessionModel,
    SetlistItemModel,
    SetlistModel,
)
from app.db.types import utcnow
from app.domain.cloud import LAST_USED_RENEW_S, CloudState
from app.domain.enums import (
    ACTIVE_JOB_STATES,
    CLOUD_JOB_KINDS,
    JobKind,
    SessionSort,
    SessionState,
)
from app.domain.errors import ConflictError, session_not_found, setlist_not_found
from app.domain.text import normalize_artist, search_tokens
from app.pipeline.queue import JobRunner
from app.schemas.sessions import SessionCreate, SessionPatch, SessionSourceReplace
from app.services.cloud import (
    cancel_session_cloud_jobs,
    enqueue_cloud_job,
    enqueue_evict,
    enqueue_fetch,
    get_account,
    has_orphans,
    needs_fetch,
)
from app.services.events import EventPublisher
from app.storage import Storage

logger = logging.getLogger(__name__)

SESSION_CODE_COUNTER = "session_code"
TRASH_DIR = ".trash"
# Quanto excluir espera o envio à nuvem da música parar (ele confere o cancelamento entre
# pedaços de 8 MiB).
CLOUD_STOP_TIMEOUT_S = 10.0


def format_session_code(value: int) -> str:
    return f"ST-{value:03d}"


class SessionService:
    def __init__(
        self,
        db: Session,
        storage: Storage,
        events: EventPublisher,
        runner: JobRunner | None = None,
    ) -> None:
        self.db = db
        self.storage = storage
        self.events = events
        # Para interromper o envio à nuvem em andamento ao excluir a música (#174).
        self.runner = runner

    # --- leitura -----------------------------------------------------------

    def get(self, session_id: uuid.UUID) -> SessionModel:
        session = self.db.get(SessionModel, session_id)
        if session is None:
            raise session_not_found()
        return session

    def list(
        self,
        *,
        q: str | None = None,
        artist: str | None = None,
        setlist: uuid.UUID | None = None,
        states: list[SessionState] | None = None,
        sort: SessionSort = SessionSort.NEWEST,
        limit: int = 30,
        offset: int = 0,
    ) -> tuple[list[SessionModel], int, dict[SessionState, int], dict[uuid.UUID, int] | None]:
        """Uma página de sessões, o total filtrado, as contagens por estado (sem o filtro de
        estado) e, num repertório, o nº de cada uma na ordem do show (1, 2, 3…)."""
        search = [SessionModel.search_key.contains(t) for t in search_tokens(q).split()]
        # Artista pela forma normalizada, a mesma do autocomplete ("Queen Official" = "queen").
        # Um nome que vira chave vazia ("VEVO") acha as sessões com chave vazia, não todas.
        if artist and artist.strip():
            search.append(SessionModel.artist_key == normalize_artist(artist))
        show_order: dict[uuid.UUID, int] | None = None
        if setlist is not None:
            if self.db.get(SetlistModel, setlist) is None:
                raise setlist_not_found()
            ordered = self.db.scalars(
                select(SetlistItemModel.session_id)
                .where(SetlistItemModel.setlist_id == setlist)
                .order_by(SetlistItemModel.position)
            ).all()
            show_order = {session_id: n for n, session_id in enumerate(ordered, start=1)}
            search.append(
                SessionModel.id.in_(
                    select(SetlistItemModel.session_id).where(
                        SetlistItemModel.setlist_id == setlist
                    )
                )
            )
        filters = [*search, SessionModel.state.in_(states)] if states else search

        count_rows = self.db.execute(
            select(SessionModel.state, func.count()).where(*search).group_by(SessionModel.state)
        ).all()
        counts = dict.fromkeys(SessionState, 0)
        counts.update({state: n for state, n in count_rows})

        total = self.db.scalar(select(func.count()).select_from(SessionModel).where(*filters))
        query = select(SessionModel).where(*filters)
        if sort == SessionSort.SHOW and setlist is not None:
            query = query.join(
                SetlistItemModel,
                (SetlistItemModel.session_id == SessionModel.id)
                & (SetlistItemModel.setlist_id == setlist),
            ).order_by(SetlistItemModel.position)
        else:
            query = query.order_by(*_order_by(sort))
        items = self.db.scalars(
            query.order_by(SessionModel.created_at.desc(), SessionModel.id)
            .limit(limit)
            .offset(offset)
        ).all()
        return list(items), total or 0, counts, show_order

    # --- escrita -----------------------------------------------------------

    def create_draft(self, data: SessionCreate) -> SessionModel:
        code = format_session_code(self._next_counter(SESSION_CODE_COUNTER))
        session = SessionModel(
            code=code,
            source_url=str(data.source_url),
            source_title=data.source_title,
            source_channel=data.source_channel,
            thumbnail_url=str(data.thumbnail_url) if data.thumbnail_url else None,
            duration_s=data.duration_s,
            artist=data.artist,
            title=data.title,
            state=SessionState.DRAFT,
        )
        refresh_keys(session)
        self.db.add(session)
        self.db.flush()
        self.log_event(session.id, "created", {"code": code})
        self.db.commit()
        logger.info("Sessão %s criada (%s)", code, session.id)
        self.events.session_updated(session.id)
        return session

    def update(self, session_id: uuid.UUID, patch: SessionPatch) -> SessionModel:
        """Identidade (artista e título) e "Manter no PC" (`pinned`)."""
        session = self.get(session_id)
        pinned_changed = patch.pinned is not None and patch.pinned != session.pinned
        if patch.pinned is not None:
            session.pinned = patch.pinned
        before = {"artist": session.artist, "title": session.title}
        if patch.artist is not None:
            session.artist = patch.artist
        if patch.title is not None:
            session.title = patch.title
        after = {"artist": session.artist, "title": session.title}
        if after != before:
            refresh_keys(session)
            # Nome novo, busca nova (#233): o Trocar capa rebusca o álbum. A capa já escolhida
            # (inclusive a manual) fica como está.
            session.cover_album = None
            self.log_event(session.id, "identity_updated", {"before": before, "after": after})
        self.db.commit()
        if pinned_changed:
            self._after_pin(session)
        if after != before or pinned_changed:
            self.events.session_updated(session.id)
        return session

    def _after_pin(self, session: SessionModel) -> None:
        """Fixar traz de volta o que saiu do PC; soltar devolve a música ao orçamento."""
        queued = enqueue_fetch(self.db, session.id) if session.pinned else enqueue_evict(self.db)
        if queued:
            self.db.commit()
            if self.runner is not None:
                self.runner.wake()

    def open(self, session_id: uuid.UUID) -> SessionModel:
        """Abrir o mixer (#175): renova o `last_used_at` e, se a música só está na nuvem, põe o
        `cloud_fetch` na fila (prioridade alta: alguém espera para tocar). Sem conta conectada
        não há de onde baixar: 409, com o que fazer."""
        session = self.get(session_id)
        self.touch_used(session_id)
        if needs_fetch(self.db, session_id):
            if get_account(self.db).state is not CloudState.CONNECTED:
                raise ConflictError(
                    "cloud_not_connected",
                    "Esta música está só no Google Drive e a conta não está conectada. "
                    "Conecte a conta de novo para abri-la.",
                )
            if enqueue_fetch(self.db, session_id):
                self.db.commit()
                if self.runner is not None:
                    self.runner.wake()
                self.events.session_updated(session_id)
        self.db.expire(session)
        return session

    def touch_used(self, session_id: uuid.UUID, *, min_age_s: float = 0.0) -> None:
        """Marca a música como usada agora. Não mexe em `updated_at`: não é mudança de
        biblioteca (agendaria um backup do banco a cada música tocada)."""
        now = utcnow()
        cutoff = now - timedelta(seconds=min_age_s)
        self.db.execute(
            update(SessionModel)
            .where(
                SessionModel.id == session_id,
                or_(SessionModel.last_used_at.is_(None), SessionModel.last_used_at < cutoff),
            )
            .values(last_used_at=now, updated_at=SessionModel.updated_at)
        )
        self.db.commit()

    def touch_if_stale(self, session: SessionModel) -> None:
        """`/stems/*` (#175): renova o `last_used_at` no máximo a cada `LAST_USED_RENEW_S`. A
        conferência é em memória (a sessão já foi lida): requisição dentro do intervalo não
        escreve."""
        last = session.last_used_at
        if last is None or (utcnow() - last).total_seconds() >= LAST_USED_RENEW_S:
            self.touch_used(session.id, min_age_s=LAST_USED_RENEW_S)

    def replace_source(self, session: SessionModel, data: SessionSourceReplace) -> tuple[str, ...]:
        """Troca o vídeo e a identidade da sessão (#82), sem commit: quem chama põe na fila no
        mesmo commit. O que era do vídeo antigo sai (capa, trechos, mix e exports). Devolve os
        caminhos relativos a apagar do disco depois do commit. O original guardado (#153) é
        zerado aqui, e quem chama apaga o arquivo antes de pôr na fila."""
        before = {
            "source_url": session.source_url,
            "artist": session.artist,
            "title": session.title,
        }
        session.source_url = str(data.source_url)
        session.source_title = data.source_title
        session.source_channel = data.source_channel
        session.thumbnail_url = str(data.thumbnail_url) if data.thumbnail_url else None
        session.duration_s = data.duration_s
        session.artist = data.artist
        session.title = data.title
        session.cover = None
        session.cover_source = None
        session.cover_manual = False
        session.cover_seed = None
        session.cover_album = None
        session.stems = None
        session.metrics = None
        # O original guardado (#153) é do vídeo antigo: o job baixa o novo.
        session.source_audio = None
        refresh_keys(session)
        for model in (SectionModel, MixStateModel, ExportModel):
            self.db.execute(delete(model).where(model.session_id == session.id))
        after = {"source_url": session.source_url, "artist": session.artist, "title": session.title}
        self.log_event(session.id, "source_replaced", {"before": before, "after": after})
        return (
            Storage.cover_panel(session.id),
            Storage.cover_auto(session.id),
            Storage.cover_upload(session.id),
            Storage.exports_dir(session.id),
        )

    def remove_files(self, rels: tuple[str, ...]) -> None:
        """Apaga arquivos ou pastas da sessão; o que não sair fica no log (não falha)."""
        for rel in rels:
            path = self.storage.resolve(rel)
            if path.is_dir():
                shutil.rmtree(path, ignore_errors=True)
            else:
                path.unlink(missing_ok=True)
            if path.exists():
                logger.warning("Não deu para apagar %s", path)

    def delete(self, session_id: uuid.UUID) -> None:
        """Exclui a sessão, suas linhas dependentes (cascade) e a pasta no disco.

        A pasta é movida para a lixeira antes do commit: se o commit falhar ela volta,
        e só é apagada de vez depois que o banco confirmou a exclusão.

        Na nuvem (#174): o envio em andamento da música é cancelado antes de tudo (antes do
        `SET NULL` e de mover a pasta, que o Windows recusa com o arquivo aberto), e as linhas
        de `cloud_files` que ficam órfãs põem um `cloud_trash` na fila na mesma transação da
        exclusão (vale sem internet: o job espera ela voltar).
        """
        session = self.get(session_id)
        if self.has_active_job(session_id):
            raise ConflictError(
                "session_busy",
                "Esta sessão está sendo processada. Cancele o processamento antes de excluir.",
            )
        self._stop_cloud_jobs(session_id)

        folder = self.storage.resolve(self.storage.session_dir(session_id))
        trash = self.storage.resolve(f"{TRASH_DIR}/{session_id}")
        moved = False
        if folder.exists():
            trash.parent.mkdir(parents=True, exist_ok=True)
            if trash.exists():
                shutil.rmtree(trash)
            try:
                folder.rename(trash)
            except OSError as exc:
                raise ConflictError(
                    "session_files_in_use",
                    "Não foi possível remover os arquivos da sessão (estão em uso). Tente de novo.",
                ) from exc
            moved = True

        try:
            self.db.delete(session)
            self.db.flush()
            if has_orphans(self.db):
                enqueue_cloud_job(self.db, JobKind.CLOUD_TRASH)
            self.db.commit()
        except Exception:
            self.db.rollback()
            if moved:
                try:
                    trash.rename(folder)
                except OSError:
                    # Não mascara o erro original do banco; os arquivos ficam na lixeira.
                    logger.exception(
                        "Não deu para devolver os arquivos da sessão %s de %s", session.code, trash
                    )
            raise

        if self.runner is not None:
            self.runner.wake()
        if moved:
            shutil.rmtree(trash, ignore_errors=True)
            if trash.exists():
                logger.warning("Sobrou lixo da sessão %s em %s", session.code, trash)
        logger.info("Sessão %s excluída", session.code)
        self.events.session_deleted(session_id)

    def _stop_cloud_jobs(self, session_id: uuid.UUID) -> None:
        """Cancela o envio da música para a nuvem e espera ele soltar os arquivos."""
        cancelled = cancel_session_cloud_jobs(self.db, session_id)
        if not cancelled:
            return
        self.db.commit()
        if self.runner is not None:
            for job_id in cancelled:
                self.runner.cancel(job_id)
            if not self.runner.wait_stopped(cancelled, CLOUD_STOP_TIMEOUT_S):
                logger.warning("O envio da sessão %s demorou a parar", session_id)

    # --- auxiliares (também usados pelo JobService) ------------------------

    def has_active_job(self, session_id: uuid.UUID) -> bool:
        """Processamento ou export ativo. O envio para a nuvem não conta: ele para sozinho
        quando a música muda ou sai (#174)."""
        return (
            self.db.scalar(
                select(JobModel.id)
                .where(
                    JobModel.session_id == session_id,
                    JobModel.state.in_(ACTIVE_JOB_STATES),
                    JobModel.kind.not_in(CLOUD_JOB_KINDS),
                )
                .limit(1)
            )
            is not None
        )

    def _next_counter(self, name: str) -> int:
        value = self.db.scalar(
            update(CounterModel)
            .where(CounterModel.name == name)
            .values(value=CounterModel.value + 1)
            .returning(CounterModel.value)
        )
        if value is None:
            # A baseline semeia o contador; isto é só uma rede de segurança.
            self.db.add(CounterModel(name=name, value=1))
            self.db.flush()
            value = 1
        return value

    def log_event(self, session_id: uuid.UUID, type_: str, payload: dict[str, Any]) -> None:
        self.db.add(SessionEventModel(session_id=session_id, type=type_, payload=payload))


def refresh_keys(session: SessionModel) -> None:
    """Chaves de filtro e busca (artista sem caixa, tokens) a partir da identidade."""
    session.artist_key = normalize_artist(session.artist)
    session.search_key = search_tokens(
        " ".join(
            part
            for part in (
                session.code,
                session.artist,
                session.title,
                session.source_title,
                session.source_channel,
            )
            if part
        )
    )


def _order_by(sort: SessionSort) -> list[ColumnElement[Any]]:
    match sort:
        # Ordem do show fora de um repertório: a de sempre.
        case SessionSort.NEWEST | SessionSort.SHOW:
            return [SessionModel.created_at.desc()]
        case SessionSort.OLDEST:
            return [SessionModel.created_at.asc()]
        case SessionSort.TITLE:
            return [SessionModel.title.collate(TEXT_COLLATION).asc()]
        case SessionSort.ARTIST:
            return [
                SessionModel.artist.collate(TEXT_COLLATION).asc(),
                SessionModel.title.collate(TEXT_COLLATION).asc(),
            ]
        case SessionSort.LONGEST:
            return [SessionModel.duration_s.desc().nulls_last()]
        case SessionSort.SHORTEST:
            return [SessionModel.duration_s.asc().nulls_last()]
