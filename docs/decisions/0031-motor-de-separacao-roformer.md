# 0031: Motor de separação BS-RoFormer SW (audio-separator) e PyTorch cu126

- **Status:** aceita (2026-12-08): decisão de produto fechada na issue [#40](https://github.com/Arthur-Luciani/stemma/issues/40), com o benchmark local na GTX 1650. A **migração** segue o desenho abaixo. Os pontos marcados **(validar)** dependem do [roteiro no PC](#roteiro-de-validação-no-pc-gtx-1650) e podem mudar um detalhe de implementação, mas não a escolha do motor. A #40 fecha quando uma release com o motor novo for instalada e atualizada pelo app, com a separação rodando na GPU.
- Muda a [0008](0008-python-e-deps.md) (grupo `pipeline`, torch cu118 2.7.1) e a seção **Demucs** da [0010](0010-pipeline-de-audio.md).
- Mantém a [0004](0004-pipeline-via-subprocess.md) (separação como subprocess) e complementa a [0014](0014-instalador-e-conta-do-sistema.md) (instalador, LocalSystem, pastas protegidas, estimativa de espaço) e a [0015](0015-atualizar-pelo-app.md) (atualização pelo app).

## Contexto

O grupo `pipeline` está preso em **torch/torchaudio 2.7.1 + cu118** (a última série com builds cu118) e no **Demucs 4.0.1** (`htdemucs`), cujo repositório oficial está praticamente parado. A [0008](0008-python-e-deps.md) já previa que sair do 2.7.x exigiria cu126+ e uma ADR nova. A #40 pediu para investigar subir o torch, manter ou trocar o Demucs, avaliar o `audio-separator` com modelos RoFormer e medir antes e depois.

A comparação foi feita com o [`scripts/sep-bench`](../../scripts/sep-bench/README.md), num ambiente próprio, fora do serviço: `audio-separator[cpu]==0.49.1` + `audioread`, torch **2.14.1+cu126**, Python 3.12.

### Resultados (PC de referência: GTX 1650 4 GB, driver 572.16)

**Bateria por peça, 20 faixas (SDR em dB; maior é melhor).** A bateria é o stem que mais importa para o uso do Stemma.

| Peça | `htdemucs` (atual) | BS-RoFormer SW | Ganho |
|---|---:|---:|---:|
| Bumbo | 11,64 | **14,15** | +2,51 |
| Caixa | 5,13 | **7,47** | +2,34 |
| Tons | 3,41 | **5,16** | +1,75 |
| Chimbal | 3,30 | **4,53** | +1,23 |
| Crash | 3,59 | **4,43** | +0,84 |
| Ride | 1,11 | **2,86** | +1,75 |

**Os 4 stems do app, 20 faixas (receita `3-roformer-sw`):** voz **11,73**, bateria **11,28**, baixo **7,92**, outros **6,71** (média **9,41 dB**). Perda na soma: **−32,3 dB**, abaixo do que se percebe no preset "Original" (de −30 dB para baixo ninguém nota; ver o README do bench).

**Tempo e VRAM, numa faixa (*Genesis – Mama*):**

| | `htdemucs` | BS-RoFormer SW |
|---|---:|---:|
| Tempo de separação | 13 s | **57 s** (~4,4×) |
| Pico de VRAM | 551 MB | **1475 MB** |
| Perda na soma | — | −22,3 dB |

**Camada 2 (pós-processamento), descartada:**
- *dereverb* degradou muito a bateria (0,80 dB);
- *repasse* (separar de novo um stem) e *ensemble* (média de modelos) não trouxeram ganho prático que pagasse o custo em tempo e VRAM.

## Decisão

**Trocar o `htdemucs` pelo `BS-Roformer-SW.ckpt` puro, rodado pelo `audio-separator`, com torch cu126.** Um modelo só, sem pós-processamento.

- **Por quê:** o ganho de qualidade é grande e consistente justamente na bateria, em todas as peças. O custo é tempo (~4,4× mais lento, cerca de 1 min por música na GTX 1650) e VRAM (1,5 GB, que cabe nos 4 GB com folga; a fila já roda um job de GPU por vez, ADR [0009](0009-workers-em-threads-e-eventos.md)). Para um app pessoal em que cada música é separada uma vez, o tempo extra é aceitável.
- **Contrato do app continua em 4 stems** (`vocals`, `drums`, `bass`, `other`). O SW gera 6 (`vocals`, `drums`, `bass`, `guitar`, `piano`, `other`). Por enquanto, **guitarra + piano + outros são somados em `other`**. A porta para 6 stems fica aberta (ver [Consequências](#consequências)).
- **Saem do grupo `pipeline`:** `demucs` e `torchaudio`. **Entram:** `audio-separator[cpu]==0.49.1`, `audioread` e o torch no índice cu126.
- **O torch sobe para cu126** e para de ser preso pela série cu118. O Python continua 3.12: a 0008 não muda nesse ponto, e o bench rodou em 3.12.

### Alternativas descartadas

- **Manter `htdemucs` + cu118:** a bateria fica pior em todas as peças, e o torch fica preso para sempre numa série sem correções.
- **`htdemucs` num torch novo (ou num fork mantido do Demucs):** resolve o torch, mas não a qualidade da bateria. O `htdemucs_ft` (receita 2) custa ~4× o tempo do `htdemucs`, a mesma ordem do SW, e continua num projeto parado.
- **Receitas com um modelo de voz antes (4, 5 e 6 do bench):** dois modelos por música, então mais tempo e mais VRAM na GTX 1650. A decisão de produto ficou com o SW puro: um modelo, uma passada.
- **Camada 2:** ver os resultados acima.
- **6 stems já:** mudaria mixer, presets ([0018](0018-presets-editaveis.md), [0023](0023-presets-na-mixagem-e-solo.md)), peaks, export, layout das telas e o domínio (`STEMS`). Fica para uma issue própria.

## Desenho técnico da migração

Nada disto está implementado nesta ADR: é o plano das issues de execução (ver o PR que a introduz).

### 1. Dependências (`backend/pyproject.toml`)

```toml
pipeline = [
    "torch==2.14.1",                 # cu126 (índice abaixo); subir de propósito, com ADR se mudar a série CUDA
    "audio-separator[cpu]==0.49.1",  # o extra só escolhe o onnxruntime de CPU; a GPU vem do torch
    "audioread",                     # o audio-separator importa, mas não declara
    "soundfile>=0.12",
    "numpy>=2",                      # usado direto pelo processo filho (soma dos stems)
]

[tool.uv.sources]
torch = { index = "pytorch-cu126" }

[[tool.uv.index]]
name = "pytorch-cu126"
url = "https://download.pytorch.org/whl/cu126"
explicit = true
```

- **`torch` fixo numa versão exata**, como a 0008 fazia com o 2.7.1: o `uv.lock` já fixa, mas o pin no `pyproject` deixa a troca explícita num diff. A versão validada é a **2.14.1+cu126**.
- **`torchaudio` sai.** Nenhum módulo do backend o importa (só o `demucs` usava), e o `audio-separator` 0.49.1 não depende dele (`Requires-Dist` sem `torchaudio`). Conferido com `grep` em `backend/` e no wheel do `audio-separator`.
- **`demucs` sai.** O `audio-separator` traz a própria implementação dos modelos Demucs, então um eventual retorno ao `htdemucs` (comparação, fallback) não precisa do pacote.
- `[tool.uv] environments` continua restrito a Windows e Linux. No Linux, o torch cu126 puxa os `nvidia-*` como o cu118 já puxava; o CI continua **sem** o grupo `pipeline`.
- **(validar)** O `audio-separator` pede `diffq-fixed` no Windows e `onnx-weekly`/`onnx2torch-py313`. O `uv lock` tem de achar **wheels** para `win_amd64`/cp312 de tudo: um sdist com extensão C exigiria compilador no PC e quebraria o `uv sync --frozen --offline` do instalador. O bench instalou no PC, o que é um bom sinal, mas a conferência é no lock.
- **Grupo `dev` ganha `numpy>=2` e `soundfile>=0.12`** (leves, com wheels para Linux), para o CI testar de verdade a soma, o teto e o padding do processo filho. O `audio-separator` e o torch continuam fora do CI.
- **mypy:** `audio_separator.*` entra no `[[tool.mypy.overrides]]` com `ignore_missing_imports`, como o `yt_dlp`. O processo filho só importa o `audio_separator` **dentro da função que carrega o modelo**, e o processo da API nunca importa o filho nem o torch ([0010](0010-pipeline-de-audio.md)).
- Atualizar o `CLAUDE.md` (comandos e cuidados: "torch cu118/demucs" → "torch cu126/audio-separator") e o README (créditos: Demucs → audio-separator + BS-RoFormer SW).

### 2. Separação (`backend/app/pipeline/separate.py`)

A separação continua **subprocess** ([0004](0004-pipeline-via-subprocess.md)): VRAM liberada ao fim de cada job, cancelamento matando a árvore do processo e timeout. Muda o que roda dentro dele.

**Processo filho próprio** (`python -m app.pipeline.separate_child`), e não a CLI `audio-separator`:
- a CLI só grava arquivos com o nome que ela escolhe e normaliza e quantiza cada stem em **int16** ao gravar (caminho `pydub`, o padrão). Somar guitarra + piano + outros a partir de três int16 normalizados cada um por si dá um `other` que pode passar de 0 dBFS;
- o filho usa `Separator.separate_numpy()` (existe na 0.49.1): **float32 do começo ao fim**, sem arquivos intermediários, e com controle sobre a soma, os nomes e a escolha do dispositivo.

**Fluxo:**
1. **Pai (`separate.py`):** decodifica o original (`source/source.<ext>`, #153) com o ffmpeg para `work/separation/input.wav`, em **PCM float 32 bits, 44,1 kHz, estéreo** (`pcm_f32le`). Isso normaliza a entrada (WebM, M4A, MP4 com vídeo) e é o mesmo ffmpeg configurado no `config`. Tudo fica em `work/`, que o handler já apaga no fim do job.
2. **Filho** (`separate_child`), com `SEPARATION_MODEL`, `SEPARATION_MODELS_DIR`, overlap e dispositivo vindos da linha de comando (nada lido do `.env` dentro do filho):
   - `Separator(model_file_dir=…, normalization_threshold=1.0, sample_rate=44100, mdxc_params={…padrões do pacote, "overlap": 8})` + `load_model("BS-Roformer-SW.ckpt")`;
   - `normalization_threshold=1.0`: o `audio-separator` só reduz um stem que passa de 0 dBFS (o padrão, 0,9, reduziria bem antes e estragaria a soma). É o valor usado no bench;
   - **overlap 8**: o padrão do modelo (`num_overlap` do YAML ou 8 do `audio-separator`). Vira `SEPARATION_OVERLAP` no `config`, com padrão 8;
   - `separate_numpy(audio, 44100)` devolve os 6 stems;
   - **soma em float32:** `other = other + guitar + piano`;
   - **teto comum, sem clipping:** se o maior pico absoluto entre os 4 stems finais passar de **0,999** (cerca de −0,01 dBFS), os **4** são multiplicados pelo mesmo ganho `0,999 / pico`, e o filho loga o ganho aplicado. Um ganho só mantém a proporção entre os stems (o preset "Original" continua sendo o original, só um pouco mais baixo) e garante que o encoder Opus da #167 nunca recebe amostra fora de ±1. Na prática quase nunca dispara: o original já vem abaixo de 0 dBFS, e só a soma de três stems com fase parecida passa disso;
   - grava `vocals.wav`, `drums.wav`, `bass.wav` e `other.wav` em `work/separation/`, em `FLOAT` (soundfile), com nomes fixos. Guitarra e piano não são gravados agora;
   - imprime no fim uma linha de resultado `##RESULT {"device": "cuda", "gain": 1.0, "seconds": 57.1}` (JSON), que o pai lê.
3. **Pai:** confere os 4 WAVs, lê o dispositivo usado e devolve `Separation(stems, device)`. Daqui para a frente nada muda no handler: `encode_stem` (Opus 160k), `compute_peaks` (que passa a ver o mesmo WAV com o ganho já aplicado) e as métricas no original.

**Áudios curtos (< 10 s):** o `audio-separator` liga sozinho o `override_model_segment_size` abaixo de 10 s, um caminho que o bench não exercitou. Para não depender dele, **o filho completa a entrada com silêncio até 10 s e corta as saídas de volta para o comprimento original**. O custo é nulo numa música (nunca dispara) e o caminho testado é sempre o mesmo. **(validar:** WAV sintético de 5 s e de 1 s, como na F0.)

**Dispositivo e fallback** (o `audio-separator` não recebe o dispositivo: usa CUDA sempre que `torch.cuda.is_available()`):
- `SEPARATION_DEVICE=auto|cuda|cpu` (substitui o `DEMUCS_DEVICE`, mesmo padrão `auto`);
- na tentativa **cpu**, o pai passa `CUDA_VISIBLE_DEVICES=""` só no ambiente do filho, para o torch não enxergar a GPU;
- na tentativa **cuda**, se o `Separator` cair em CPU (o `torch_device` dele não é CUDA), o filho **sai com erro** em vez de separar na CPU em silêncio. A mensagem diz por quê: `torch.cuda.is_available()` falso, e, quando o torch avisa, "driver da NVIDIA antigo demais";
- com `auto`, o pai repete na CPU **só** se o erro parecer de GPU (a lista de `is_cuda_error`, mais "driver" e "too old"). É o comportamento da [0010](0010-pipeline-de-audio.md) para o Demucs;
- o dispositivo usado continua no log (`Sessão … separada na cuda|cpu`).

**Erros (`AppError`, mensagens em PT-BR):**

| Código | Quando | Mensagem ao usuário |
|---|---|---|
| `separator_missing` (era `demucs_missing`) | `No module named 'audio_separator'` (ou `torch`) | "O separador de stems não está instalado (rode `uv sync --all-groups`)." |
| `separation_model_unavailable` | modelo ausente e o download falhou (rede, checksum) | "Não consegui baixar o modelo de separação. Confira a internet e tente de novo." |
| `separation_gpu_failed` | só `cuda` configurado e o erro é de GPU (CUDA, memória, driver) | "A GPU falhou ao separar (driver da NVIDIA ou memória de vídeo). Veja o log." |
| `separation_timeout` | timeout (sem mudança) | "A separação demorou demais e foi interrompida." |
| `separation_failed` | qualquer outro erro, ou um stem faltando | "A separação dos stems falhou." |

O stderr (os últimos trechos) vai para o log, como hoje.

**Progresso:** o `audio-separator` mostra uma barra do `tqdm` sobre os blocos (`chunks`) do áudio, uma por modelo. O parser de percentual atual (`\d{1,3}%|`) serve sem mudança; sai a conta de bags e shifts (`_BAG_SIZES`, `shifts`), já que é um modelo só e uma passada. O download do modelo, quando acontece durante o job, não tem barra útil: o progresso fica em 0% e o filho escreve `##STAGE baixando o modelo` no log. **(validar:** que a barra do `tqdm` sai no stderr quando o filho roda sem terminal, como saía no Demucs.)

**Config (`backend/app/config.py`):**

| Antes | Depois |
|---|---|
| `SEPARATION_MODEL=htdemucs` | `SEPARATION_MODEL=BS-Roformer-SW.ckpt` |
| `DEMUCS_DEVICE` | `SEPARATION_DEVICE` (`auto`) |
| `DEMUCS_SEGMENT`, `DEMUCS_SHIFTS` | saem (não se aplicam ao RoFormer) |
| `DEMUCS_OVERLAP=0.25` | `SEPARATION_OVERLAP=8` (inteiro ≥ 1) |
| `TORCH_HOME` (`<STORAGE_ROOT>/cache/torch`) | continua, só no ambiente do filho |
| — | `SEPARATION_MODELS_DIR` (padrão `<STORAGE_ROOT>/cache/models`) |
| `SEPARATION_TIMEOUT_S=1800` | continua para a GPU; **(validar)** medir uma música de 5 min na CPU e, se passar de 1800 s, criar `SEPARATION_CPU_TIMEOUT_S` |

O `Settings` ignora variáveis desconhecidas (`extra="ignore"`), então um `.env` antigo com `DEMUCS_*` não quebra o serviço. O instalador não grava essas chaves hoje.

**Nomes no código:** `DemucsSettings`/`DemucsSeparator`/`DemucsProgress` viram `SeparatorSettings`/`RoformerSeparator`/`SeparationProgress`; `DEMUCS_SHARE` (handlers, fake) vira `SEPARATION_SHARE`, o nome que o frontend já usa ([0026](0026-o-som-e-led.md)). A pasta temporária `work/demucs/` vira `work/separation/`.

**Testes (CI, sem GPU e sem o grupo `pipeline`):**
- **Lógica do filho, em processo:** soma, teto comum, padding e corte ficam em funções puras sobre arrays do numpy, testadas direto (`test_separate_child.py`): o teto só dispara acima de 0,999 e aplica o mesmo ganho nos 4; a soma de `other` é exata; 1 s de entrada sai com 1 s;
- **Fronteira do subprocess:** `test_separate.py` troca o `demucs` falso por um **`audio_separator` falso** no `PYTHONPATH` (o mesmo truque de hoje). Ele devolve 6 stems sintéticos, imprime barras do `tqdm` e falha conforme o ambiente. O filho real roda contra ele;
- casos: comando montado (modelo, overlap, pasta do modelo), progresso lido do `tqdm`, `auto` cai para CPU só em erro de GPU (e o filho da CPU recebe `CUDA_VISIBLE_DEVICES=""`), CUDA pedida e `torch_device` em CPU vira erro, cancelamento mata o filho, timeout, módulo ausente → `separator_missing`, os 4 WAVs com os nomes certos;
- `pipeline_fakes.py` e o pipeline falso (`STEMMA_FAKE_PIPELINE`) só mudam de nome de pasta e constante.

### 3. Modelo: onde fica, tamanho e quando baixa

- **Arquivos:** `BS-Roformer-SW.ckpt` (**699 412 152 bytes, ~667 MiB**) e `BS-Roformer-SW.yaml` (4,6 KB), mais o `download_checks.json` que o `audio-separator` baixa na primeira carga. A origem é o espelho do próprio `audio-separator` (`github.com/nomadkaraoke/python-audio-separator/releases/download/model-configs/`), com o repositório do UVR como alternativa. O SHA256 do `.ckpt` está fixado no pacote (`model-checksums.json`: `24e7d35e…916e`).
- **Pasta:** `SEPARATION_MODELS_DIR`, padrão **`<STORAGE_ROOT>\cache\models`** (em produção, `D:\stemma-data\cache\models`).
  - Fica na **pasta de dados**, e não em `<raiz>\releases\…`: sobrevive às atualizações e ao rollback e não é baixado de novo a cada release.
  - A pasta de dados já é protegida pela [0014](0014-instalador-e-conta-do-sistema.md) (só SYSTEM e Administradores alteram), que já previa "carrega o que está nos dados (modelos do torch)". Um `.ckpt` é um pickle carregado pelo serviço como SYSTEM: por isso ele não pode ficar numa pasta em que o usuário comum escreve.
  - Nada vai para o perfil do SYSTEM (`C:\Windows\System32\config\systemprofile`): o `/tmp/audio-separator-models/` padrão do pacote nunca é usado.
- **Quando baixar:** **no instalador e na atualização**, com o download na primeira separação como rede de segurança.
  - Etapa nova do motor, **"Modelo de separação"**, depois do `uv sync`: roda o CLI do backend da release nova (`python -m app.cli fetch-model`), que chama o mesmo código de download do `audio-separator` (com a conferência do SHA256) para `SEPARATION_MODELS_DIR`. Se o arquivo já está lá e o hash bate, não baixa nada.
  - Uma falha nessa etapa **não derruba a instalação**: vira aviso, e a primeira separação tenta de novo.
  - Por que não só na primeira separação: são ~700 MB. A 5 MB/s, a primeira música ficaria uns 2–3 min parada em "Separando 0%", parecendo travada, e um download que falha viraria uma separação falha.
  - **(validar)** Com o modelo já baixado, a separação funciona **sem internet** (o `audio-separator` não consulta a rede se os arquivos existem).
- **O modelo do `htdemucs`** (~80 MB em `<STORAGE_ROOT>\cache\torch\hub`) deixa de ser usado. Pode ser apagado à mão, e o `cleanup` não mexe nele. Remover não vale código: são 80 MB.

### 4. Instalador e atualização pelo app ([0014](0014-instalador-e-conta-do-sistema.md), [0015](0015-atualizar-pelo-app.md), F5c)

**Driver da NVIDIA:**
- O torch cu126 traz o runtime CUDA no wheel e roda em qualquer driver da série 12 pela **compatibilidade de versão menor** da NVIDIA: no Windows, **driver ≥ 528.33**. Com um driver da série 11 (< 528), `torch.cuda.is_available()` é falso, e a separação cairia na CPU. O PC de referência tem o **572.16**, que suporta até CUDA 12.8. **(validar** o número mínimo na tabela da NVIDIA ao implementar e deixá-lo numa constante só do módulo de deploy.)
- `Test-NvidiaGpu` ganha um irmão, `Get-NvidiaDriverVersion` (`nvidia-smi --query-gpu=driver_version --format=csv,noheader`). A etapa `Check` do motor passa a devolver `##RESULT gpu=ok|old|missing` e `##RESULT driver=<versão>`.
- **Instalador interativo:** com `gpu=old`, mensagem clara antes das telas: "O driver da NVIDIA deste PC (versão X) é antigo demais para o separador novo. Atualize o driver (GeForce Experience ou o site da NVIDIA) para a versão 528.33 ou mais nova. Sem isso, o Stemma funciona, mas separa na CPU, bem mais devagar." Com botões para continuar ou cancelar. `gpu=missing` continua com o aviso de hoje.
- **Atualização pelo app (silenciosa):** não há quem leia uma caixa de mensagem. Com `gpu=old`, **o motor recusa antes de mexer em qualquer coisa**: grava `erro|O driver da NVIDIA (X) é antigo para esta versão. Atualize para 528.33 ou mais novo e tente de novo.` no arquivo de resultado, e a versão instalada continua no ar. O app mostra o motivo como já mostra uma atualização que falhou. Sem GPU NVIDIA (`missing`), a atualização segue, como hoje.
- **No app:** a sonda da GPU ([0010](0010-pipeline-de-audio.md)) passa a distinguir `gpu: "driver_old"` de `unavailable` quando o stderr do torch traz o aviso de driver antigo. O Sobre mostra o mesmo texto do instalador. Muda o schema do `/health` → `npm run gen:api`.

**Espaço em disco:**
- `UnknownWheelSizes.torch` (hoje 2,9 GB, o valor da época do cu118) passa para o tamanho do wheel **cu126 2.14.1 para Windows** (**validar**, medindo o arquivo no cache do uv). Os pacotes novos do `audio-separator` (`onnxruntime`, `librosa`, `scipy`, `onnx`…) já entram pelo `uv.lock`, que traz o tamanho.
- A tela "Pronto para instalar" troca "mais 80 MB do modelo de separação, uma vez" por **"mais ~700 MB do modelo de separação, uma vez"**, e o motor soma 700 MB ao espaço exigido no drive dos dados quando o modelo ainda não está lá.
- **Na transição**, o cache do uv guarda os dois torch (cu118 da release anterior, mantida para o rollback, e cu126 da nova). O `Optimize-StemmaUvCache` só tira o cu118 quando a release anterior sair de `releases\`. Conta da primeira atualização: **~3 GB** de torch novo + **~0,7 GB** de modelo, com o drive da raiz precisando de folga para o torch descompactado (a estimativa já usa 2× o download).

**Timeouts:**
- Tarefa `\Stemma\Atualizar`: **3 h** (`ExecutionTimeLimit`), e o backend dá a atualização por perdida com 3 h 30. Baixar ~3,7 GB leva ~12 min a 5 MB/s e ~1 h a 1 MB/s: cabe. **Não muda.**
- O instalador e o `uv sync` não têm timeout próprio (o `Exec` do Inno espera o fim). **Não muda.**
- `Wait-StemmaHealth` (180 s): a sonda da GPU é assíncrona e o modelo não é carregado no startup, então o `/health` sobe no mesmo tempo. **Não muda.** **(validar** no primeiro start com o torch novo: o import do torch fica dentro da sonda, nunca no processo da API.)
- O texto da tela de atualização ("~3 minutos mais o download") já se ajusta pelo download estimado.

**Rollback:** cada release tem o próprio venv ([0007](0007-processo-de-release.md)). Voltar para a anterior volta ao `htdemucs`/cu118 sem baixar nada (o cache ainda tem o cu118). O modelo novo em `cache\models` não atrapalha a versão antiga.

### 5. Músicas já separadas

- **Ficam como estão.** Os stems antigos (MP3 ou Opus, do `htdemucs`) continuam tocando e exportando: o contrato de 4 stems não muda, e o banco guarda o caminho de cada arquivo.
- **Sem reprocessamento em massa:** seriam ~1 min de GPU por música, e a escolha de quais vale a pena é do usuário.
- **Reprocessar é manual, por música**, a ação que já existe. Ela separa de novo a partir do original guardado (#153), sem passar pelo YouTube. Sessões anteriores à #153, sem original, baixam de novo.
- O banco **não marca** qual motor separou cada música. Se um dia houver "reprocessar todas as antigas", a marca (coluna ou campo nas métricas) entra junto, com migration.
- O ETA da etapa "Separando" é aprendido dos últimos 10 jobs concluídos (`HISTORY_SIZE`, `pipeline/eta.py`). Nas primeiras músicas depois da migração ele sai otimista (a média ainda é do `htdemucs`) e se acerta sozinho. Não vale código.

### 6. Roteiro de validação no PC (GTX 1650)

O CI nunca instala o grupo `pipeline`, então a validação de verdade é no PC. Anotar os números no PR da migração e, no fim, nesta ADR (seção "Validação"), como a 0008 fez na F0.

1. **Ambiente de dev:** `uv sync --all-groups` em `backend/`. Conferir `torch.__version__` (2.14.1+cu126), `torch.version.cuda` (12.6), `torch.cuda.is_available()` (True), `pip show demucs torchaudio` (nenhum dos dois instalado) e que nenhum pacote foi compilado (só wheels).
2. **Modelo:** `uv run python -m app.cli fetch-model` baixa para `cache\models`, confere o SHA256 e, rodado de novo, não baixa nada.
3. **Áudios curtos:** WAV sintético de 5 s e de 1 s → 4 stems com a mesma duração da entrada.
4. **Música real pelo app** (`scripts/dev.ps1`): *Genesis – Mama* e mais duas. Anotar o tempo da etapa "Separando", o pico de VRAM (`nvidia-smi --query-gpu=memory.used --format=csv -l 1`) e conferir que fica perto do bench (~57 s e ~1,5 GB em *Mama*). A soma dos 4 stems (preset "Original") contra o original: perda na soma perto da do bench (−22 dB em *Mama*, −32 dB na média). Ouvir bateria e "outros" em solo.
5. **Teto comum:** forçar um caso de soma acima de 0 dBFS (uma faixa muito comprimida, ou um teste com ganho) e conferir no log o ganho aplicado e o Opus sem clipping.
6. **Fallback e erros:** `SEPARATION_DEVICE=cpu` separa (anotar o tempo de uma música de 5 min para decidir o `SEPARATION_CPU_TIMEOUT_S`). Cancelar no meio de "Separando": o filho morre e a VRAM volta ao repouso. Renomear `cache\models` sem rede: erro `separation_model_unavailable` com a mensagem certa.
7. **Sem internet:** com o modelo baixado, desligar a rede e separar uma música de um original guardado.
8. **Instalador (ensaio, sem tocar na instalação real):** `/ROOT=… /SERVICEID=… /PORT=… /DATAROOT=… /SKIPTAILSCALE` ([0014](0014-instalador-e-conta-do-sistema.md)). Conferir a tela "Pronto para instalar" (download estimado e os ~700 MB do modelo), a etapa "Modelo de separação", o `/health` com `gpu: ok` como SYSTEM e uma separação na GPU.
9. **Driver antigo:** simular a versão (o teste Pester injeta a saída do `nvidia-smi`) e conferir a mensagem do instalador interativo e a recusa no modo silencioso, com a instalação anterior no ar.
10. **Atualização pelo app de ponta a ponta:** com a release anterior (cu118) instalada, atualizar pelo Sobre para a release com o motor novo. Anotar o tempo total, conferir que terminou dentro das 3 h, que o resultado chegou ao app, que a primeira separação já roda na GPU sem baixar o modelo e que o **rollback** (`update.ps1 -Rollback`) volta a separar com o `htdemucs`.

## Consequências

- **Qualidade:** bateria bem melhor em todas as peças; voz, baixo e outros na faixa medida pelo bench.
- **Tempo e VRAM:** ~4,4× mais lento e ~2,7× mais VRAM por música. A fila de GPU continua com um job por vez; não há espaço para separar duas músicas ao mesmo tempo nos 4 GB, e isso já não acontecia.
- **Disco:** +~700 MB do modelo nos dados, uma vez; o torch cu126 no lugar do cu118 (dois torch no cache enquanto a release anterior estiver em `releases\`).
- **Instalação:** a primeira atualização para o motor novo é a mais pesada desde a F5 (~3,7 GB) e exige driver NVIDIA ≥ 528.33 quando há GPU.
- **Dependência nova:** o `audio-separator` é mantido e vem fixado numa versão exata; a troca de versão é deliberada e testada no PC, como era com o Demucs.
- **Porta para 6 stems:** o filho já recebe guitarra e piano separados e só os soma. Para expor 6 stems: o domínio (`STEMS`) ganha `guitar` e `piano`; o filho grava os 6; mixer, presets, peaks, export, layout (celular em pé e deitado) e a capa em LED precisam de desenho próprio; e as músicas de 4 stems convivem com as de 6. Fica para uma issue `ideia` própria.
- **`scripts/sep-bench`** fica no repositório como ferramenta de comparação para trocas futuras de modelo (inclusive os 6 stems), alinhado às versões do grupo `pipeline`. O cálculo de SDR por peça usado nesta ADR não está no repositório hoje; a issue do bench decide se entra.

## Atualizações

- **2026-12-08, Parte 1 ([#178](https://github.com/Arthur-Luciani/stemma/issues/178)):** dependências, processo filho, config, `fetch-model` e testes, seguindo o desenho acima. Detalhes que o desenho não fixava:
  - o filho tem dois comandos: `separate` e `fetch` (só baixa). O `app.cli fetch-model` roda o `fetch` e depois confere, no pai, o tamanho e o SHA256 fixados em `MODEL_FILES` (`pipeline/separate.py`); com o arquivo já lá e conferido, nem roda o filho;
  - erros conhecidos saem do filho como `##ERROR <código>: <detalhe>` no stderr (`model_unavailable`, `cuda_unavailable`), com código de saída próprio; o contrato (prefixos, nomes dos WAVs, 44,1 kHz, 10 s, teto 0,999) fica em `pipeline/separation_protocol.py`, o único módulo que o pai e o filho importam;
  - `separator_missing` vale também quando falta o `torch`;
  - o `audio-separator` roda `ffmpeg -version` do `PATH` ao iniciar e falha sem ele: o pai põe a pasta do `FFMPEG_BIN` na frente do `PATH` do filho;
  - o `torchvision` entra no lock como dependência do `onnx2torch`, vindo do PyPI (não do índice cu126). **(validar** no PC que o import não reclama da mistura.)
- **2026-12-08, Parte 2 ([#179](https://github.com/Arthur-Luciani/stemma/issues/179)):** instalador, atualização pelo app e sonda da GPU, seguindo o desenho acima. Detalhes que o desenho não fixava:
  - o mínimo do driver (**528.33**, compatibilidade de versão menor da CUDA 12 no Windows, tabela da NVIDIA) fica só em `$script:NvidiaDriverMinimum` (`StemmaDeploy.Core.ps1`); o `Check` passa ao instalador `##RESULT gpu=ok|old|missing`, `driver=<versão>`, `drivermin=528.33` e, com `old`, `gpurefusal=<motivo>`. O `nvidia-smi` passa por `Invoke-NvidiaSmi`, que os testes trocam (por mock e por um `nvidia-smi` falso no `PATH`);
  - **recusa na atualização silenciosa** (decisão de produto na #179): o instalador recusa no `PrepareToInstall`, **antes de copiar qualquer arquivo**, grava `erro|<motivo>` no `/RESULTFILE=` e sai com o código 7 do Inno; a versão instalada continua no ar e o app mostra o motivo. O motor confere de novo (`Update -RefuseOldDriver`, que o instalador passa só no modo silencioso), para o caso de o `Check` do início ter falhado; aí a recusa acontece na etapa "Conferindo a instalação", também antes de mexer em qualquer coisa;
  - no instalador interativo, `gpu=old` mostra o aviso com **Sim/Não** (continuar ou cancelar). Num `/VERYSILENT` de instalação nova (sem atualização), a caixa responde "continuar";
  - a etapa "Modelo de separação" vem depois do banco na instalação (precisa do `.env` no ambiente) e logo depois dos componentes na atualização, **com o serviço ainda no ar** (o download não aumenta o tempo fora do ar); o peso dela na barra é o do download (~5 MB/s). Na mesma versão rodada de novo (instalação que falhou no meio), ela não roda: a primeira separação baixa;
  - estimativa: `UnknownWheelSizes.torch` = **2 602 768 778 bytes** (~2,4 GiB, o `Content-Length` do wheel `torch-2.14.1+cu126-cp312-cp312-win_amd64` no download.pytorch.org); o `Check` devolve `modelmb` (o que falta do `.ckpt` na pasta dos modelos, pelo tamanho), e o instalador soma o modelo ao drive da raiz quando os dados ficam nele, ou exige o espaço no drive dos dados quando são outro drive;
  - `/health` com `gpu: "driver_old"` quando o torch não enxerga a CUDA e avisa no stderr que o driver é antigo ("driver … too old"); o Sobre mostra a seção **Separação de stems** só nesse caso, com o texto do instalador. A sonda continua assíncrona (o `/health` sobe no mesmo tempo);
  - timeouts conferidos, sem mudança: 3 h na tarefa `\Stemma\Atualizar`, 180 s no `Wait-StemmaHealth`, rollback como antes (cada release com o próprio venv; o modelo novo em `cache\models` não atrapalha a anterior).
- (a validação no PC entra aqui, com os números, quando a release for instalada: passos 8 a 10 do roteiro.)
