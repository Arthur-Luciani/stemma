"""Regras puras dos trechos da música (ADR 0022)."""

MAX_SECTION_NAME = 40
# Trecho mais curto que isso (s) não vale como loop.
MIN_SECTION_S = 0.5
# Por música: o "Ir para" e a lista ficam usáveis, e um cliente com defeito não enche o banco.
MAX_SECTIONS = 50
# Nome do trecho que a migration 0008 cria a partir do loop A–B salvo no mix.
LEGACY_LOOP_NAME = "Loop salvo"
