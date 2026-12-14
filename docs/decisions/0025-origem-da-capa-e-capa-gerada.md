# 0025: Origem da capa (álbum, thumb, gerada) e "Trocar capa"

- **Status:** aceita (2026-12-02); a busca no job foi revista pela [0026](0026-o-som-e-led.md) (2026-12-02): ela começa no início do job e a capa não troca mais durante a separação
- Issue [#81](https://github.com/Arthur-Luciani/stemma/issues/81) e o item 1 da [#124](https://github.com/Arthur-Luciani/stemma/issues/124). Desenho: painel Impresso, "Trocar capa" e "Capas geradas" (Telas); porquês em [`exploracao-identidade.md`](../design/exploracao-identidade.md), seção "Capa em painel de LED".
- Segue a [0021](0021-capa-em-painel-de-led.md) (grades de LED cruas, ícone no banco, painel em `cover.json`), que continua valendo para o formato; muda de onde vem a imagem e tira o `covers`.

## Contexto

A thumb do YouTube às vezes é ruim (capa + vinil + texto, um quadro do clipe) e às vezes nem existe. O desenho pede a capa do álbum primeiro, a thumb depois e, sem nenhuma, uma capa gerada da própria música, além de um jeito de trocar a capa.

## Decisão

### Ordem automática
1. **Capa do álbum**: MusicBrainz acha o álbum, o Cover Art Archive dá a imagem. Só vale com **nota ≥ 90** (`ALBUM_MIN_SCORE`) **e artista batendo** (chave normalizada de `domain/text`, comparando o crédito inteiro e cada nome). Melhor nenhuma que a errada.
2. **Thumb do vídeo** (como na 0021).
3. **Capa gerada da música**, com o nº automático da sessão (`crc32(id) % 9999 + 1`). Ela precisa dos peaks, então só existe depois da separação; até lá fica o ícone do app.

### Busca no job (`pipeline/album.py`, `ProcessHandler`)
> **Revisto na [0026](0026-o-som-e-led.md) (#129, PR 1):** a busca só precisa de artista e título, então começa **no início do job**, numa thread, **em paralelo com o yt-dlp**, e não mais depois do download. No fim do download a capa escolhida (álbum > thumb) é aplicada **uma vez**, **antes** de a etapa mudar para `separating`: se a busca ainda não respondeu, o job espera o que falta de `ALBUM_BUDGET_S` (30 s, **agora contados do início do job**, não do fim do download). Sem resposta a tempo, fica a thumb e **a capa não troca mais durante a separação** (o Trocar capa resolve depois). Como o download costuma durar mais que a busca, a espera extra quase sempre é zero. O resto desta seção (a cadeia de busca, o limite de 1 req/s, o `User-Agent`) continua valendo.

- Numa thread: recording search já filtrada (`primarytype:album AND status:official`, 100 resultados: músicas conhecidas têm centenas de gravações ao vivo e bootlegs) → release groups candidatos → a **capa principal do disco** no CAA (`release-group/{id}/front-250`, a escolhida pela comunidade) como automática, e até 5 edições com capa como "outras capas" → grades.
- **Revisto na [#231](https://github.com/Arthur-Luciani/stemma/issues/231):**
  - **Título limpo**: o título vai para a query sem ruído (`clean_search_title`: "(2007 Remaster)", "[Official Audio]", "(Live)", " - Remastered 2009"). Se a busca exata (entre aspas) voltar sem gravações, uma 2ª busca flexível, por palavras (`recording:(a AND b) AND artist:(...)`), com o mesmo filtro.
  - **Ranking em vez de "o mais antigo"**: os lançamentos das gravações aceitas (nota ≥ 90 e artista batendo) são agrupados por release group; vale o mais **citado** pelas gravações, depois a maior nota, depois a data mais antiga. Um homônimo obscuro (a banda colombiana "Génesis", 1972, em *Genesis — Mama*) aparece em poucas gravações e já não ganha só por ser antigo.
  - **Fallback de capa**: se o escolhido não tem edição com `front` no CAA, tenta o próximo, até `MAX_GROUP_ATTEMPTS` (3) discos (cada um custa 1 req ao MusicBrainz, sempre pelo `RateLimiter`). Todos sem capa: "não achou" (salvo, não se busca de novo).
  - **Tipo do álbum**: continua preferindo o álbum de **estúdio** oficial (sem `secondary-types`). Só **se não houver nenhum** entre os candidatos, vale o álbum oficial **ao vivo** ou **coletânea** (*Bongo Fury*, de *Muffin Man*). Remix, demo, single, EP e não oficiais seguem de fora.
  - **Crédito composto**: o artista bate também com um dos integrantes de um crédito num nome só ("Frank Zappa & The Mothers of Invention", "Zappa / Beefheart / Mothers"; separadores `& / + , ; and with feat`). "Frank Zappa Tribute Band" e outros artistas continuam recusados: melhor nenhuma que a errada.
- O resultado é aplicado **na thread do job**, no fim do download, esperando o que sobra do orçamento (`ALBUM_BUDGET_S`). Sem resposta a tempo, segue sem ela.
- **Nunca falha o job**: rede, timeout, 503 e JSON estranho viram `None` e um aviso no log. `None` = não deu para buscar (o Trocar capa tenta de novo); "não achou" fica salvo e não se busca de novo.
- **1 req/s**: um `RateLimiter` no processo (lock + 1,1 s) divide o MusicBrainz entre o job e o Trocar capa. Os jobs de processamento já rodam um por vez. O 503 do MusicBrainz quase sempre é o servidor de busca descartando carga (`x-ratelimit-who: search-shed`, `Retry-After: 1`), não o nosso limite: até 4 tentativas, esperando o `Retry-After` (entre 2 e 5 s).
- **User-Agent** `Stemma/<versão> ( app pessoal )`, sem contato nem dado pessoal. O CAA não publica limite; um erro dele só tira a opção.
- HTTP pelo `urllib` da biblioteca padrão, como o `updater`: **nenhuma dependência nova**. URLs em `MUSICBRAINZ_URL`/`COVERART_URL` (só mudam em ensaio).

### O que se guarda (migration `0010`)
- `sessions.cover_source`: `album | thumb | frame | generated | upload` (as capas de antes vieram da thumb).
- `sessions.cover_manual`: escolhida no Trocar capa. **O job não troca uma capa manual** (reprocessar a mantém); "Voltar para a automática" desfaz. Trocar o vídeo (#82) zera tudo.
- `sessions.cover_seed`: o nº (1–9999) da capa gerada. **O banco guarda só o nº**; a grade sai dele e dos peaks.
- `sessions.cover_album`: `{"release_group", "releases": [{"id", "label"}]}`; `releases` vazio = buscou e não achou; nulo = nunca buscou.
- Arquivos da sessão: `cover.json` (painel atual, como antes), `cover.auto.json` (ícone + painel da automática, com a origem e o nº: volta sem rede) e `cover.upload.json` (prévia da imagem do aparelho até ser escolhida). Nunca a imagem original.

### Fallback via iTunes Search (#232)
- Quando o MusicBrainz falha (503 esgotado, timeout, rede) ou não traz capa no CAA, `AlbumCovers.search` consulta `itunes.apple.com/search` (sem chave, `urllib`) por artista + título limpo. Só vale o primeiro resultado em que artista (`artist_matches`) **e** título (`normalize_text`) batem; senão nada (melhor sem capa que capa errada).
- Vira uma opção `itunes:<collectionId>` em `cover_album` (o Trocar capa continua com as várias edições quando o MusicBrainz responde). `front()` consulta `/lookup?id=` e baixa a `artworkUrl100` em 600×600, com o mesmo timeout e `MAX_IMAGE_BYTES`. Falha do MusicBrainz + iTunes sem resultado = `None` (tenta de novo outra hora). `ITUNES_URL` só muda em ensaio.

### Rebusca do álbum (#233)
- `cover_album` ganha `version` (`SEARCH_VERSION` em `pipeline/album.py`; sem o campo, 0). Sobe-se a versão quando o buscador melhora: um "não achou" de versão menor (`AlbumSearch.stale`) é buscado de novo **ao abrir o Trocar capa** ou ao reprocessar, sem baixar nada. Capa achada nunca é rebuscada.
- Editar artista ou título (`SessionService.update`) zera `cover_album`; a capa já escolhida (inclusive a manual) não muda, só a próxima busca usa o nome novo.
- `GET …/cover/options?refresh=true` rebusca também um "não achou" atual; o Trocar capa oferece **Buscar de novo** quando não há capas de álbum. Busca que não responde (`None`) mantém o cache.

### Capa gerada (`pipeline/generated_cover.py`)
- Porte do componente do painel: 10 estilos (Espelhada, Equalizador, Anéis, Quadros, Espiral, Caleidoscópio, Constelação, Faixas, Diagonal, Blocos); o nº semeia um Park–Miller que escolhe o estilo e os parâmetros (giro, espelho, amplitude, ordem dos stems, largura, vão, fase, bloco).
- **Energia**: média dos peaks de cada stem em 64 janelas, relativa ao percentil 95 do stem mais forte.
- Ícone (16) e painel (48) desenhados direto, com os **mesmos parâmetros** (no painel, cada tamanho sorteava os seus). Cores dos stems do tema escuro (LED aceso), iguais nos dois temas; o teste confere com `tokens.css`.
- Impressões digitais congeladas nos testes: mudar o gerador muda capas já escolhidas, e isso tem de ser de propósito.

### Trocar capa (`services/covers.py`, `api/covers.py`)
- Só **sem job andando** (pronta ou falhou; 409 no resto). `GET …/cover/options` traz a automática, as outras capas do álbum e os 3 quadros do YouTube (`hq1..3.jpg`) já em grades, baixados em paralelo; uma que falha some. **Músicas de antes da #81 buscam o álbum aqui, uma vez** (substitui o `covers`).
- `GET …/cover/generated/{nº}` dá a prévia ("Sortear de novo" e ↶ são do app); `POST …/cover/upload` recebe o **corpo cru** (JPEG, PNG ou WebP pelos bytes mágicos, até `COVER_UPLOAD_MAX_BYTES` = 10 MB; sem `python-multipart`), reduz pelo ffmpeg e guarda só as grades; `PUT …/cover` aplica a escolha.
- As escolhas do Trocar capa usam o **recorte quadrado** também no painel (a prévia é quadrada); a thumb automática continua podendo ser 60×34.
- Antes da 1ª troca de uma música antiga, a capa atual vira a `cover.auto.json`.

### `app.cli covers` sai
Ele baixava de novo a thumb das músicas sem capa (0021). Já rodou no PC; o que sobra (álbum para as antigas, vídeo sem thumb) é o Trocar capa.

## Consequências
- Cada música nova faz 2 chamadas ao MusicBrainz e 1 ao CAA durante o download; o job quase não fica mais lento (a busca cabe no download).
- ~~A capa pode mudar no meio da separação (thumb → álbum); a ordem de acender muda junto.~~ Não muda mais: a capa definitiva é aplicada antes de `separating` ([0026](0026-o-som-e-led.md)). O preço é a separação poder esperar alguns segundos pela busca quando o download é curto, no máximo até o fim do `ALBUM_BUDGET_S`.
- Uma capa do álbum errada com nota alta ainda é possível; o Trocar capa resolve.
- Validado contra os serviços reais em 2026-12-02: Invisible Touch, Fragile (Roundabout), Moving Pictures (Tom Sawyer), Dark Side of the Moon (Time), Loose (Say It Right) e o disco de 2002 do Lettuce acharam o álbum certo; antes do filtro, "Roundabout" pegava um ao vivo de 2025. O CAA redireciona para `archive.org` e depois para um `dnNNNNNN.ca.archive.org` que muda por imagem: um ambiente com lista de hosts precisa liberar `*.archive.org`.
- Abrir o Trocar capa faz até 9 downloads pequenos (6 do CAA, 3 do YouTube) a cada vez; não há cache.
- Mudar o gerador muda as capas geradas já escolhidas (o nº é o mesmo, o desenho não).
