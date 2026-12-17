"""Demo com carga inicial (docs/demo): a biblioteca fixa dos prints do README e do site.

`seed` carrega a carga num banco vazio (músicas prontas, ondas, trechos, mix, batidas e
repertórios, com o áudio em silêncio); `export` faz o caminho contrário, de uma biblioteca de
verdade para a carga, para trocar as músicas da demo. `demo_search_results` dá à busca do
pipeline falso os resultados da carga (a tela Adicionar dos prints).
"""

import base64
import json
import logging
import uuid
from functools import lru_cache
from pathlib import Path
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session, undefer

from app.db.models import (
    CounterModel,
    MixStateModel,
    SectionModel,
    SessionModel,
    SetlistItemModel,
    SetlistModel,
)
from app.db.types import utcnow
from app.domain.enums import STEMS, SessionState, Stem
from app.domain.errors import AppError
from app.pipeline.audio import Ffmpeg, Peaks
from app.pipeline.download import SearchResult
from app.pipeline.fake import write_silent_stems
from app.schemas.demo import (
    PEAK_LEVELS,
    DemoBeats,
    DemoFixture,
    DemoSection,
    DemoSession,
    DemoSetlist,
)
from app.schemas.mix import MixStateIn
from app.services.sessions import SESSION_CODE_COUNTER, refresh_keys
from app.storage import Storage

logger = logging.getLogger(__name__)


def load_fixture(path: Path) -> DemoFixture:
    try:
        return DemoFixture.model_validate_json(path.read_text(encoding="utf-8"))
    except OSError as exc:
        raise AppError("demo_fixture_missing", f"Carga da demo não encontrada: {path}") from exc


@lru_cache(maxsize=4)
def demo_search_results(path: Path) -> list[SearchResult]:
    """Resultados fixos da busca da carga (sem thumbs: os prints não dependem da rede)."""
    fixture = load_fixture(path)
    if fixture.search is None:
        return []
    return [
        SearchResult(
            source_url=item.source_url,
            source_title=item.source_title,
            source_channel=item.source_channel,
            duration_s=item.duration_s,
            thumbnail_url=None,
            artist=item.artist,
            title=item.title,
            kind=item.kind,
        )
        for item in fixture.search.results
    ]


def encode_peaks(peaks: list[float]) -> str:
    raw = bytes(round(min(1.0, max(0.0, value)) * PEAK_LEVELS) for value in peaks)
    return base64.b64encode(raw).decode("ascii")


def decode_peaks(data: str) -> list[float]:
    return [round(value / PEAK_LEVELS, 3) for value in base64.b64decode(data)]


class DemoService:
    def __init__(self, db: Session, storage: Storage, ffmpeg: Ffmpeg) -> None:
        self.db = db
        self.storage = storage
        self.ffmpeg = ffmpeg

    # --- carga -----------------------------------------------------------------------

    def seed(self, fixture: DemoFixture) -> int:
        """Carrega a demo num banco sem músicas. Devolve quantas músicas entraram."""
        if self.db.scalar(select(func.count()).select_from(SessionModel)):
            raise AppError(
                "demo_not_empty",
                "A demo só carrega num banco sem músicas (use um STORAGE_ROOT novo).",
            )
        by_code: dict[str, uuid.UUID] = {}
        for item in fixture.sessions:
            by_code[item.code] = self._seed_session(item)
            logger.info("Demo: %s %s – %s", item.code, item.artist, item.title)
        for setlist in fixture.setlists:
            self._seed_setlist(setlist, by_code)
        self._bump_code_counter(fixture.sessions)
        self.db.commit()
        return len(fixture.sessions)

    def _seed_session(self, item: DemoSession) -> uuid.UUID:
        session_id = uuid.uuid4()
        stems = write_silent_stems(self.storage, self.ffmpeg, session_id, item.duration_s)
        for stem in STEMS:
            peaks = Peaks(item.duration_s, decode_peaks(item.peaks[stem]))
            path = self.storage.resolve(Storage.stem_peaks(session_id, stem.value))
            path.write_text(json.dumps(peaks.to_json()), encoding="utf-8")
        session = SessionModel(
            id=session_id,
            code=item.code,
            source_url=item.source_url,
            source_title=item.source_title,
            source_channel=item.source_channel,
            cover=item.cover,
            cover_source=item.cover_source if item.cover else None,
            artist=item.artist,
            title=item.title,
            duration_s=item.duration_s,
            state=SessionState.READY,
            progress=100.0,
            stems=stems,
            metrics=item.metrics,
            created_at=item.created_at,
            updated_at=item.processed_at,
            processed_at=item.processed_at,
            last_used_at=item.last_used_at,
            pinned=item.pinned,
            bpm=item.bpm,
            bpm_status=item.bpm_status,
            beats=item.beats.model_dump() if item.beats else None,
            has_beats=(item.beats is not None) if item.bpm_status is not None else None,
            downbeat_offset=item.downbeat_offset,
        )
        refresh_keys(session)
        self.db.add(session)
        # Sem relationship no ORM: a música entra antes dos trechos e do mix (chave estrangeira).
        self.db.flush()
        for section in item.sections:
            self.db.add(
                SectionModel(
                    session_id=session_id,
                    name=section.name,
                    start_s=section.start_s,
                    end_s=section.end_s,
                    created_at=item.processed_at,
                    updated_at=item.processed_at,
                )
            )
        if item.mix is not None:
            self.db.add(
                MixStateModel(
                    session_id=session_id,
                    stems={stem.value: item.mix.stems[stem].model_dump() for stem in STEMS},
                    click=item.mix.click.model_dump(),
                    updated_at=item.last_used_at or item.processed_at,
                )
            )
        self.db.flush()
        return session_id

    def _seed_setlist(self, data: DemoSetlist, by_code: dict[str, uuid.UUID]) -> None:
        unknown = [code for code in data.codes if code not in by_code]
        if unknown:
            raise AppError(
                "demo_invalid",
                f"O repertório {data.name} cita músicas fora da carga: {', '.join(unknown)}",
            )
        setlist = SetlistModel(name=data.name)
        self.db.add(setlist)
        self.db.flush()
        for position, code in enumerate(data.codes):
            self.db.add(
                SetlistItemModel(setlist_id=setlist.id, session_id=by_code[code], position=position)
            )

    def _bump_code_counter(self, sessions: list[DemoSession]) -> None:
        """A próxima música adicionada na demo segue a numeração (ST-009...)."""
        top = max((int(item.code.removeprefix("ST-")) for item in sessions), default=0)
        counter = self.db.get(CounterModel, SESSION_CODE_COUNTER)
        if counter is None:
            self.db.add(CounterModel(name=SESSION_CODE_COUNTER, value=top))
        else:
            counter.value = max(counter.value, top)

    # --- export ----------------------------------------------------------------------

    def export(self, codes: list[str] | None = None) -> DemoFixture:
        """As músicas prontas (todas, ou as dos códigos) no formato da carga, sem o áudio."""
        query = (
            select(SessionModel)
            .where(SessionModel.state == SessionState.READY)
            .options(undefer(SessionModel.beats))
            .order_by(SessionModel.code)
        )
        if codes:
            query = query.where(SessionModel.code.in_(codes))
        sessions = list(self.db.scalars(query))
        if codes:
            missing = sorted(set(codes) - {session.code for session in sessions})
            if missing:
                raise AppError(
                    "demo_invalid", f"Músicas não encontradas ou não prontas: {', '.join(missing)}"
                )
        if not sessions:
            raise AppError("demo_invalid", "Nenhuma música pronta para exportar.")
        return DemoFixture(
            now=utcnow(),
            sessions=[self._export_session(session) for session in sessions],
            setlists=self._export_setlists({session.id: session.code for session in sessions}),
        )

    def _export_session(self, session: SessionModel) -> DemoSession:
        processed_at = session.processed_at or session.updated_at
        sections = self.db.scalars(
            select(SectionModel)
            .where(SectionModel.session_id == session.id)
            .order_by(SectionModel.start_s)
        )
        mix = self.db.get(MixStateModel, session.id)
        beats: dict[str, Any] | None = session.beats if session.has_beats else None
        return DemoSession(
            code=session.code,
            artist=session.artist,
            title=session.title,
            source_url=session.source_url,
            source_title=session.source_title,
            source_channel=session.source_channel,
            duration_s=session.duration_s or self._peaks_duration(session),
            created_at=session.created_at,
            processed_at=processed_at,
            last_used_at=session.last_used_at,
            pinned=session.pinned,
            cover=session.cover,
            cover_source=session.cover_source,
            metrics=session.metrics,
            bpm=session.bpm,
            bpm_status=session.bpm_status,
            beats=DemoBeats.model_validate(beats) if beats else None,
            downbeat_offset=session.downbeat_offset,
            peaks={stem: encode_peaks(self._read_peaks(session, stem)) for stem in STEMS},
            sections=[
                DemoSection(name=row.name, start_s=row.start_s, end_s=row.end_s) for row in sections
            ],
            mix=MixStateIn.model_validate({"stems": mix.stems, "click": mix.click or {}})
            if mix
            else None,
        )

    def _read_peaks(self, session: SessionModel, stem: Stem) -> list[float]:
        path = self.storage.resolve(Storage.stem_peaks(session.id, stem.value))
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except OSError as exc:
            raise AppError(
                "demo_invalid",
                f"{session.code}: sem as ondas do stem {stem.label} no PC (música só na nuvem?).",
            ) from exc
        return [float(value) for value in data["peaks"]]

    def _peaks_duration(self, session: SessionModel) -> float:
        path = self.storage.resolve(Storage.stem_peaks(session.id, Stem.VOCALS.value))
        return float(json.loads(path.read_text(encoding="utf-8"))["duration_s"])

    def _export_setlists(self, codes: dict[uuid.UUID, str]) -> list[DemoSetlist]:
        result: list[DemoSetlist] = []
        for setlist in self.db.scalars(select(SetlistModel).order_by(SetlistModel.created_at)):
            items = self.db.scalars(
                select(SetlistItemModel)
                .where(SetlistItemModel.setlist_id == setlist.id)
                .order_by(SetlistItemModel.position)
            )
            members = [codes[item.session_id] for item in items if item.session_id in codes]
            if members:
                result.append(DemoSetlist(name=setlist.name, codes=members))
        return result
