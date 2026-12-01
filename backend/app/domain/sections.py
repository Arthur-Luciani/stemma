"""Regras puras dos trechos da música (ADR 0022)."""

MAX_SECTION_NAME = 40
# Trecho mais curto que isso (s) não vale como loop.
MIN_SECTION_S = 0.5
# Tolerância das comparações de tempo (1,7 - 1,2 dá 0,4999…): a mesma do app.
SECTION_EPSILON_S = 1e-6
# Folga além de `sessions.duration_s`: ela vem dos metadados do yt-dlp (em geral inteira), e o
# áudio decodificado, que o app usa como fim, pode passar dela por uma fração de segundo.
SECTION_END_SLACK_S = 1.0
# Por música: o "Ir para" e a lista ficam usáveis, e um cliente com defeito não enche o banco.
MAX_SECTIONS = 50
# Nome do trecho que a migration 0008 cria a partir do loop A–B salvo no mix.
LEGACY_LOOP_NAME = "Loop salvo"
