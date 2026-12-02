"""Regras puras da capa (ADR 0021 e 0025): origem, capa gerada e o nº que a reproduz."""

import uuid
import zlib

from app.domain.enums import Stem

# O nº da capa gerada: escolhe o estilo e os parâmetros. O banco guarda só ele.
SEED_MIN = 1
SEED_MAX = 9999

# Os 10 estilos, na ordem do sorteio (painel Impresso, "Capas geradas").
GENERATED_STYLES: tuple[str, ...] = (
    "Espelhada",
    "Equalizador",
    "Anéis",
    "Quadros",
    "Espiral",
    "Caleidoscópio",
    "Constelação",
    "Faixas",
    "Diagonal",
    "Blocos",
)

# Cor de cada stem na capa gerada: a do tema escuro (LED aceso), igual nos dois temas, como
# no painel. O teste confere com `frontend/src/styles/tokens.css`.
STEM_LED_RGB: dict[Stem, tuple[int, int, int]] = {
    Stem.VOCALS: (0x6C, 0xB8, 0xF0),
    Stem.DRUMS: (0xE0, 0x7A, 0x4F),
    Stem.BASS: (0x3F, 0xB8, 0x96),
    Stem.OTHER: (0xC9, 0x8B, 0xD0),
}


def auto_seed(session_id: uuid.UUID) -> int:
    """Nº da capa gerada automática: sempre o mesmo para a mesma sessão."""
    return zlib.crc32(session_id.bytes) % SEED_MAX + SEED_MIN


def valid_seed(seed: int) -> bool:
    return SEED_MIN <= seed <= SEED_MAX
