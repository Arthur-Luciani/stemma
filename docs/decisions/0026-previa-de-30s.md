# 0026: Prévia de 30 s e etiqueta do tipo de vídeo no Adicionar

- **Status:** aceita (2026-12-02)
- Issue [#79](https://github.com/Arthur-Luciani/stemma/issues/79). Desenho: painel Impresso, "Adicionar" (Telas e PC); porquês em [`exploracao-identidade.md`](../design/exploracao-identidade.md), seção "Telas do celular".
- Complementa a [0004](0004-pipeline-via-subprocess.md) (subprocess com timeout) e a [0003](0003-banco-como-verdade-e-fila.md) (fila no banco): a prévia é trabalho pesado **fora da fila**.

## Contexto

Pela thumb e pelo título nem sempre dá para saber se o resultado é a gravação de estúdio, o clipe, um ao vivo ou um cover, e escolher errado custa um download e uma separação. O player embutido do YouTube não serve: é bloqueado em muitos vídeos de gravadora e não pode ficar escondido.

## Decisão

### Etiqueta (`domain/video_kind.py`)
- Regra pura sobre o **título e o canal** do resultado, devolvida no `kind` de cada item do `GET /api/search`: `album` (canal "- Topic", "Official Audio", "Lyric Video", "Visualizer", "Remaster", "(Audio)"), `clip` ("Official Video", "Clipe", "MV", canal VEVO), `live` ("Live at/in", "(Live)", "Live 2004", "Ao Vivo", "Unplugged") e `cover` ("cover" como marca, "drum cover", "karaokê"). A ordem resolve os casos mistos: cover > ao vivo > canal Topic > clipe > marcas de álbum > VEVO.
- "Live" e "Cover" só contam como **marca** (entre parênteses, depois de um separador, antes de um ano, junto de um instrumento): "Live and Let Die" e "Cover Me" não viram ao vivo nem cover.
- Sem pista, **`other`** ("Outro vídeo", tracejado). O critério da issue pede etiqueta em todos os resultados; inventar um tipo seria pior que dizer que não se sabe.

### Prévia (`services/previews.py`, `api/previews.py`)
- `POST /api/previews {source_url}` baixa os **primeiros 30 s** (`PREVIEW_SECONDS`) com `yt-dlp --download-sections "*0-30"` (o corte é do ffmpeg, achado pelo PATH ou pelo `--ffmpeg-location` quando `FFMPEG_BIN` é um caminho), formato AAC primeiro (`bestaudio[ext=m4a]`), e responde o `id`. `GET /api/previews/{id}/audio` serve o arquivo com `Range`; `DELETE /api/previews/{id}` apaga.
- **Fora da fila de jobs**: roda no próprio pedido (thread do servidor), com timeout curto (`PREVIEW_TIMEOUT_S`, 45 s), e nunca espera nem atrasa uma separação. Subprocess pelo `run_process` de sempre (stderr capturado, binário do app).
- **Cancelar**: a rota acompanha a conexão (`request.is_disconnected`) e, quando o cliente desiste (tocar de novo, sair do Adicionar), um `CancelToken` mata o yt-dlp e a pasta é apagada.
- **id = hash do link** (16 hex): a mesma prévia tocada de novo no prazo não baixa outra vez, e um lock por id impede dois downloads do mesmo link ao mesmo tempo.
- **O estado é o disco**, não o banco: prévia não é sessão nem job, e some sozinha. Em memória fica só o conjunto das que estão baixando agora (para a varredura não apagar uma pela metade), por isso o `PreviewService` é um só por app (`app.state`).

### Nada fica guardado por muito tempo
- Pasta própria `<STORAGE_ROOT>/previews/<id>/`, resolvida pelo `Storage` (com contenção).
- Cada prévia sai: pelo **app**, ao sair do Adicionar (o `DELETE` das que ele baixou; separar sai do Adicionar, então a prévia do escolhido sai junto e o download completo começa do zero); pelo **prazo** (`PREVIEW_TTL_S`, 15 min contados do último uso); pelo **limite total** (`PREVIEW_MAX_BYTES`, 200 MB: as mais antigas saem primeiro).
- **Varredura automática** (`PreviewJanitor`, uma thread): na subida do serviço, a cada `PREVIEW_SWEEP_INTERVAL_S` (60 s) e depois de cada prévia nova. Não depende do `cleanup`. Uma que o Windows não deixa apagar (sendo tocada) fica para a próxima.

### No app (`audio/PreviewPlayer.ts`, `features/add/preview.tsx`)
- Um `<audio>` próprio, **fora do `AudioEngine`** (que é do player do app, [0017](0017-player-global.md)); uma prévia por vez; tocar outro troca, tocar o mesmo para. Começar a prévia **pausa a música da barrinha**.
- O progresso anda pelo `timeupdate` (~4 vezes por segundo), não a 60 fps.

## Consequências

- O PC baixa um pedaço do YouTube a cada ▶; o yt-dlp desatualizado ou o login pedido aparecem na prévia com as mesmas mensagens do download.
- Prévia tem cancelamento pela conexão: um proxy que não repasse o fim da conexão só faz o download ir até o fim (e sair pelo prazo).
- No pipeline falso (`STEMMA_FAKE_PIPELINE=1`), a prévia é um tom de 30 s gerado pelo ffmpeg depois de 2,5 s; link com "falha" falha.
