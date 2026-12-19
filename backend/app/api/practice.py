import uuid

from fastapi import APIRouter, status

from app.api.deps import PracticeServiceDep
from app.api.errors import ERROR_RESPONSES
from app.schemas.practice import PracticeAttemptCreate, PracticeAttemptOut, RudimentListOut

router = APIRouter(prefix="/api/practice", tags=["practice"], responses=ERROR_RESPONSES)


@router.get("/rudiments")
def list_rudiments(service: PracticeServiceDep) -> RudimentListOut:
    return RudimentListOut(items=service.rudiments())


@router.post("/attempts", status_code=status.HTTP_201_CREATED)
def create_attempt(data: PracticeAttemptCreate, service: PracticeServiceDep) -> PracticeAttemptOut:
    return service.record(data)


@router.get("/attempts/{attempt_id}")
def get_attempt(attempt_id: uuid.UUID, service: PracticeServiceDep) -> PracticeAttemptOut:
    return service.get(attempt_id)
