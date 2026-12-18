"""Prática de rudimentos (épico #288, ADR 0039). Por enquanto, só os 40 rudimentos como dado."""

from dataclasses import asdict

from app.domain.rudiments import RUDIMENTS
from app.schemas.practice import RudimentOut


class PracticeService:
    def rudiments(self) -> list[RudimentOut]:
        # O BPM limpo e a última tentativa de cada um entram com as tentativas (#295).
        return [RudimentOut.model_validate(asdict(r)) for r in RUDIMENTS]
