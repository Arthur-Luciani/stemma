# Design — Stemma

**Fonte da verdade visual:** o painel da direção **Impresso** (Design artifact, privado)
https://claude.ai/artifact/LepaQsZL2pTcuJckKy14u1

| Página do painel | Conteúdo |
|---|---|
| `Telas · Impresso` | Todas as telas do celular em claro e escuro, interativas (modo Play); celular deitado; Trocar capa e as capas geradas |
| `PC · Impresso` | Mixer, Biblioteca (com fila, repertório e Sobre), Adicionar, porta e volta a 1440×900 |
| `Movimento` | A porta (abrir música), os outros movimentos e a capa acendendo durante a separação |

As decisões e o porquê de cada uma estão em [`exploracao-identidade.md`](exploracao-identidade.md) (seção "Sessão 2: a direção Impresso"). O projeto antigo no Claude Design foi **descontinuado** e não é mais referência.

> **Atenção:** o restante deste arquivo descreve o design **implementado hoje** (antes do Impresso: Sora, cantos arredondados, tokens abaixo). Ele vale até as issues da direção Impresso serem implementadas; cada uma deve atualizar a seção correspondente aqui (tokens, componentes, telas) no mesmo PR. Se a implementação divergir do design de propósito, registre na seção **Desvios**.

## Marca

- Nome: **Stemma** (wordmark minúsculo `stemma`, Sora 600, letter-spacing −0.02em).
- Ícone: quadrado arredondado `bg-base` com borda `line` e **4 barras verticais** nas cores dos stems (Voz, Bateria, Baixo, Outros), alturas ≈ 46/84/62/30 de 160. Variantes 512/192 (PWA), 64, 32, 16 (favicon).
- Código de sessão: **`ST-###`** (ex.: `ST-042`), sempre em IBM Plex Mono.

## Tokens

### Cores (tema escuro, padrão)

| Token | Valor | Uso |
|---|---|---|
| `--bg-base` | `#121416` | fundo do app |
| `--bg-canvas` | `#0d0f11` | fundo externo / atrás do app |
| `--bg-surface` | `#1a1d21` | cards, lanes, painéis |
| `--bg-soft` | `#242931` | inputs, botões secundários, hover |
| `--bg-raised` | `#2c323b` | sheets, dialogs, popovers, toasts, dock |
| `--bg-raised-2` | `#3a414b` | item ativo dentro de raised, segmented ativo neutro |
| `--text-strong` | `#eceff3` | títulos, valores |
| `--text-body` | `#c2c8d0` | texto |
| `--text-muted` | `#9199a3` | rótulos, metadados |
| `--line` | `#323840` | bordas |
| `--line-strong` | `#4c5560` | bordas de controle, trilhos |
| `--accent` | `#c18a3a` | **uma** ação principal por tela: play, Separar, preset ativo, Baixar |
| `--accent-ink` | `#17120a` | texto sobre accent |
| `--accent-text` | `#eec07a` | texto/ícone em accent sobre fundo escuro |
| `--accent-soft` | `rgba(193,138,58,.16)` | fundo de chip/estado ativo âmbar |
| `--good` / `--good-text` / `--good-soft` | `#5ba17a` / `#8fd0aa` / `rgba(91,161,122,.16)` | pronta, sucesso |
| `--warn` / `--warn-text` / `--warn-soft` | `#bc9050` / `#e2b878` / `rgba(188,144,80,.16)` | processando |
| `--bad` / `--bad-text` / `--bad-soft` | `#ba6b78` / `#eaa6b1` / `rgba(186,107,120,.16)` | erro, excluir, mute ativo |
| `--bad-ink` | `#1d0f12` | texto sobre bad |
| `--solo` / `--solo-ink` | `#e3c46a` / `#1c1606` | solo ativo |

### Stems (paleta Okabe-Ito, segura para daltonismo)

| Stem | Token | Escuro | Claro |
|---|---|---|---|
| Voz | `--stem-vocals` | `#6cb8f0` | `#2f86c9` |
| Bateria | `--stem-drums` | `#e07a4f` | `#c4572b` |
| Baixo | `--stem-bass` | `#3fb896` | `#1f9373` |
| Outros | `--stem-other` | `#c98bd0` | `#9c5aa5` |

Stem mutado = cor a 30% de opacidade + waveform tracejada. A cor **sempre** acompanha o nome do stem.

### Marca dos presets ([ADR 0019](../decisions/0019-marca-dos-presets.md))

A cor do preset é uma das 4 dos stems ou uma destas extras (sem o dourado do `--accent`, que é o preset ativo):

| Cor | Token | Escuro |
|---|---|---|
| Vermelho | `--preset-red` | `#e5676f` |
| Amarelo | `--preset-yellow` | `#d6cf5c` |
| Cinza | `--preset-gray` | `#9aa3ad` |

### Tema claro (opcional, fase posterior)
`#f4f2ee` base · `#ffffff` surface · `#e8e5df` soft · `#1c1f23` text · `#5d636b` muted · `#a26d22` accent · stems na coluna "Claro".

### Tipografia
- **Sora** (UI) e **IBM Plex Mono** (tempo, código `ST-###`, métricas). Ícones: **Material Symbols Rounded**. Carregar via `<link>` com preconnect (ou self-host), nunca `@import`.
- Escala: display 32/600 (−0.02em) · title 20/600 · body 15/400 · label 13/500 · mono grande 28/500 · mono 13/400.
- Sem caixa alta em botões. Mono só para tempo, código e métricas.

### Espaçamento e raio
- Espaço: 4 · 8 · 12 · 16 · 24 · 32 · 48.
- Raio: 6 chip · 10 controle · 14 card · 22 sheet (topo) · 18 dialog.
- Alvo de toque mínimo: 44px.

## Componentes base (`frontend/src/ui/`)

| Componente | Especificação resumida |
|---|---|
| Button | 44px; variantes `primary` (accent), `secondary` (soft + borda), `ghost`, `danger` (borda bad), `icon` (44×44) |
| SegmentedControl | container surface + borda, itens 36px raio 9; ativo accent; estado "Personalizado" com borda tracejada accent e ponto |
| Fader | horizontal (trilho 6px, preenchimento na cor do stem, thumb 24px) e vertical (thumb 40×18); duplo toque volta a 100% |
| PanControl | desktop: slider centrado com marca no centro; celular: knob 44px (arrasto vertical); rótulo `C`, `L30`, `R20` |
| MuteSoloButton | 44×44 (32×32 no desktop); M ativo = bad, S ativo = solo |
| StatusChip | 26px raio 6 com ponto; Rascunho, Na fila · Nº, Baixando/Separando NN%, Pronta, Falhou |
| SessionCard / SessionRow | card (celular) e linha de tabela (desktop) com chip, ação principal e menu ⋯ |
| Toast | raised, ícone de estado, ação opcional ("Abrir") |
| Dialog | raised, raio 18; confirmação destrutiva com botão bad |
| BottomSheet | raised, raio 22 no topo, alça 40×5 |
| Menu | raised raio 12, itens 40px com ícone; destrutivo em bad-text, separado por divisória |
| ProcessingDock / ProcessingPill | desktop: dock recolhível canto inferior direito (nunca cobre o transport); celular: pílula acima da bottom nav que abre sheet |
| Skeleton, EmptyState, ErrorState | ver seção "Estados" do arquivo Marca e Sistema |

## Telas

### Desktop (1440×900)
- **Topbar** 60px: logo + `stemma`; navegação Descobrir · Biblioteca · Mixer (o Mixer é a última sessão aberta).
- **Mixer**: cabeçalho (título 26/600 + editar, artista · código · duração · data) e presets em segmented à direita. Transport em barra 64px: início, −5s, play 48px accent, +5s, tempo `1:12.4 / 3:41.0`, loop A–B (chip accent-soft com intervalo), LUFS/dBTP, botão **Exportar** que abre **popover** (formato WAV/MP3, progresso do export atual, lista "Anteriores" com Baixar). Régua de tempo. 4 lanes de 136px: cabeçalho 280px (ponto de cor, nome, M, S, Vol com %, Pan com valor) + waveform na cor do stem (parte já tocada opaca, restante a 35%). Região A–B destacada e playhead branco atravessando as lanes. Rodapé com dicas de atalho: `Espaço` play · `← →` 5s · `1–4` mute · `⇧1–4` solo · `A / B` marcar loop.
- **Descobrir**: "O que vamos separar hoje?", busca 60px com dica de colar link; lista de resultados (thumb 128×72 com duração, título, canal; selecionado com borda accent). À direita, card "Passo 2 de 2 · Confirme artista e título": artista com indicação "já usado · N sessões", título, texto "Vai entrar como ST-046, 2º na fila", botão Separar.
- **Biblioteca**: título + contagem, busca (`/` foca), filtros segmentados (Todas, Prontas, Em andamento · N, Rascunhos, Falhou), ordenação; tabela Código · Música · Estado · Duração · Criada · ações (ação principal contextual: Abrir mixer / Acompanhar / Continuar / Tentar de novo, + menu ⋯ com Editar artista e título, Reprocessar, Excluir…).
- **Dock de processamento** expandido: job atual com barra, etapa, % e ETA, Cancelar; fila com posição.

### Celular (390×844)
- **Navegação**: bottom nav com Descobrir, Biblioteca e Mixer (última sessão). A **pílula de processamento** flutua acima da nav em qualquer tela e abre o sheet.
- **M1 Descobrir vazio**: título, busca com botão colar, "Continuar de onde parou" (sessões recentes).
- **M2 Resultados**: lista tocável.
- **M3 Identidade**: bottom sheet com o vídeo escolhido, artista com autocomplete (artistas já usados + contagem), título, previsão "1 job na frente · pronto em ~2 min", botão Separar.
- **M4 Processamento**: sheet com etapas (Baixado → Separando 62% → Pronto), ETA, Cancelar; fila; job falho com Tentar de novo/Descartar; job pronto com Abrir mixer.
- **M5 Biblioteca**: busca, filtros, cards de sessão com chip e ⋯ (abre bottom sheet de ações).
- **M6 Exportar**: resumo da mixagem (preset, LUFS, níveis por stem), formato WAV / MP3 320, progresso, exports anteriores com tamanho e download.
- **Mixer** — 4 variações:
  - **1d Console vertical**: 4 channel strips com faders ~230px, pan como knob, M/S; waveform única do mix + transport embaixo.
  - **1e Lanes compactas**: faders horizontais quase da largura da tela, M/S sempre visíveis; toque no pan abre ajuste fino; transport em gaveta fixa na zona do polegar.
  - **1f Modo prática**: tempo 44px, play 104px, presets 72px, loop A–B arrastando na timeline; botão "Ajustar" abre o mixer fino.
  - **1g Paisagem**: console horizontal.

## Mini player (barrinha de reprodução global)

Fonte: `docs/design/mini-player.md` (o `MiniPlayer.dc.html` ficava no projeto antigo do Claude Design, descontinuado; na direção Impresso é a barrinha). Aparece em todas as telas **fora do mixer**; tocar na barra (fora dos botões) abre `/sessions/:id/mix`. Decisão de arquitetura: [ADR 0017](../decisions/0017-player-global.md).

| Item | Valor |
|---|---|
| Altura | 64 (celular retrato, desktop) · 52 compacta (paisagem) |
| Fundo / raio | `bg-raised` · r14 (compacta r10) · sombra `--shadow-float` (compacta sem sombra) |
| Padding / gap | 10 nas pontas (compacta 8) · miniatura↔texto 12 · entre botões 4 |
| Miniatura | 44×44 r10 (compacta 36) · fallback `bg-surface` + `line` + 4 barras dos stems |
| Título / artista | Sora 15/600 `text-strong` · 13/400 `text-muted` · 1 linha, ellipsis |
| Tocar / Pausar | 44, círculo `accent`, ícone 28 preenchido `accent-ink` · único accent da barra |
| Fechar player | 44 ghost r10, ícone `close` 22 `text-body` |
| Progresso | 2px na borda inferior · trilho `line` · preenchimento `text-strong` (`text-muted` carregando) via `--progress` |
| Posição celular | fixed · inset 8 · acima da bottom nav + safe area + 8 |
| Posição paisagem | à direita, max-width 420 |
| Posição desktop | fixed · left 24 · bottom 24 · width 360 (o dock de processamento fica à direita) |
| z-index | barrinha 20 (`--z-player`) · pílula/dock 21 (`--z-dock`) · bottom nav 30 |
| Empilhamento no celular | safe area → bottom nav 64 → 8 → barrinha 64 → 8 → pílula 52 (a pílula sobe pelo `--player-offset`) |
| Estados | tocando `pause` · pausada `play_arrow` · carregando spinner + `aria-busy` |
| A11y | `<section aria-label="Player">` · link "Abrir mixer: {título}, {artista}" · "Tocar"/"Pausar", "Fechar player" · `role="progressbar"` sem aria-live |
| Foco | `:focus-visible` outline 2px `accent`, offset 2 · ordem: barra → play → fechar |
| Entrada | translateY(100%→0) + opacity, 240ms `cubic-bezier(.2,.8,.2,1)` · reduced motion: só opacity, 120ms |

Reservado para a fila (#45): um botão "próxima" de 44 entre Tocar/Pausar e Fechar; a altura não muda.

## Decisões pendentes

- [x] **Mixer no celular** (decidido na F4a, 2026-10-05): **1f (Modo prática) é a tela inicial do mixer**; "Ajustar" abre **1e (Lanes compactas)**; ao girar para paisagem, **1g**.
- [ ] **Identidade visual** (#66, #69): exploração em andamento, sem direção escolhida. Rodadas, aprendizados e o prompt da próxima sessão em [exploracao-identidade.md](exploracao-identidade.md).

## Funcionalidades que o design adicionou ao escopo

Todas já refletidas nas fases (`docs/plan/`):
- Export em **WAV ou MP3 320**, com tamanho do arquivo e LUFS do export.
- **Loop A–B** (marcar com teclas A/B ou arrastando na timeline).
- Autocomplete de artista com **contagem de sessões** por artista.
- **Posição na fila e ETA** por job; **Cancelar** job; **Descartar** job falho.
- **Duração** da faixa na biblioteca e no mixer.
- Biblioteca com filtros por estado **com contagem** e ordenação.
- Atalhos de teclado (desktop).
- "Continuar de onde parou" (sessões recentes) no Descobrir.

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
- **Logo no celular**: só aparece no Descobrir vazio (M1). As outras telas começam pelo título.
- **"Colar link"** é um botão (ícone + texto no desktop) no lugar da dica `⌘V`. No Windows o atalho seria Ctrl+V, e o botão funciona igual nos dois.

Feitos na F4b (mixer e export), de propósito:

- **Mixer no celular é tela cheia**: sem bottom nav e sem a pílula de processamento, como no 1e/1f/1g/M6. Para sair, use o "‹" do cabeçalho (ou o back do Android).
- **1e: ícone de editar no lugar do ⋯.** O menu só teria "Editar artista e título", então o atalho vai direto.
- **Desktop: botões A e B (e ×) ao lado do chip de loop.** O design só mostra o chip. Os botões deixam marcar o loop sem teclado. Arrastar nas lanes também marca o loop, como na timeline do celular.
- **1f: sem botões A/B.** O loop é marcado arrastando na waveform. Sem loop, o chip fica apagado e o texto ao lado ensina o gesto.
- **Export**: o formato começa em **MP3 320** (o design mostra WAV): é o arquivo mais leve para baixar no celular. O popover e o M6 ganharam um botão explícito "Exportar MP3 320". O design mostra só o seletor e o progresso.
- **LUFS/dBTP do transport e do resumo do M6 são do áudio original** (medidos no processamento). O LUFS da mixagem aparece em cada export pronto, na lista "Anteriores".
- **1g (paisagem)**: nome do stem numa linha e knob de pan com o valor na de baixo (no design ficam lado a lado e o nome não cabe). Os presets quebram linha em vez de rolar, para todos e o "Personalizado" ficarem à vista. Há uma linha de loop A–B (o design não tem) e a waveform ocupa o espaço livre.
- **Stem mudo no celular**: apaga nome, valor e fader, mas não os botões M/S (no design o card inteiro fica a 55%). Assim o M ativo continua legível.
- **Desktop = 900px de largura e 600px de altura.** O celular deitado fica no layout de celular (no mixer, o 1g), e não no desktop espremido. Abaixo de 1180px de largura, o transport do desktop esconde LUFS/dBTP.

Feitos na F5 (PWA), de propósito:

- **Ícone maskable** (`frontend/pwa/icon-maskable.svg`): fundo `--bg-base` cheio, sem a borda `line`, com as 4 barras na zona segura. O Android recorta no formato do launcher; a borda ficaria cortada. O ícone "any" (192/512) e o favicon são a marca com borda, como no design. O `apple-touch-icon` usa a versão maskable (o iOS não aceita transparência).
- **Splash do Android** = `background_color` `--bg-base` + ícone 512 + nome (gerada pelo Chrome a partir do manifest). Sem splash própria no iOS (exigiria uma imagem por tamanho de iPhone).
- **Modo app**: instalado, o app não seleciona texto ao segurar, não abre o menu do toque longo e não dá zoom com dois dedos. No navegador nada disso muda.


Feitos na F5b (instalador), de propósito:

- **"Abrir no celular" (só desktop)**: não há tela no design. É um botão só com ícone (`qr_code_2`, *ghost*) no canto direito da topbar, que abre um Dialog com o QR code do endereço atual, a dica de instalar o app e o endereço em mono. Se o app foi aberto por `localhost`/`127.0.0.1`, o Dialog explica que esse endereço só funciona no PC, em vez de mostrar um QR que não abre nada.
- **QR code escuro sobre claro** (`--qr-dark` = `--bg-base` sobre `--qr-light` = base do tema claro): a única área clara do app escuro. QR invertido (claro sobre escuro) falha em parte das câmeras.
- **Fora do app**: o ícone da bandeja do Windows (`installer/tray`) e as telas do instalador usam o ícone da marca e os controles nativos do Windows, sem os tokens.

Feitos na F5c (atualizar pelo app), de propósito:

- **Aviso de versão nova do servidor** não tem tela no design. Ele usa peças existentes (decidido com o usuário):
  - desktop: chip discreto na topbar, à esquerda do QR (pílula `surface` com borda `line`, ponto `accent` e "vX.Y.Z disponível"; alvo de 44px);
  - celular: faixa fina no topo do Descobrir e da Biblioteca (card `surface`, ponto `accent`, "Stemma vX.Y.Z disponível" e botão **Ver**);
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

- **Paisagem**: a bottom nav do app não tem variante deitada, então a barrinha compacta fica **acima da nav, à direita** (e não "dentro da linha da nav").
- **Sem animação de saída**: a barrinha entra com a animação do design, mas some na hora ao fechar (a saída de 180 ms exigiria atrasar o unmount).
- **Fim da música**: a barrinha fica com o play e o progresso cheio, como o mixer; o design pedia `--progress: 0`. Tocar de novo recomeça do início.
- **Desktop < 820px** não existe: o desktop do app começa em 900×600, então a regra de empilhar sob o dock não foi implementada.

Feitos na #62 (marca dos presets), de propósito, sem tela no design ainda:

- **Marca** = quadrado de 26px (raio 7) antes do nome do preset em todos os seletores, no "Mais" e no gerenciador. Com ícone: o ícone (Material Symbols, preenchido) na cor do preset. Sem ícone: 4 barrinhas com o volume de cada stem nas cores dos stems (mudo = traço no pé). Com cor: fundo = 22% da cor sobre `surface` (opaco, para não sumir no preset ativo âmbar); sem cor: fundo `soft`.
- **Nome**: nas pílulas, até 128px com reticências; na grade do 1f, até 2 linhas; no "Mais" e no gerenciador, até 2 linhas.
- **1f sem o ✓ no preset ativo**: com a marca, o nome não cabia na coluna; o preenchimento âmbar já marca o ativo.
- **Editar** (antes "Renomear") no menu ⋯ do gerenciador abre o mesmo diálogo de salvar com nome, grade de ícones (44px, "Sem ícone" primeiro, mostrando as barrinhas) e cores (bolinhas de 26px em alvos de 44px, "Sem cor" tracejado primeiro).

Feitos depois, no gerenciador de presets (celular e gaveta do desktop):

- **Linha em duas linhas**: em cima a marca, o nome (até 2 linhas, quebrando entre palavras), as barrinhas do mix e o ⋯; embaixo a descrição (até 2 linhas, em vez de cortar no primeiro stem), Aplicar e a chave "Mostrar no seletor". Numa linha só, no celular de 360px, sobravam uns 60px para o nome.
- **Sem o selo "Ativo"**: o "✓ Aplicado" no lugar do botão já marca o preset ativo.
