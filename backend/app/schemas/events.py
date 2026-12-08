"""Eventos do `/ws`: `{"type", "data"}`. Entram no OpenAPI como `LiveEvent` para o frontend."""

import uuid
from typing import Annotated, Literal

from pydantic import BaseModel, Field

from app.domain.enums import EventType
from app.schemas.cloud import CloudStatusOut
from app.schemas.exports import ExportOut
from app.schemas.jobs import JobOut
from app.schemas.sessions import SessionOut


class SessionUpdatedData(BaseModel):
    session: SessionOut


class SessionUpdatedEvent(BaseModel):
    type: Literal[EventType.SESSION_UPDATED]
    data: SessionUpdatedData


class SessionDeletedData(BaseModel):
    id: uuid.UUID


class SessionDeletedEvent(BaseModel):
    type: Literal[EventType.SESSION_DELETED]
    data: SessionDeletedData


class JobUpdatedData(BaseModel):
    job: JobOut


class JobUpdatedEvent(BaseModel):
    type: Literal[EventType.JOB_UPDATED]
    data: JobUpdatedData


class ExportUpdatedData(BaseModel):
    export: ExportOut


class ExportUpdatedEvent(BaseModel):
    type: Literal[EventType.EXPORT_UPDATED]
    data: ExportUpdatedData


class CloudUpdatedData(BaseModel):
    cloud: CloudStatusOut


class CloudUpdatedEvent(BaseModel):
    type: Literal[EventType.CLOUD_UPDATED]
    data: CloudUpdatedData


LiveEvent = Annotated[
    SessionUpdatedEvent
    | SessionDeletedEvent
    | JobUpdatedEvent
    | ExportUpdatedEvent
    | CloudUpdatedEvent,
    Field(discriminator="type"),
]
