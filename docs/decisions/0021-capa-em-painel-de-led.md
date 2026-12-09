# 0021: Capa em painel de LED: grade gerada no pipeline, desenhada no app

- **Status:** aceita (2026-11-30); o Media Session passou à capa em LED na #195 (2026-12-09); a origem da imagem e o backfill foram revistos pela [0025](0025-origem-da-capa-e-capa-gerada.md) (2026-12-02)
- Issue [#80](https://github.com/Arthur-Luciani/stemma/issues/80), item 3 da [F7](../plan/F7-impresso.md). Desenho: painel Impresso, componente "Capa em LED" (Telas), "Acender a capa" (Movimento) e PC; porquês em [`exploracao-identidade.md`](../design/exploracao-identidade.md), seção "Capa em painel de LED".
- Segue a [0004](0004-pipeline-via-subprocess.md) (trabalho pesado via subprocess) e a [0010](0010-pipeline-de-audio.md) (layout do `STORAGE_ROOT`). A capa do álbum, a capa gerada e "Trocar capa" são da #81; o painel grande na porta é da #68.

## Contexto

A thumb do YouTube crua não combina com o app e traz faixas pretas: nas laterais dos vídeos "Topic" (capa quadrada num quadro 16:9) e em cima e embaixo do `hqdefault.jpg` (4:3). O design traduz a capa num painel de LED. O ícone tem 16×16 LEDs: cinza enquanto a música não está pronta, acendendo espalhado durante a separação e em cor no fim. O painel grande da porta tem 48×48, ou 60×34 se a capa for larga.

Até aqui o servidor guardava só o `thumbnail_url` vindo da busca, e a barrinha carregava a imagem direto do YouTube.

## Decisão

### De onde vem a imagem
- **A thumb é baixada no mesmo yt-dlp do áudio**, com `--write-thumbnail` para `raw/cover.<ext>`. É a melhor thumb do vídeo, com os mesmos cookies e runtimes. Uma falha na thumb é só aviso do yt-dlp.
- **A imagem é lida pelo ffmpeg** (`Ffmpeg.decode_image`), que já é obrigatório. Ele decodifica webp/jpg/png e reduz para 192px de largura em RGB bruto, num subprocess com timeout, como os peaks. **Nenhuma dependência nova.**
- O resto é Python puro em `app/pipeline/cover.py`:
  - **corta as faixas pretas** das bordas: linha ou coluna com ≥ 95% de pixels de luminância < 24. Só corta um eixo se as duas faixas dele existirem, tiverem ≥ 2% do lado, forem parecidas (diferença ≤ 4%) e não chegarem a um terço do lado. Assim, uma capa escura com o desenho fora do centro não perde o fundo, e uma imagem toda preta fica como está;
  - **ícone** 16×16: recorte quadrado central e média por área;
  - **painel** 60×34 se a imagem cortada tiver proporção ≥ 1,5, senão 48×48, também por média de área.

### O que se guarda
- **A cor média crua** (sRGB, 3 bytes por LED, linha a linha). O tratamento de LED (reforço de cor, 7 níveis por canal, LED apagado no quase preto, cinza pela luminância) é do frontend. Mudar o visual não pede gerar nada de novo, nem um backfill pela rede.
- **Ícone no banco**: coluna `sessions.cover` (base64 de 768 bytes, ~1 KB). Ele vem no `SessionOut`, e por isso na lista, nos jobs e nos eventos do `/ws`, sem request extra. O banco continua a fonte da verdade.
- **Painel em arquivo**: `sessions/<id>/cover.json` (`{"cols", "rows", "rgb": base64}`), em caminho fixo relativo ao `STORAGE_ROOT` (`Storage.cover_panel`), como os peaks. Ele já é gerado agora; desde a #68 ([ADR 0024](0024-movimento.md)) é servido em `GET /api/sessions/{id}/cover.json`, para a porta. Sai junto com a pasta da sessão, e o `cleanup` não toca nele.

### Quando
- **Logo depois do download e antes de separar**: o ícone cinza já existe quando os LEDs começam a acender.
- **Falha na capa nunca falha o job**: sem thumb, imagem ilegível ou erro do ffmpeg viram um aviso no log, e a sessão fica sem capa. O cancelamento continua passando.
- Reprocessar troca a capa só se gerar uma nova.
- O pipeline falso (`STEMMA_FAKE_PIPELINE`) inventa uma grade a partir do título, para o dev ver o acender.

### Sessões que já existiam
> Revisto na [0025](0025-origem-da-capa-e-capa-gerada.md): o `covers` saiu depois de rodado no PC; as músicas antigas buscam a capa do álbum no Trocar capa.

Migration não usa rede. A `0007` só cria a coluna, e as sessões antigas ficam com o ícone do app (papel + 4 barras dos stems) até rodar `python -m app.cli covers`. O comando (`CoverBackfillService`):
- baixa só a thumb (`--skip-download --write-thumbnail`) das sessões sem capa e sem job andando, com 1 s entre uma e outra;
- gera as grades como o pipeline e apaga a pasta temporária;
- erro numa sessão não para as outras;
- pode rodar com o app no ar. Como roda em outro processo, os clientes abertos veem a capa no próximo carregamento da lista.

### No app
- `LedCover` (`src/ui/`) desenha num `<canvas>` de 16×16 ampliado com `image-rendering: pixelated`, com a trama e o contorno de tinta em CSS. As cores fixas do "hardware" são tokens (`--led-back`, `--led-grid`), e as fórmulas ficam em `ledGrid.ts` (o antigo `ledCover.ts`, renomeado porque só diferia do `LedCover.tsx` na maiúscula e quebrava o build no Windows).
- **Estado → capa** (`coverProps`): `ready` em cor; `separating` em cinza com `progress/100` dos LEDs acesos; o resto em cinza. Download e preparo do mixer não acendem.
- **Ordem de acender**: Fisher–Yates com mulberry32, semeado pelo hash (FNV-1a) do próprio ícone. A mesma capa acende sempre na mesma ordem, sem guardar nada.
- **O React não anima**: o canvas só redesenha quando as props mudam. Quando o progresso sobe, um `requestAnimationFrame` de ~400 ms leva a contagem do valor na tela ao novo e para. Ao abrir uma tela, o ícone já aparece no progresso atual. Os últimos 4% acesos clareiam até 45%. Com `prefers-reduced-motion`, a troca é direta e sem brilho.
- O Adicionar (resultados da busca) ~~e o Media Session (tela de bloqueio)~~ continua com a thumb crua (`thumbnail_url`). Desde a [#195](https://github.com/Arthur-Luciani/stemma/issues/195), o **Media Session** (notificação do Android e tela de bloqueio) mostra a **capa grande em LED** (48×48, a do acompanhamento) com moldura de tinta e trama, desenhada no app num canvas de 512 px (`ui/ledArtwork.ts`) e passada como PNG (`data:`); sem painel, o ícone em blocos; sem capa, o ícone do app (`pwa-512x512.png`). Assim ela acompanha a capa escolhida no Trocar capa.

## Consequências
- Cada job de processamento faz duas chamadas curtas a mais ao ffmpeg e grava ~7 KB a mais no disco.
- `SessionOut` cresce ~1 KB, e cada evento de progresso também.
- ~~As músicas antigas precisam do `covers` uma vez depois da atualização.~~ O `covers` rodou no PC e saiu na #81 ([0025](0025-origem-da-capa-e-capa-gerada.md)). Vídeos que saíram do YouTube ficam com o ícone do app até o Trocar capa.
- Thumbs montadas pelo canal (capa + vinil + texto) não dão para cortar e viram LED como estão.
- A #81 pode trocar a origem da imagem (capa do álbum, quadros do vídeo, capa gerada) sem mudar o formato guardado. A #68 expôs o `cover.json` (ADR 0024).
