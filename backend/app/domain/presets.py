"""Regras puras dos presets de mix (ADR 0018 e ADR 0023)."""

# Limite do nome ao criar ou editar. Nomes antigos (até 40) continuam como estão no banco.
MAX_PRESET_NAME = 24
# Tamanho da coluna (e do snapshot em `exports.preset`): os nomes de antes da 0009 cabem.
MAX_PRESET_NAME_STORED = 40

# "Na Mixagem": o Original no lugar 0 (fixo) e mais 2 escolhidos (lugares 1 e 2).
ORIGINAL_SLOT = 0
MIXING_SLOTS = 2
