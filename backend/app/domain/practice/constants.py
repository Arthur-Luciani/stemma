"""Critérios da Prática (ADR 0039, "Critérios"), definidos uma vez e iguais em todas as telas."""

from typing import Literal

Entrada = Literal["midi", "microfone"]

# Andamento da tela de praticar.
MIN_BPM = 40
MAX_BPM = 160
# A duração conta em compassos de 4/4.
BEATS_PER_BAR = 4
# Com menos notas principais, a tentativa não tem resultado e nada é guardado.
MIN_NOTES = 8

# Limpa (provisório): pelo menos 90% das notas principais a até 25 ms, todos os acentos
# fortes e nenhuma nota forte fora do lugar. Como no protótipo, a porcentagem é arredondada
# antes de comparar (89,6% conta como 90%).
ON_TIME_MS = 25.0
CLEAN_PCT = 90
# Forte a partir de 0,66 na escala de 0 a 1 (84 de 127 no MIDI).
STRONG = 0.66

# Enfeite: outra batida até 60 ms antes da principal. Abaixo de 5 ms, as duas caem juntas
# (flam chapado).
GRACE_MAX_MS = 60.0
GRACE_FLAT_MS = 5.0

# Limiares dos selos e do motivo, os do protótipo aprovado.
CENTER_MS = 5.0  # Tempo: até 5 ms de média é "no clique".
FIRM_SD_MS = 10.0  # Tempo: até ±10 ms é "firme".
DRIFT_MS = 8.0  # Tempo: o fim chegou 8 ms ou mais antes (ou depois) do começo.
WORST_NOTE_MS = 8.0  # Mãos: a nota que mais escapa precisa passar de 8 ms em média.
REASON_TENDENCY_MS = 8.0  # Motivo: "ficou adiantado/atrasado X ms no geral".
REASON_NOTE_MS = 9.0  # Motivo: "a 7ª nota, o L, chega X ms adiantada".
# Rótulos das abas do resultado (#296), também do protótipo. Ficam aqui para a tela não repetir
# limiares: ela recebe o código.
LOOSE_SD_MS = 15.0  # Tempo: "batida a batida" é "ainda solto" até ±15 ms; acima, "espalhado".
ESCAPES_MS = 15.0  # Mãos: a nota é "solta" acima de 8 ms de média e "escapa" acima de 15 ms.
HANDS_SAME_MS = 6.0  # Mãos: direita e esquerda são "iguais" com menos de 6 ms de diferença.
# Dinâmica: as notas fracas são "iguais" até 8 de 127 de desvio padrão e "variam pouco" até 14.
SOFT_EVEN = 8 / 127
SOFT_SOME = 14 / 127

# Sobe quando a análise mudar o resultado de uma tentativa guardada: as batidas brutas ficam
# guardadas para recalcular.
ANALYSIS_VERSION = 1

# Limites do que chega do celular: 5 minutos a 160 BPM são 200 compassos.
MAX_BARS = 400
MAX_HITS = 20000
