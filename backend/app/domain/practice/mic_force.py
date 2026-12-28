"""A força estimada pelo volume que o microfone ouviu (ADR 0039, "Batida e portas de entrada")."""

# A força de um toque normal (60 de 127), o volume que a calibração mede.
TAP_FORCE = 0.47
# Quanto a força sobe por dB acima do toque: 5 dB a mais passam do corte fixo do
# forte no microfone (`STRONG_FIXED`, 0,66).
FORCE_PER_DB = 0.04


def estimated_force(level_db: float, tap_db: float) -> float:
    """A força de 0 a 1 de uma batida de `level_db`, dado o volume de um toque (`tap_db`)."""
    force = TAP_FORCE + (level_db - tap_db) * FORCE_PER_DB
    return round(min(1.0, max(0.01, force)), 2)
