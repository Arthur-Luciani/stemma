# Design — Stemma

**Fonte da verdade visual:** o painel da direção **Impresso** (Design artifact, privado)
https://claude.ai/artifact/LepaQsZL2pTcuJckKy14u1

| Página do painel | Conteúdo |
|---|---|
| `Telas · Impresso` | Todas as telas do celular em claro e escuro, interativas (modo Play); celular deitado; Trocar capa e as capas geradas |
| `PC · Impresso` | Mixer, Biblioteca (com fila, repertório e Sobre), Adicionar, porta e volta a 1440×900 |
| `Movimento` | A porta (abrir música), os outros movimentos e a capa acendendo durante a separação |

As decisões e o porquê de cada uma estão em [`exploracao-identidade.md`](exploracao-identidade.md) (seção "Sessão 2: a direção Impresso"). O projeto antigo no Claude Design foi **descontinuado** e não é mais referência.

> **Atenção (F7 em andamento):** tokens, fonte, ícones, marca, componentes base (`frontend/src/ui/`), Biblioteca, Adicionar, a tela da música processando/falhou, a pílula, o dock, a fila e a barrinha **já são Impresso** (#69), a navegação é a da #67 ([ADR 0020](../decisions/0020-navegacao-biblioteca-inicial.md)) e as músicas têm a capa em LED da #80 ([ADR 0021](../decisions/0021-capa-em-painel-de-led.md)). As outras telas (mixer, presets, export, Sobre em tela cheia, PC) só herdam tokens, fonte e bordas; o desenho delas chega com as próprias issues da [F7](../plan/F7-impresso.md), e as seções "Telas" e "Desvios" abaixo ainda descrevem o design anterior onde não foram atualizadas. Este aviso sai no fechamento da F7.

## Marca

- Nome: **Stemma** (wordmark minúsculo `stemma`, Archivo 900 itálico, largura 112%, letter-spacing −0.02em).
- Marca: **quadrado reto de papel com borda de tinta** (6 de 100) e **4 barras** nas cores dos stems (Voz, Bateria, Baixo, Outros), alturas 46/74/58/30 de 100, base em 88. No app é o componente `Logo`/`LogoMark` (`src/ui/Logo.tsx`, cores pelos tokens, então acompanha o tema). Favicon e ícones do PWA/instalador saem de `public/favicon.svg` e `pwa/icon-maskable.svg` (cores do tema claro) via `npm run gen:icons`.
- Código de sessão: **`ST-###`** (ex.: `ST-042`), em Archivo com algarismos tabulares.

## Tokens (`frontend/src/styles/tokens.css`)

Papel creme e tinta preta; no escuro, o negativo (papel escuro, tinta creme). Os nomes antigos (`--bg-*`, `--text-*`, `--accent*`, `--line*`, `--radius-*`, `--shadow-*`, `--font-mono`) **não existem mais**; `src/styles/tokens.test.ts` acusa qualquer `var(--x)` sem declaração.

### Tema

- `:root` é o **claro**. O **escuro** vale pelo sistema (`prefers-color-scheme: dark`) ou pelo seletor **Automático / Claro / Escuro** no "Sobre o Stemma" (`data-theme` no `<html>`, salvo no aparelho em `localStorage['stemma.theme']`, `src/lib/theme.ts`).
- O `index.html` aplica o tema salvo antes do primeiro paint e tem um `theme-color` por tema; o seletor atualiza os dois.
- O bloco escuro aparece duas vezes no CSS (media query e `[data-theme='dark']`); o teste confere que são iguais.

### Cores

| Token | Claro | Escuro | Uso |
|---|---|---|---|
| `--bg` | `#f6f1e4` | `#14130f` | fundo do app, sheets |
| `--paper` | `#fffdf7` | `#1f1d18` | cartões, teclas, campos, barrinha, dock |
| `--ink` | `#14130f` | `#f3ecdc` | texto, bordas, tecla ativa (tinta cheia) |
| `--on-ink` | = `--bg` | = `--bg` | texto/ícone sobre tinta cheia |
| `--muted` | `#57524a` | `#b3ac9e` | texto secundário (7–8:1) |
| `--faint` | `#cdc6b6` | `#4a463d` | **só decorativo** (trilho, hachura, esqueleto) |
| `--faint-line` | `#b9b1a0` | `#5a554a` | tracejado de "ainda não" (vazio, lugar livre) |
| `--offset` | = `--stem-drums` | = `--stem-drums` | moldura deslocada, cursor, foco, progresso da barrinha |
| `--on-offset` | `#14130f` | `#14130f` | texto sobre o laranja (selo de versão nova) |
| `--solo` / `--solo-ink` | `#e0b43a` / `#14130f` | `#e3c46a` / `#14130f` | solo ativo |
| `--good` / `--good-soft` | `#1b6b4f` / `#dcefe6` | `#7fd1ae` / `#1d3229` | pronta, sucesso |
| `--bad` / `--bad-text` / `--bad-soft` | `#b3261e` / `#9e1f18` / `#f7e1dc` | `#f08a80` / `#f5a39b` / `#3a1f1b` | falhou, excluir, mute ativo |
| `--warn` | `#8a5a00` | `#e2b878` | aviso em texto (job ativo, yt-dlp velho) |
| `--scrim` | `rgba(20,19,15,.5)` | `rgba(0,0,0,.65)` | véu atrás de sheets e dialogs |
| `--dot` | papel a 35% | tinta escura a 45% | ponto da retícula |
| `--qr-dark` / `--qr-light` | `#14130f` / `#fffdf7` | iguais | QR code: sempre escuro sobre claro |

**Contraste AA** (conferido em `tokens.test.ts`, nos dois temas): `--ink`, `--muted`, `--good`, `--bad-text` e `--warn` sobre `--bg` e `--paper` ≥ 4,5:1; stems, `--offset`, `--bad` e as cores extras dos presets ≥ 3:1 (não-texto); `--on-ink` sobre tinta, `--solo-ink` sobre solo e `--on-offset` sobre laranja ≥ 4,5:1.

### Stems (paleta Okabe-Ito, segura para daltonismo)

| Stem | Token | Claro | Escuro |
|---|---|---|---|
| Voz | `--stem-vocals` | `#2f86c9` | `#6cb8f0` |
| Bateria | `--stem-drums` | **`#d0602f`** (antes `#c4572b`) | `#e07a4f` |
| Baixo | `--stem-bass` | `#1f9373` | `#3fb896` |
| Outros | `--stem-other` | `#9c5aa5` | `#c98bd0` |

A moldura (`--offset`) é a cor da Bateria, de propósito: uma família de cores só. Stem mutado = cor a 30% + waveform tracejada. A cor **sempre** acompanha o nome do stem e diz *qual* canal; *como* ele está (ligado/mudo) vem da forma (cheio × vazio).

### Marca dos presets ([ADR 0019](../decisions/0019-marca-dos-presets.md))

A cor do preset é uma das 4 dos stems ou uma destas extras:

| Cor | Token | Claro | Escuro |
|---|---|---|---|
| Vermelho | `--preset-red` | `#c0392f` | `#e5676f` |
| Amarelo | `--preset-yellow` | `#8c7a00` | `#d6cf5c` |
| Cinza | `--preset-gray` | `#6f695e` | `#9aa3ad` |

### Traço, moldura e textura

- **Traço** `--stroke` 3px em tinta, **cantos retos** (nenhum raio; só formas que são círculo de verdade, como o knob do pan, usam `50%`). Divisórias de listas `--divider` 2px. **Sem sombra.**
- **Moldura deslocada** `--frame` (`--offset-shift` 6px para baixo e para a direita, em `--offset`) só no **elemento principal da tela**: cartão da música, Separar, Tentar de novo, Abrir mixer. `--frame-bad` (vermelha) na falha. Componente `Frame` e `Button framed`.
- **Retícula** `--halftone` (pontos de 1,6px a cada 7px, cor `--dot`) por cima de blocos chapados: barras de progresso, blocos de cor. **Hachura** `--hatch` no mudo e em miniatura sem imagem.
- **Cursor** `--cursor-w` 4px em `--offset` com contorno de tinta `--cursor-outline` 2px, para não sumir sobre a faixa da Bateria. Faixa do loop = `--offset` a 22%.
- **Estados:** ativo = tinta cheia; mudo = papel vazio com hachura; tracejado = "ainda não".
- **Foco:** `outline` de 3px em `--offset`.

### Tipografia

- **Archivo** (variável em peso e largura), self-host em `src/styles/fonts.css` (subconjunto latin, normal e itálico, ~190 kB) e no precache do PWA: funciona offline. Substitui Sora e IBM Plex Mono.
- **Negrito itálico largo** (900, largura 112%) só em títulos, nome da música e tempo; **controles retos** (o pause em itálico parecia "//"). Tempo, `ST-###` e métricas usam `font-variant-numeric: tabular-nums`.
- Escala: display 30/900 itálico · title 22/900 itálico · body 16/400 · label 13/700 · forte 800 · número grande 64/900 itálico · número 28.
- Ícones: **Material Symbols Sharp** (cantos retos, peso 600, mesmos nomes), via `<link>` do Google Fonts.
- Sem caixa alta em botões.

### Espaçamento e toque
- Espaço: 4 · 8 · 12 · 16 · 24 · 32 · 48.
- Alvo de toque mínimo: 44px.

## Componentes base (`frontend/src/ui/`)

| Componente | Especificação resumida |
|---|---|
| Button | 44px (lg 60px), peso 800; `primary` = tinta cheia; `secondary` = papel + borda de tinta; `ghost`; `danger` = borda `--bad` + `--bad-text`; `destructive` = fundo `--bad`; `iconOnly` 44×44 quadrado; `framed` põe a moldura deslocada |
| Frame | cartão de papel com borda 3px e moldura deslocada (`tone="bad"` vermelha) |
| Logo / LogoMark | marca do painel em SVG, cores pelos tokens |
| SegmentedControl | `segmented`: régua de teclas encostadas com divisória de tinta, ativa = tinta cheia; `chips` (celular): teclas de 40px (alvo 44) roláveis |
| StatusChip | marca quadrada de 10px + texto na cor do estado: cheia (pronta, falhou), vazia (rascunho, na fila), meia (baixando, separando) |
| TextField | papel, borda 3px, 52px (48 no desktop), foco laranja |
| ProgressBar | borda 2px, preenchimento tinta com retícula; `thin` (4px, sem borda) e `lg` (52px, borda 3px) |
| Spinner | quadrado de tinta girando com um lado aberto |
| Switch | chave quadrada: desligada = papel vazio, ligada = tinta |
| Toast | papel + borda 3px; ação sublinhada |
| Dialog / Modal | papel + borda 3px, sem raio nem sombra, título 22/900 itálico |
| BottomSheet | fundo `--bg`, borda de topo 3px, alça 44×5 em tinta; ações em linhas com divisória |
| Menu | papel + borda 3px, itens de 44px, divisória de tinta; destrutivo em `--bad-text` |
| Skeleton, EmptyState, ErrorState | esqueleto em `--faint`; vazio com borda tracejada e as 4 barras apagadas |

## Telas

### Desktop (1440×900)
- **Topbar** 60px, sem abas ([ADR 0020](../decisions/0020-navegacao-biblioteca-inicial.md)): logo + `stemma` (vai para a Biblioteca, `/`); à direita, aviso de versão nova, Sobre, yt-dlp, Abrir no celular e **+ Adicionar** (tinta cheia com moldura, `/add`).
- **Mixer**: cabeçalho (título 26/600 + editar, artista · código · duração · data) e presets em segmented à direita. Transport em barra 64px: início, −5s, play 48px accent, +5s, tempo `1:12.4 / 3:41.0`, loop A–B (chip accent-soft com intervalo), LUFS/dBTP, botão **Exportar** que abre **popover** (formato WAV/MP3, progresso do export atual, lista "Anteriores" com Baixar). Régua de tempo. 4 lanes de 136px: cabeçalho 280px (ponto de cor, nome, M, S, Vol com %, Pan com valor) + waveform na cor do stem (parte já tocada opaca, restante a 35%). Região A–B destacada e playhead branco atravessando as lanes. Rodapé com dicas de atalho: `Espaço` play · `← →` 5s · `1–4` mute · `⇧1–4` solo · `A / B` marcar loop.
- **Adicionar** (`/add`, antes Descobrir): título "Adicionar", busca 60px com dica de colar link; lista de resultados (thumb 128×72 com duração, título, canal; selecionado com borda accent). À direita, card "Passo 2 de 2 · Confirme artista e título": artista com indicação "já usado · N sessões", título, texto "Vai entrar como ST-046, 2º na fila", botão Separar.
- **Biblioteca**: título + contagem, busca (`/` foca), filtros segmentados (Todas, Prontas, Em andamento · N, Rascunhos, Falhou), ordenação; tabela Código · Música · Estado · Duração · Criada · ações (ação principal contextual: Abrir mixer / Acompanhar / Continuar / Tentar de novo, + menu ⋯ com Editar artista e título, Reprocessar, Excluir…).
- **Dock de processamento** expandido: job atual com barra, etapa, % e ETA, Cancelar; fila com posição.

### Celular (390×844)
- **Navegação** ([ADR 0020](../decisions/0020-navegacao-biblioteca-inicial.md)): sem bottom nav. A Biblioteca (`/`) é a tela inicial. No pé fica uma **linha fixa** com a **pílula de processamento** (abre o sheet) e, só na Biblioteca, o **Adicionar** (tinta cheia, moldura, 56px) à direita; a barrinha fica acima dela. O mixer é tela cheia, sem a linha.
- **M1 Adicionar** (`/add`): "‹" (volta para a Biblioteca) + título "Adicionar", busca com botão colar. Vazio, só a busca.
- **M2 Resultados**: lista tocável.
- **M3 Identidade**: bottom sheet com o vídeo escolhido, artista com autocomplete (artistas já usados + contagem), título, previsão "1 job na frente · pronto em ~2 min", botão Separar.
- **M4 Processamento**: sheet com etapas (Baixado → Separando 62% → Pronto), ETA, Cancelar; fila; job falho com Tentar de novo/Descartar; job pronto com Abrir mixer.
- **M5 Biblioteca**: busca, filtros, cards de sessão com chip e ⋯ (abre bottom sheet de ações).
- **M6 Exportar**: resumo da mixagem (preset, LUFS, níveis por stem), formato WAV / MP3 320, progresso, exports anteriores com tamanho e download.
- **Mixer** — variações:
  - **Mixer A (simples, #74)**, a tela do mixer em pé, painel "Telas · Impresso" (`Mixer (modo prática)`): ‹ e ⋯ no topo; **visor com moldura** (capa 44, título 22/900 itálico, artista · `ST-###`, tempo 64/900 itálico + total 22, onda 52px em tinta com cursor laranja e alça de 20×14, **sem loop**: arrastar move só o cursor e o seek acontece ao soltar); "Presets" + link **Mixagem** e **3 teclas de 92px** (tinta cheia na ativa, marca e nome em até 2 linhas); "Ir para" com os trechos em **grade 2×2** de 56px (número em quadrado de 26px, nome e início; o atual em papel com o número em `--offset` e "· agora"; tocar pula sem ligar loop); transporte com −5 e +5 de 84×80 com borda e play em tinta ocupando o resto (80px). Sem rolagem a 390×844.
  - **1d Console vertical**: 4 channel strips com faders ~230px, pan como knob, M/S; waveform única do mix + transport embaixo (não implementado).
  - **1e Lanes compactas**: faders horizontais quase da largura da tela, M/S sempre visíveis; toque no pan abre ajuste fino; transport em gaveta fixa na zona do polegar. Até a #75, é a **Mixagem** do mixer A.
  - **1f Modo prática** (substituído pelo mixer A na #74): tempo 44px, play 104px, presets 72px, loop A–B arrastando na timeline; botão "Ajustar" abria o 1e.
  - **1g Paisagem**: console horizontal (até a #84).

## Mini player (barrinha de reprodução global)

Fonte: `docs/design/mini-player.md` (o `MiniPlayer.dc.html` ficava no projeto antigo do Claude Design, descontinuado; na direção Impresso é a barrinha). Aparece em todas as telas **fora do mixer**; tocar na barra (fora dos botões) abre `/sessions/:id/mix`. Decisão de arquitetura: [ADR 0017](../decisions/0017-player-global.md).

| Item | Valor |
|---|---|
| Altura | 64 (celular retrato, desktop) · 52 compacta (paisagem) |
| Fundo / borda | `--paper` · borda 3px `--ink` · sem raio nem sombra |
| Padding / gap | 10 nas pontas (compacta 8) · miniatura↔texto 12 · entre botões 4 |
| Miniatura | capa em LED 40×40 com contorno de tinta de 2px (compacta 36), em cor ou cinza pelo estado ([ADR 0021](../decisions/0021-capa-em-painel-de-led.md)) · sem capa: papel + 4 barras dos stems |
| Título / artista | Archivo 15/800 itálico `--ink` · 13/400 `--muted` · 1 linha, ellipsis |
| Tocar / Pausar | tecla quadrada de 44 em tinta cheia, ícone 28 em `--on-ink` |
| Fechar player | 44 ghost, ícone `close` 22 `--ink` |
| Progresso | 4px na base · preenchimento `--offset` (`--muted` carregando) via `--progress` |
| Posição celular | fixed · inset 12 · acima da linha de pé (`--foot-offset`) + safe area + 12; sem nada na linha, no pé |
| Posição paisagem | à direita, max-width 420 (a linha de pé também) |
| Posição desktop | fixed · left 24 · bottom 24 · width 360 (o dock de processamento fica à direita) |
| z-index | barrinha 20 (`--z-player`) · linha de pé (pílula/Adicionar) e dock 21 (`--z-dock`) · topbar 30 (`--z-nav`) |
| Empilhamento no celular | safe area → 12 → linha de pé 56 (pílula \| Adicionar) → 8 → barrinha 64 → toast (`--foot-offset` + `--player-offset`) |
| Estados | tocando `pause` · pausada `play_arrow` · carregando spinner + `aria-busy` |
| A11y | `<section aria-label="Player">` · link "Abrir mixer: {título}, {artista}" · "Tocar"/"Pausar", "Fechar player" · `role="progressbar"` sem aria-live |
| Foco | `:focus-visible` outline 3px `--offset`, offset 2 · ordem: barra → play → fechar |
| Entrada | translateY(100%→0) + opacity, 240ms `cubic-bezier(.2,.8,.2,1)` · reduced motion: só opacity, 120ms |

Reservado para a fila (#45): um botão "próxima" de 44 entre Tocar/Pausar e Fechar; a altura não muda.

## Decisões pendentes

- [x] **Mixer no celular** (decidido na F4a, 2026-10-05): **1f (Modo prática) é a tela inicial do mixer**; "Ajustar" abre **1e (Lanes compactas)**; ao girar para paisagem, **1g**. Na F7 (#74), o 1f virou o **mixer A**, e o "Ajustar" virou o link **Mixagem** (ainda o 1e, até a #75).
- [x] **Identidade visual** (#66, #69): direção **Impresso**, decidida em 2026-11-28 e implementada na F7 ([exploracao-identidade.md](exploracao-identidade.md), seção "Sessão 2").

## Funcionalidades que o design adicionou ao escopo

Todas já refletidas nas fases (`docs/plan/`):
- Export em **WAV ou MP3 320**, com tamanho do arquivo e LUFS do export.
- **Loop A–B** (marcar com teclas A/B ou arrastando na timeline).
- Autocomplete de artista com **contagem de sessões** por artista.
- **Posição na fila e ETA** por job; **Cancelar** job; **Descartar** job falho.
- **Duração** da faixa na biblioteca e no mixer.
- Biblioteca com filtros por estado **com contagem** e ordenação.
- Atalhos de teclado (desktop).
- ~~"Continuar de onde parou" (sessões recentes) no Descobrir.~~ Saiu na #67: a Biblioteca, ordenada por recentes, é a tela inicial.

## Desvios

Feitos na F3 (frontend fora do mixer), de propósito:

- **Sem "Vai entrar como ST-046"** no card de identidade do desktop. A API só gera o código no `POST /api/sessions`, e não há como prevê-lo antes. O card mostra só a previsão de fila, como o M3 do celular já fazia. O código aparece no toast "ST-046 entrou na fila".
- **Previsão de fila** é "N jobs na frente · começa em ~X" (X = maior ETA entre os jobs ativos) ou "Fila livre · começa agora", e não "pronto em ~2 min". O backend não estima a duração de um job que ainda não existe.
- **`/sessions/:id` (detalhe/acompanhar)** não tem tela no design. É uma página simples feita com peças existentes:
  - o cabeçalho do mixer (título, artista · `ST-###` · duração · data) + chip de estado;
  - o card de job do sheet M4 (etapas, ETA, Cancelar);
  - para rascunho, o formulário de identidade + Separar (é para onde aponta "Continuar"); para falha, a mensagem + Tentar de novo; para pronta, Abrir mixer.
- **"Duplicar"** saiu do menu ⋯ e do sheet de ações (decisão da F1).
- **Filtros no celular**: a pílula visível tem 36px, como no M5, mas o alvo de toque é de 44px.
- **Ordenação no celular**: o M5 não mostra ordenação. Ela aparece como um menu "Mais recentes ▾" abaixo dos filtros.
- **Logo no celular**: só aparece no topo da Biblioteca (desde a #67). As outras telas começam pelo título.
- **"Colar link"** é um botão (ícone + texto no desktop) no lugar da dica `⌘V`. No Windows o atalho seria Ctrl+V, e o botão funciona igual nos dois.

Feitos na F4b (mixer e export), de propósito:

- **Mixer no celular é tela cheia**: sem a navegação (hoje a linha de pé, antes a bottom nav) e sem a pílula de processamento, como no 1e/1f/1g/M6. Para sair, use o "‹" do cabeçalho (ou o back do Android).
- **1e: ícone de editar no lugar do ⋯.** O menu só teria "Editar artista e título", então o atalho vai direto.
- **Desktop: botões A e B (e ×) ao lado do chip de loop.** O design só mostra o chip. Os botões deixam marcar o loop sem teclado. Arrastar nas lanes também marca o loop, como na timeline do celular.
- **1f: sem botões A/B.** O loop é marcado arrastando na waveform. Sem loop, o chip fica apagado e o texto ao lado ensina o gesto.
- **Export**: o formato começa em **MP3 320** (o design mostra WAV): é o arquivo mais leve para baixar no celular. O popover e o M6 ganharam um botão explícito "Exportar MP3 320". O design mostra só o seletor e o progresso.
- **LUFS/dBTP do transport e do resumo do M6 são do áudio original** (medidos no processamento). O LUFS da mixagem aparece em cada export pronto, na lista "Anteriores".
- **1g (paisagem)**: nome do stem numa linha e knob de pan com o valor na de baixo (no design ficam lado a lado e o nome não cabe). Os presets quebram linha em vez de rolar, para todos e o "Personalizado" ficarem à vista. Há uma linha de loop A–B (o design não tem) e a waveform ocupa o espaço livre.
- **Stem mudo no celular**: apaga nome, valor e fader, mas não os botões M/S (no design o card inteiro fica a 55%). Assim o M ativo continua legível.
- **Desktop = 900px de largura e 600px de altura.** O celular deitado fica no layout de celular (no mixer, o 1g), e não no desktop espremido. Abaixo de 1180px de largura, o transport do desktop esconde LUFS/dBTP.

Feitos na F5 (PWA), de propósito:

- **Ícone maskable** (`frontend/pwa/icon-maskable.svg`): fundo de papel cheio, sem a borda de tinta, com as 4 barras na zona segura. O Android recorta no formato do launcher; a borda ficaria cortada. O ícone "any" (192/512) e o favicon são a marca com borda, como no design. O `apple-touch-icon` usa a versão maskable (o iOS não aceita transparência).
- **Splash do Android** = `background_color` creme (`--bg` do tema claro) + ícone 512 + nome (gerada pelo Chrome a partir do manifest). Sem splash própria no iOS (exigiria uma imagem por tamanho de iPhone).
- **Modo app**: instalado, o app não seleciona texto ao segurar, não abre o menu do toque longo e não dá zoom com dois dedos. No navegador nada disso muda.


Feitos na F5b (instalador), de propósito:

- **"Abrir no celular" (só desktop)**: não há tela no design. É um botão só com ícone (`qr_code_2`, *ghost*) no canto direito da topbar, que abre um Dialog com o QR code do endereço atual, a dica de instalar o app e o endereço em mono. Se o app foi aberto por `localhost`/`127.0.0.1`, o Dialog explica que esse endereço só funciona no PC, em vez de mostrar um QR que não abre nada.
- **QR code escuro sobre claro** (`--qr-dark` tinta sobre `--qr-light` papel, iguais nos dois temas): no tema escuro, a única área clara do app. QR invertido (claro sobre escuro) falha em parte das câmeras.
- **Fora do app**: o ícone da bandeja do Windows (`installer/tray`) e as telas do instalador usam o ícone da marca e os controles nativos do Windows, sem os tokens.

Feitos na F5c (atualizar pelo app), de propósito:

- **Aviso de versão nova do servidor** não tem tela no design. Ele usa peças existentes (decidido com o usuário):
  - desktop: chip discreto na topbar, à esquerda do QR (pílula `surface` com borda `line`, ponto `accent` e "vX.Y.Z disponível"; alvo de 44px);
  - celular: faixa fina no topo da Biblioteca (até a #67, também do Descobrir) (card `surface`, ponto `accent`, "Stemma vX.Y.Z disponível" e botão **Ver**);
  - durante a atualização, os dois mostram um spinner e "Atualizando…".
- **"Ver"** abre um Dialog (desktop) ou BottomSheet (celular) por `?atualizacao=1`, com:
  - "Instalada vX → Nova vY" em mono;
  - **Novidades** (seções do release-please em PT-BR, sem links nem hashes de commit);
  - "O Stemma fica fora do ar por ~1 min enquanto atualiza.";
  - **Agora não** e **Atualizar** (primary). A própria tela é a confirmação.
- **Estados do dialog/sheet**:
  - "Atualizando…" com spinner;
  - sucesso (caixa `good-soft`): "Stemma atualizado para a vX.Y.Z." + dica de tocar em Recarregar;
  - falha (caixa `bad-soft`, "Não deu certo"): motivo + "A vX continua no ar.", e o botão continua para tentar de novo;
  - com job ativo: botão desabilitado e aviso em `warn-text`.
- Não confundir com o toast "Nova versão disponível · Recarregar" do PWA, que aparece depois que o servidor já atualizou.

Feitos na #44 (barrinha de reprodução), de propósito:

- **Paisagem**: a barrinha compacta fica **à direita**, acima da linha de pé (desde a #67, sem bottom nav).
- **Sem animação de saída**: a barrinha entra com a animação do design, mas some na hora ao fechar (a saída de 180 ms exigiria atrasar o unmount).
- **Fim da música**: a barrinha fica com o play e o progresso cheio, como o mixer; o design pedia `--progress: 0`. Tocar de novo recomeça do início.
- **Desktop < 820px** não existe: o desktop do app começa em 900×600, então a regra de empilhar sob o dock não foi implementada.

Feitos na #69 (linguagem Impresso), de propósito:

- **Seletor de tema** (Automático / Claro / Escuro) no "Sobre o Stemma" atual, abaixo da versão. O painel não tem seletor; o usuário pediu, e o Sobre em tela cheia (#83) herda a seção.
- **Adicionar** sem ▶ de prévia nem etiqueta do tipo de vídeo (#79). O nome, a rota `/add` e a navegação nova vieram com a #67.
- **Miniatura do YouTube** com borda de tinta no Adicionar; escolhida = contorno laranja de 4px. A capa em LED (#80) fica para as músicas, não para os resultados da busca.
- **Tela da música processando/falhou**: cartão com moldura (vermelha na falha) com o cabeçalho, a % grande, a barra com retícula, as 3 etapas em células e Cancelar com borda vermelha; na falha, "Falhou" grande, o motivo numa caixa `--bad-soft` e **Tentar de novo** com moldura. Ainda **não** é o esqueleto do mixer (presets tracejados, "Ir para"): isso vem com a #92. "Escolher outro vídeo" é da #82.
- **Biblioteca no celular**: logo + `stemma` no topo e o título só para leitor de tela; a contagem vai para o placeholder da busca ("Buscar em N sessões"). Mantém os filtros e a ordenação atuais (os filtros compactos são da #78). As linhas ganharam a capa em LED na #80.
- **Etapas no dock do PC**: células mais baixas e sem o ✓, para "Separando 62%" caber nos 340px.
- **Mixer, export, presets, update, yt-dlp, disco e QR** só trocaram tokens, fonte, bordas e o cursor: o desenho Impresso deles vem com as issues de cada um.
- **Fora do app**: a janela da bandeja (`installer/tray`) e o QR gerado pelo instalador (`installer/qr.py`) ainda usam as cores do tema escuro antigo; o ícone (`installer/stemma.ico`) já é o novo. Ficam para o fechamento da F7.

Feitos na #67 (navegação, [ADR 0020](../decisions/0020-navegacao-biblioteca-inicial.md)), de propósito:

- **Adicionar só na Biblioteca** (celular): é a ação da tela inicial, como no painel. Nas outras telas, a linha de pé só tem a pílula.
- **Pílula estreita**: ao lado do Adicionar ela mostra só o ícone, a % e o ETA (o nome some abaixo de 240px de largura), como a pílula do painel ("62% · 1 na fila").
- **Placeholder da busca**: "Buscar em N sessões ou colar link" (o painel diz "músicas"; o app ainda chama de sessão em toda parte). No PC: "Buscar artista ou título, ou colar link".
- **Sem resultado**, a Biblioteca oferece "Buscar "q" no YouTube" (o painel não mostra esse estado).
- **Toast depois de Separar** sem "Acompanhar": a tela da música já abre.
- **`/add` no PC** continua uma página com as duas colunas de antes; o painel sobre a Biblioteca escurecida (com Esc) é da #85.
- **Avisos do topo no celular** (versão nova, yt-dlp) continuam como faixas, agora só na Biblioteca; o chip "v1.9 disponível" no cabeçalho é da #83.

Feitos na #80 (capa em painel de LED, [ADR 0021](../decisions/0021-capa-em-painel-de-led.md)), de propósito:

- **Onde aparece**:
  - linha da Biblioteca no celular, 44px à esquerda, dentro do link;
  - tabela do PC, coluna de 36px entre Código e Música (a ordem das colunas do painel é da #85);
  - barrinha (40/36);
  - tela da música, 44px ao lado do título;
  - cabeçalho dos mixers (44; 36 no 1g);
  - fila (`JobCard`, 36);
  - dock recolhido (36).
- **Mixer do PC com 44px**, e não os 72 do painel: o cabeçalho novo do PC é da #85.
- **Fila e dock**: a capa entra no lugar do ✓ (pronta) e do ! (falhou) e do spinner do dock recolhido; o estado continua no texto e na cor. A pílula do celular mantém o ícone de estado, como no painel.
- **Sem capa** (vídeo sem thumb, música antiga antes do `covers`): o ícone do app (papel + 4 barras dos stems), como o "logo" do componente do painel.
- **Adicionar** continua com a thumb crua do YouTube (resultados da busca), e o **Media Session** (tela de bloqueio) também.
- **Acender**: anima ~400 ms entre dois avisos de progresso (chegam a cada ~0,5 s); ao abrir uma tela, a capa já aparece no progresso atual, sem animar do zero.

Feitos na #74 (mixer simples no celular em pé), de propósito. Recorte da F7, que tem a #74 antes da #73 (trechos) e da #76 (Na Mixagem):

- **Ir para vazio até a #73**: a grade (`JumpGrid`) já recebe a lista de trechos, mas o mixer passa uma lista vazia. No lugar dela fica um quadro tracejado ("Os trechos que você marcar aparecem aqui") com a altura da grade 2×2. O link **Trechos e loop** só aparece com a #73.
- **As 3 teclas** são os 3 primeiros presets com "Mostrar no seletor", na ordem do usuário, e não "Original + 2 escolhidos" (isso é o "Na Mixagem" da #76). Com menos de 3, a sobra fica tracejada. Um preset ativo fora das teclas, ou o **Personalizado**, aparece em texto apagado ao lado de "Presets" (o painel não mostra esse caso).
- **Mixagem** abre o 1e atual (`?view=ajustar`, com Mais, Salvar e Gerenciar) até a #75.
- **Loop**: abrir o mixer A desliga o loop salvo (vai `null` para o servidor). Até a #73, no celular em pé, o loop é marcado arrastando na gaveta do 1e e some ao voltar para o A. O 1g e o PC continuam com o loop como antes.
- **⋯** abre um sheet com Exportar mixagem e Editar artista e título (o painel só mostra o botão).
- **Marca do preset**: a da #62 (ícone ou barrinhas, na cor), e não só as mini-barras do painel, até a #76 trocar em todos os seletores.
- **Onda**: uma só, a do mix, com os níveis atuais, em tinta (tocado cheio, resto a 28%). Sem as divisões dos trechos até a #73.
- **Sem movimento**: a tinta entrando no preset ou trecho ativo (140 ms) e o afundar dos botões ficam com a #68.

Feitos na #62 (marca dos presets), de propósito, sem tela no design ainda:

- **Marca** = quadrado de 26px (raio 7) antes do nome do preset em todos os seletores, no "Mais" e no gerenciador. Com ícone: o ícone (Material Symbols, preenchido) na cor do preset. Sem ícone: 4 barrinhas com o volume de cada stem nas cores dos stems (mudo = traço no pé). Com cor: fundo = 22% da cor sobre `surface` (opaco, para não sumir no preset ativo âmbar); sem cor: fundo `soft`.
- **Nome**: nas pílulas, até 128px com reticências; na grade do 1f, até 2 linhas; no "Mais" e no gerenciador, até 2 linhas.
- **1f sem o ✓ no preset ativo**: com a marca, o nome não cabia na coluna; o preenchimento âmbar já marca o ativo.
- **Editar** (antes "Renomear") no menu ⋯ do gerenciador abre o mesmo diálogo de salvar com nome, grade de ícones (44px, "Sem ícone" primeiro, mostrando as barrinhas) e cores (bolinhas de 26px em alvos de 44px, "Sem cor" tracejado primeiro).

Feitos depois, no gerenciador de presets (celular e gaveta do desktop):

- **Linha em duas linhas**: em cima a marca, o nome (até 2 linhas, quebrando entre palavras), as barrinhas do mix e o ⋯; embaixo a descrição (até 2 linhas, em vez de cortar no primeiro stem), Aplicar e a chave "Mostrar no seletor". Numa linha só, no celular de 360px, sobravam uns 60px para o nome.
- **Sem o selo "Ativo"**: o "✓ Aplicado" no lugar do botão já marca o preset ativo.
