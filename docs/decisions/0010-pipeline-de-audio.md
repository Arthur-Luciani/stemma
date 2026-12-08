# 0010 — Pipeline de áudio: arquivos, peaks, mixdown e exports

- **Status:** aceita (2026-10-05)
- Complementa a [0004](0004-pipeline-via-subprocess.md) e a [0009](0009-workers-em-threads-e-eventos.md).
- A seção **Demucs** foi mudada pela [ADR 0031](0031-motor-de-separacao-roformer.md) (BS-RoFormer SW pelo `audio-separator`). Ver a atualização no fim.

## Contexto
A F2b plugou o pipeline real (yt-dlp → Demucs → ffmpeg) na fila da F2a. Várias escolhas afetam o frontend (F4a/F4b) e a operação (F5): onde ficam os arquivos, o formato dos peaks, como o export reproduz o mixer do navegador, como a GPU é verificada e onde os exports aparecem.

## Decisão

### Arquivos (relativos ao `STORAGE_ROOT`, via `Storage`)
```
sessions/{id}/raw/…                     download em andamento, thumb e peaks da espera (apagado ao fim do job, com sucesso ou não)
sessions/{id}/source/source.<ext>       áudio original, como veio do yt-dlp (guardado; #153)
sessions/{id}/work/demucs/…             WAVs do Demucs (apagado ao fim do job)
sessions/{id}/stems/{stem}.webm         Opus 160 kbps em WebM de cada stem (#167; antes: {stem}.mp3, MP3 320 kbps)
sessions/{id}/stems/{stem}.peaks.json   waveform
sessions/{id}/exports/{export_id}.wav|mp3
```
- Reprocessar apaga `raw/`, `work/` e `stems/` **no início** do job e zera `stems`/`metrics` da sessão. Os exports antigos e o original (`source/`) ficam.
- Os paths dos stems no banco (`sessions.stems`) são relativos; os peaks são derivados do layout.

### Peaks
- `{"duration_s": float, "peaks": [0–1, …]}`: o pico absoluto por bucket, em mono a 8 kHz, com **1600 pontos** e 3 casas.
- Gerados do WAV do Demucs (sem o atraso do encoder MP3 nem o *pre-skip* do Opus).
- A `duration_s` da sessão passa a ser a medida na decodificação, e não a do YouTube.

### Métricas
- `sessions.metrics = {"lufs", "true_peak_db"}`, medidas com `loudnorm` no **áudio original** baixado. Valor `-inf` (silêncio) vira `null`.
- O export guarda o LUFS do próprio arquivo exportado.

### Mixdown (igual ao mixer do navegador)
- Volume **linear**: `ganho = volume / 100`.
- Pan com a **mesma lei do `StereoPannerNode`** do Web Audio para entrada estéreo (equal-power). O F4a deve usar `StereoPannerNode` + `GainNode` para o export soar igual ao que se ouve.
- Mute e solo:
  - com algum solo, só os solados tocam;
  - mute sempre tira o stem;
  - um stem solado **e** mudo não conta como solo.
- Soma com `amix=normalize=0`. Saída a 44,1 kHz: WAV PCM 16 bit ou MP3 `libmp3lame` 320 kbps.

### Exports
- `POST /api/sessions/{id}/exports` grava um snapshot dos níveis (do corpo ou, sem `stems`, do mix salvo) e cria um job `export` no worker leve.
- O job espelha estado e progresso na linha de `exports` e publica `export.updated`, como o `process` faz com a sessão.
- **Exports não ficam no dock**: o job de export encerrado (pronto, falho ou cancelado) recebe `dismissed_at` na hora. Enquanto ativo, aparece no `/api/jobs` com `kind=export`. O lugar dele é a lista de exports da sessão.
- O download tem o nome `Artista - Título (Preset).ext` (rótulo PT-BR do preset; caracteres inválidos no Windows saem).

### yt-dlp
- Usa o extra `yt-dlp[default]` (≥ 2025.11.12), que traz o `yt-dlp-ejs`, exigido pelo YouTube junto com um runtime JS.
- O **download** roda como **subprocess** (`python -m yt_dlp`), como o Demucs. In-process, o timeout e o cancelamento só valiam enquanto chegavam bytes (no hook de progresso); um yt-dlp travado no desafio JS prendia o worker da GPU. O progresso vem de um `--progress-template` próprio.
- A **busca** continua in-process (é rápida e não grava nada), com timeout total de 45 s numa thread à parte.
- `YTDLP_JS_RUNTIME` virou **lista** (padrão `deno,node`): o yt-dlp usa o primeiro instalado, e o `/health` dá `ok` se algum existir.
- A busca **nunca** devolve lista vazia por erro: YouTube fora do ar é 502 `youtube_unavailable`.
- `Requested format is not available` vira `youtube_format_unavailable` (aponta para yt-dlp/runtime JS), e não "vídeo indisponível".
- Os resultados já trazem `artist`/`title` sugeridos e os mesmos campos do `SessionCreate`.

### Demucs
- `python -m demucs.separate` com o mesmo Python do app e `TORCH_HOME` só no ambiente do filho.
- O progresso vem das barras do tqdm, contando as barras de modelos-bag e de shifts.
- `DEMUCS_DEVICE=auto` tenta `cuda` e repete em `cpu` **só** se o erro parecer de GPU (CUDA, memória, cuDNN). Outros erros não repetem.
- Cancelar mata a árvore do processo (`taskkill /F /T` no Windows), e a VRAM é liberada na hora.

### GPU no `/health`
- A sonda é um subprocess (`import torch; torch.cuda.is_available()`) disparado no startup em segundo plano. O processo da API nunca importa o torch.
- Até a sonda responder, `gpu = unknown`.

### Limpeza
- `python -m app.cli cleanup` pode rodar com o app no ar. Só remove o que está parado há mais de `--min-age-minutes` (padrão 60), porque um job que começou depois do retrato do banco estaria mexendo nos arquivos.

## Consequências
- O frontend tem contrato estável para tocar (`/stems/{stem}` com Range, `/peaks/{stem}.json`; até a #167 era `/stems/{stem}.mp3`) e para exportar.
- O export reproduz o mixer desde que a F4a use as mesmas leis de volume e pan.
- Um reprocessamento que falha deixa a sessão sem stems (`failed`); é preciso processar de novo.
- O CI instala o ffmpeg via apt; os testes de áudio usam ffmpeg real com sinais sintéticos.

## Atualização (#153, 2026-12-07): o original fica guardado
Até aqui o áudio baixado morava em `raw/` e era apagado no fim do job. Sobrava só o `source_url`, e reprocessar dependia de o vídeo ainda existir e de o yt-dlp funcionar ([ADR 0016](0016-atualizar-yt-dlp.md)). Trocar o modelo de separação (#40), gerar os stems noutro formato (#167) e a biblioteca na nuvem (#55) precisam do original.

- **O original é o arquivo do `bestaudio/best` como veio**, sem recodificar: em geral `source.webm` (Opus) ou `source.m4a` (AAC), cerca de 1 MB por minuto. Quando o vídeo não tem formato só de áudio, o `best` traz um vídeo com som (`.mp4`), que também fica como veio.
- **Logo depois do download**, o handler move o áudio de `raw/` para `sessions/{id}/source/source.<ext>` e grava o caminho relativo em `sessions.source_audio` (migration 0013). Isso acontece antes de separar, então uma falha ou cancelamento depois do download não perde o original. `raw/` continua temporário (thumb e `source.peaks.json` da espera).
- Os peaks da espera, a separação e as métricas (`loudnorm`) leem o arquivo de `source/`.
- **Reprocessar** (inclusive o "Tentar de novo") usa o original quando `source_audio` aponta para um arquivo que existe e não chama o yt-dlp. A etapa "baixando" passa direto para 100%, e a duração dela não é gravada em `stage_durations`, para não puxar para baixo o ETA dos downloads de verdade. Sem original (sessões de antes da #153, ou arquivo sumido), baixa de novo e guarda.
- Sem download não há thumb. Se a capa atual veio da thumb, ela fica, porque já está no banco e em `cover.auto.json`. Antes, a falta de thumb faria a capa virar a gerada.
- **Trocar o vídeo** (#82) zera `source_audio` e apaga `source/` **antes** de pôr o job na fila: depois disso, o job novo pode já ter guardado o original dele. Um cancelamento entre mover o arquivo e gravar o banco pode deixar um arquivo sem referência em `source/`. O próximo download limpa a pasta. **Excluir a sessão** apaga a pasta inteira, original junto.
- O **cleanup** nunca trata `source/` de uma sessão que existe como sobra, em nenhum estado.
- O **uso de disco** (`GET /api/system/disk`, Sobre) ganha a categoria `sources_bytes` ("Originais").
- As sessões antigas ficam sem original. Não há download em massa: cada uma ganha o seu no próximo reprocessamento.
- O `SessionOut` não expõe "tem original" por enquanto: nenhuma tela usa. Entra quando a #167 ou a #55 precisarem.

## Atualização (#167, 2026-12-07): stems em Opus 160 kbps, em WebM
Cada música ocupava ~37 MB, quase tudo nos 4 stems em MP3 320 kbps. O 320k não trazia qualidade a mais: o YouTube entrega Opus a ~130–160 kbps (ou AAC 128k), e o bitrate alto só servia para a segunda compressão (WAV do Demucs → MP3) perder pouco.

- **Teste de ouvido (feito pelo usuário antes da implementação):** músicas de estilos diferentes, com cada stem ouvido em solo no mixer (onde artefato de compressão aparece mais), comparando o MP3 320k com Opus em bitrates candidatos (128k, 160k, 192k). **Escolha: Opus 160 kbps** (`libopus`, VBR, o padrão).
- **Direto do WAV do Demucs**, sem passar pelo MP3: uma compressão só. `Ffmpeg.encode_stem` substitui o `to_mp3`. A estimativa é de stems cerca de 2,5 vezes menores (no ruído sintético usado na medição abaixo, o WebM ficou com ~35% do MP3 320k).
- **Contêiner: WebM** (`stems/{stem}.webm`, `audio/webm`), e não Ogg. Medido no Chromium (4 stems de ruído com VBR diferente, cada um tocando num `<audio>` ao lado do WAV de origem, no mesmo `AudioContext`, com seek para 6 pontos e Range):
  - **WebM:** 0 ms do WAV ao tocar do começo, 2–3 ms depois de um seek; entre os stems, no máximo 1 ms. O WebM guarda o *pre-skip* (`CodecDelay`), o `SeekPreRoll` e um índice (`Cues`), então um seek é um pedido de Range direto no cluster certo.
  - **Ogg:** −6,5 ms ao tocar do começo (o tamanho exato do *pre-skip*, 312 amostras a 48 kHz: ao que parece, o Chromium não o tira nesse caso) e 0–2 ms depois de um seek; até 2 ms entre stems. Sem índice: o seek procura a página por bisseção, com vários pedidos de Range.
  - **MP3 320k (o de antes), para comparar:** até 25 ms depois de um seek (o atraso do LAME nem sempre sai) e até 6 ms entre stems.
  - Tudo muito abaixo do limiar de 30 ms do re-sync ([ADR 0012](0012-audio-engine-sincronia.md)) e do que se vê nos peaks. Os 4 stems de uma música estão sempre no mesmo formato (reprocessar troca os quatro), então o atraso de decodificador é o mesmo nos 4 `<audio>`. O loop A–B é um seek: herda a mesma precisão.
  - No ffmpeg (export e testes), os dois contêineres decodificam com o *pre-skip* aplicado: o stem tem a duração do WAV e o ataque cai na mesma amostra.
- **Navegadores:** Opus em WebM toca no Chrome do Android e no Chrome/Edge do PC, que é onde o Stemma é usado. O Safari só toca Opus em WebM nas versões recentes e **não foi testado**; se o app um dia for usado no iPhone, conferir antes.
- **Rota neutra quanto ao formato:** `GET /api/sessions/{id}/stems/{stem}` serve o arquivo que o banco aponta, com o `Content-Type` pela extensão (`audio/webm` ou `audio/mpeg`) e Range (206). A URL antiga `/stems/{stem}.mp3` continua respondendo, fora do OpenAPI, só para uma aba aberta com o app anterior a uma atualização; ela pode sair depois.
- **Músicas antigas continuam em MP3** e convivem com as novas: o caminho de cada stem está no banco, e o player e o export leem o que estiver lá. **Não há conversão em massa**: MP3 → Opus seria uma terceira compressão. O caminho para uma música antiga ficar em Opus é reprocessar (separar de novo a partir do original guardado, #153), uma ação manual que já existe, por música.
- **Export:** o mixdown decodifica Opus (48 kHz) e MP3 (44,1 kHz) com o ffmpeg, que tira o *pre-skip* e o atraso do LAME; a saída continua a 44,1 kHz. Como o mixer toca os mesmos arquivos, o export continua igual ao que se ouve. Os formatos de export (WAV e MP3 320) não mudam.
- O **uso de disco** (Sobre, `stems_bytes`) soma a pasta `stems/`: passa a refletir os arquivos menores sem mudança no código.

## Atualização (#40, 2026-12-08): separação com BS-RoFormer SW
A [ADR 0031](0031-motor-de-separacao-roformer.md) troca o `htdemucs` pelo `BS-Roformer-SW.ckpt`, rodado pelo `audio-separator` num processo filho próprio (`python -m app.pipeline.separate_child`). As decisões da seção **Demucs** acima continuam valendo para as releases que ainda separam com ele. O que muda com a migração:

- **Separação:** subprocess, como antes ([0004](0004-pipeline-via-subprocess.md)). O pai decodifica o original para WAV float 44,1 kHz em `work/separation/`, e o filho devolve os 4 stems do app em WAV float: guitarra e piano do modelo de 6 stems são somados em `other`, com um teto comum (um ganho só nos 4 stems) se algum passar de 0 dBFS.
- **Dispositivo:** `SEPARATION_DEVICE=auto` continua tentando `cuda` e repetindo em `cpu` só em erro de GPU. Na CPU, o filho roda com `CUDA_VISIBLE_DEVICES=""`. Se a CUDA foi pedida e o torch não a enxerga, é erro, não uma separação lenta em silêncio.
- **Modelo:** em `<STORAGE_ROOT>/cache/models` (~700 MB), baixado pelo instalador e, na falta dele, pela primeira separação.
- **Arquivos:** `sessions/{id}/work/demucs/…` vira `sessions/{id}/work/separation/…` (continua apagado no fim do job). Os peaks passam a vir do WAV do separador novo; formato e pontos não mudam.
- **Contrato:** os mesmos 4 stems, rotas, peaks, mixdown e exports. As músicas já separadas com o `htdemucs` ficam como estão. Reprocessar (a partir do original guardado, #153) separa com o motor novo.
