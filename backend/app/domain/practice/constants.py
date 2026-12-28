"""Critérios da Prática (ADR 0039, "Critérios"), definidos uma vez e iguais em todas as telas."""

from typing import Literal

PortId = Literal["midi", "microphone"]
# Por onde a tentativa toca (ADR 0040): a bateria, por nota MIDI, ou o alto-falante do celular.
SoundOutput = Literal["drum_midi", "speaker"]
# Onde a baqueta caiu na peça: pele ou aro.
Zone = Literal["head", "rim"]

# Andamento da tela de praticar.
MIN_BPM = 40
MAX_BPM = 160
# A duração conta em compassos de 4/4.
BEATS_PER_BAR = 4
# A contagem: um compasso de clique, com o rudimento tocando junto para entrar no ritmo.
COUNT_IN_BEATS = BEATS_PER_BAR

# A rodada da calibração (ADR 0040): 12 batidas, e quantas precisam servir para a conta valer.
CALIB_TAPS = 12
CALIB_MIN_TAPS = 8
# Acima disto (ms, desvio padrão) as batidas variaram demais, e a rodada é recusada (#349).
CALIB_MAX_SPREAD_MS = 25.0
# Onde a pessoa bate: junto com o clique, na bateria, ou no espaço entre dois cliques, no microfone,
# que ouviria o clique e a batida como uma coisa só.
CalibrationTapOn = Literal["click", "gap"]
# Na bateria (#349): um clique por tempo a 80 BPM. Os 4 primeiros são só para ouvir e entrar no
# ritmo; são uns 11 s.
CALIB_CLICK_BPM = 80
CALIB_LISTEN_CLICKS = 4
# No microfone, a rodada D da prova #322: um clique a cada 2 tempos a 70 BPM, e a batida no tempo
# vazio, no meio de dois cliques; são uns 20 s.
CALIB_GAP_BPM = 70
CALIB_GAP_BEATS = 2
# Quanto antes do instante pedido uma batida ainda conta, em parte do intervalo entre os cliques. A
# faixa aceita tem meio intervalo de largura. Em cima do clique é comum adiantar: 150 ms antes a
# 225 ms depois. No espaço, 214 ms antes a 643 ms depois.
CALIB_CLICK_EARLY = 1 / 5
CALIB_GAP_EARLY = 1 / 8

# Com menos notas principais, a tentativa não tem resultado e nada é guardado.
MIN_NOTES = 8

# Limpa: pelo menos 90% das notas principais a até 25 ms (provisório, #360), pelo menos 90% dos
# acentos fortes e até 10% das outras notas fortes (#359). A porcentagem do tempo é arredondada
# antes de comparar, como no protótipo (89,6% conta como 90%); a dos acentos e a das fortes fora do
# lugar, que a tela mostra em notas, não.
ON_TIME_MS = 25.0
CLEAN_PCT = 90
STRAY_STRONG_PCT = 10
# Com a força medida (MIDI), forte é a nota de pelo menos 1,7 vez a mediana das notas sem acento da
# própria tentativa (#359). Os dados e o método estão na ADR 0039, no adendo da #359.
STRONG_RATIO = 1.7
# Com menos notas sem acento tocadas não há com o que comparar, e a força não é julgada. É o que a
# menor tentativa com resultado (MIN_NOTES) pede, entre os 40 rudimentos.
MIN_PLAIN_HITS = 4
# Pelo microfone a força é estimada, e o corte continua fixo: 5 dB acima do toque da calibração
# (`mic_force.py`). As tentativas de antes da versão 3 da análise usaram este corte também no MIDI.
STRONG_FIXED = 0.66

# Enfeite: outra batida até 60 ms antes da principal. Abaixo de 5 ms, as duas caem juntas
# (flam chapado).
GRACE_MAX_MS = 60.0
GRACE_FLAT_MS = 5.0

# O enfeite que o app toca sai 30 ms antes da principal, ou 22% da casa da grade se der menos (num
# andamento alto ele não encosta na nota anterior).
GRACE_LEAD_MS = 30.0
GRACE_LEAD_SLOT = 0.22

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

# Histórico e Seu treino (#297), como no protótipo.
# As tendências comparam as 3 primeiras tentativas com as 3 últimas. Com menos de 4 tentativas,
# o Tempo diz só se as últimas estão firmes (até ±10 ms).
TREND_ATTEMPTS = 3
TREND_MIN_ATTEMPTS = 4
# Mudança de até 1 ms na firmeza ou na diferença entre as mãos é "igual".
TREND_SAME_MS = 1.0
# A aba Notas do histórico olha as últimas 5 tentativas; uma nota "saiu fora" numa tentativa
# quando o desvio médio dela passou de 9 ms.
NOTES_ATTEMPTS = 5
NOTE_OUT_MS = REASON_NOTE_MS
# Seu treino: o mapa tem 7 semanas (de segunda a domingo, terminando na semana de hoje) e o mês
# são os últimos 30 dias.
CALENDAR_WEEKS = 7
MONTH_DAYS = 30

# Sobe quando a análise mudar o resultado de uma tentativa guardada.
# 1: a da #295, com a correção de atraso (o tempo em volta do som pelo Bluetooth, o encaixe pelos
#    acentos). Essas tentativas ficam como estão.
# 2: sem correção de atraso (#329): o horário das batidas vem pronto.
# 3: no MIDI, o acento é comparado com as outras notas da tentativa, e a limpa aceita 10% de acentos
#    fracos e 10% de fortes fora do lugar (#359).
ANALYSIS_VERSION = 3

# Limites do que chega do celular: 5 minutos a 160 BPM são 200 compassos.
MAX_BARS = 400
MAX_HITS = 20000
# O maior plano possível tem uns 16 mil sons, e uma leitura dos relógios a cada 200 ms dá 12 mil em
# 400 compassos a 40 BPM.
MAX_SOUNDS = 20000
MAX_CLOCK_READINGS = 20000
