"""Contrato entre o pai (`separate.py`) e o processo filho (`separate_child.py`), ADR 0031.

Sem dependências pesadas: o processo da API importa este módulo, e o filho também (o filho não
importa o `separate.py`, que puxa a fila e o banco; a API não importa o filho, que puxa o numpy).
"""

from app.domain.enums import STEMS

# Taxa da entrada e dos stems: o pai decodifica o original nela, e o filho confere.
SAMPLE_RATE = 44100
# Entradas mais curtas ganham silêncio até aqui: abaixo de 10 s o audio-separator troca o
# tamanho do segmento sozinho, um caminho que o bench não exercitou.
MIN_SECONDS = 10.0
# Maior pico aceito nos stems (cerca de -0,01 dBFS); acima disso, os 4 descem pelo mesmo ganho.
CEILING = 0.999

# Pasta temporária dentro de `work/` (apagada pelo handler no fim do job).
WORK_SUBDIR = "separation"
INPUT_WAV = "input.wav"
# Os 4 WAVs (float 32 bits) que o filho grava, com nomes fixos.
STEM_WAVS = {stem: f"{stem.value}.wav" for stem in STEMS}

# Linhas especiais. `##RESULT` sai no stdout (JSON); `##STAGE` e `##ERROR`, no stderr.
RESULT_PREFIX = "##RESULT "
STAGE_PREFIX = "##STAGE "
ERROR_PREFIX = "##ERROR "
STAGE_DOWNLOADING = "baixando o modelo"
STAGE_LOADING = "carregando o modelo"
# A barra do tqdm que vale como progresso é a que vem depois desta linha.
STAGE_SEPARATING = "separando"

# Erros que o filho reconhece (`##ERROR <código>: <detalhe>`) e o código de saída de cada um.
ERROR_MODEL_UNAVAILABLE = "model_unavailable"
ERROR_CUDA_UNAVAILABLE = "cuda_unavailable"
EXIT_MODEL_UNAVAILABLE = 3
EXIT_CUDA_UNAVAILABLE = 4
