"""Os perfis que existem e como achar o de cada bateria."""

from app.domain.practice.drums.profile import DrumProfile
from app.domain.practice.drums.td07 import Td07Profile

PROFILES: tuple[DrumProfile, ...] = (Td07Profile(),)


def profile_for_device(device_name: str) -> DrumProfile | None:
    """O perfil do aparelho conectado. `None`: bateria sem perfil, que por ora não toca o clique nem
    o rudimento (em aberto na ADR 0040)."""
    return next((p for p in PROFILES if p.matches(device_name)), None)


def profile_by_id(profile_id: str) -> DrumProfile | None:
    """O perfil citado num plano ou numa tentativa guardada."""
    return next((p for p in PROFILES if p.id == profile_id), None)
