import uuid
from typing import Annotated

from fastapi import APIRouter, Query, status

from app.api.deps import DrumSetupServiceDep, PracticeServiceDep
from app.api.errors import ERROR_RESPONSES
from app.domain.practice.history import PracticeSummary
from app.domain.rudiments import RUDIMENTS
from app.schemas.practice import (
    AttemptBody,
    CalibrationBody,
    CalibrationOut,
    CalibrationPlanOut,
    DrumSetupIn,
    DrumSetupOut,
    PracticeAttemptListOut,
    PracticeAttemptOut,
    PracticePlanCreate,
    PracticePlanOut,
    RudimentListOut,
)

router = APIRouter(prefix="/api/practice", tags=["practice"], responses=ERROR_RESPONSES)


@router.get("/rudiments")
def list_rudiments(service: PracticeServiceDep) -> RudimentListOut:
    return RudimentListOut(items=service.rudiments())


@router.post("/plans", status_code=status.HTTP_201_CREATED, response_model_exclude_none=True)
def create_plan(data: PracticePlanCreate, service: PracticeServiceDep) -> PracticePlanOut:
    return service.plan(data)


@router.get("/calibrations/plan", response_model_exclude_none=True)
def get_calibration_plan(
    service: PracticeServiceDep,
    # O perfil da bateria que vai tocar a guia; sem ele, a rodada é a do alto-falante.
    profile: Annotated[str | None, Query(max_length=32)] = None,
) -> CalibrationPlanOut:
    return service.calibration_plan(profile)


@router.post("/calibrations", status_code=status.HTTP_201_CREATED)
def create_calibration(data: CalibrationBody, service: PracticeServiceDep) -> CalibrationOut:
    return service.calibrate(data)


@router.post("/drums/setup")
def setup_drums(data: DrumSetupIn, service: DrumSetupServiceDep) -> DrumSetupOut:
    return service.advance(data)


@router.post("/attempts", status_code=status.HTTP_201_CREATED)
def create_attempt(data: AttemptBody, service: PracticeServiceDep) -> PracticeAttemptOut:
    return service.record(data)


@router.get("/attempts")
def list_attempts(
    service: PracticeServiceDep,
    rudiment: Annotated[int | None, Query(ge=1, le=len(RUDIMENTS))] = None,
) -> PracticeAttemptListOut:
    return service.attempts(rudiment)


@router.get("/summary")
def get_summary(
    service: PracticeServiceDep,
    # Minutos da hora local do aparelho menos o UTC (-180 em Brasília): os dias são os dele.
    tz_offset: Annotated[int, Query(ge=-840, le=840)] = 0,
) -> PracticeSummary:
    return service.summary(tz_offset)


@router.get("/attempts/{attempt_id}")
def get_attempt(attempt_id: uuid.UUID, service: PracticeServiceDep) -> PracticeAttemptOut:
    return service.get(attempt_id)
