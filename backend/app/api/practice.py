from fastapi import APIRouter

from app.api.deps import PracticeServiceDep
from app.api.errors import ERROR_RESPONSES
from app.schemas.practice import RudimentListOut

router = APIRouter(prefix="/api/practice", tags=["practice"], responses=ERROR_RESPONSES)


@router.get("/rudiments")
def list_rudiments(service: PracticeServiceDep) -> RudimentListOut:
    return RudimentListOut(items=service.rudiments())
