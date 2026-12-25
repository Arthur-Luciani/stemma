# Design — Stemma

**Fonte da verdade visual:** o painel da direção **Impresso** (Design artifact, privado)
https://claude.ai/artifact/LepaQsZL2pTcuJckKy14u1

| Página do painel | Conteúdo |
|---|---|
| `Telas · Impresso` | Todas as telas do celular em claro e escuro, interativas (modo Play); celular deitado; Trocar capa e as capas geradas |
| `PC · Impresso` | Mixer, Biblioteca (com fila, repertório e Sobre), Adicionar, porta e volta a 1440×900 |
| `Movimento` | A porta (abrir música), os outros movimentos e a capa acendendo durante a separação |

As decisões e o porquê de cada uma estão em [`exploracao-identidade.md`](exploracao-identidade.md) (seção "Sessão 2: a direção Impresso"). O projeto antigo no Claude Design foi **descontinuado** e não é mais referência.

> Desde a F7, todas as telas do app (celular em pé e deitado, PC) e o movimento seguem a direção **Impresso**. O export (gaveta e popover) só herdou tokens, fonte e bordas: não tem desenho próprio no painel.

## Marca

- Nome: **Stemma** (wordmark minúsculo `stemma`, Archivo 900 itálico, largura 112%, letter-spacing −0.02em).
- Marca: **quadrado reto de papel com borda de tinta** (6 de 100) e **4 barras** nas cores dos stems (Voz, Bateria, Baixo, Outros), alturas 46/74/58/30 de 100, base em 88. No app é o componente `Logo`/`LogoMark` (`src/ui/Logo.tsx`, cores pelos tokens, então acompanha o tema). Favicon e ícones do PWA/instalador saem de `public/favicon.svg` e `pwa/icon-maskable.svg` (cores do tema claro) via `npm run gen:icons`.
- Código de sessão: **`ST-###`** (ex.: `ST-042`), em Archivo com algarismos tabulares.

## Tokens (`frontend/src/styles/tokens.css`)

Papel creme e tinta preta; no escuro, o negativo (papel escuro, tinta creme). Os nomes antigos (`--bg-*`, `--text-*`, `--accent*`, `--line*`, `--radius-*`, `--shadow-*`, `--font-mono`) **não existem mais**; `src/styles/tokens.test.ts` acusa qualquer `var(--x)` sem declaração.

### Tema

- `:root` é o **claro**. O **escuro** vale pelo sistema (`prefers-color-scheme: dark`) ou pelo seletor **Automático / Claro / Escuro** no "Sobre o Stemma" (`data-theme` no `<html>`, salvo no aparelho em `localStorage['stemma.theme']`, `src/lib/theme.ts`).
- O `index.html` aplica o tema salvo antes do primeiro paint e tem um `theme-color` por tema; o seletor atualiza os dois. O manifest do PWA **não tem `theme_color`** (#207): no app instalado o Chrome do Android pinta a barra de navegação com essa cor, fixa desde a instalação; sem ela a barra segue o tema do sistema (limite: se o tema do app diferir do do sistema, vale o do sistema). O `background_color` (splash) segue claro.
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
| `--warn-soft` | `#f4e3b0` | `#3a2f16` | fundo da nota "solta" no resultado da Prática (#296) |
| `--scrim` | `rgba(20,19,15,.5)` | `rgba(0,0,0,.65)` | véu atrás de sheets e dialogs |
| `--dot` | papel a 35% | tinta escura a 45% | ponto da retícula |
| `--qr-dark` / `--qr-light` | `#14130f` / `#fffdf7` | iguais | QR code: sempre escuro sobre claro |

**Contraste AA** (conferido em `tokens.test.ts`, nos dois temas): `--ink`, `--muted`, `--good`, `--bad-text` e `--warn` sobre `--bg` e `--paper` ≥ 4,5:1; stems, `--offset` e `--bad` ≥ 3:1 (não-texto); `--on-ink` sobre tinta, `--solo-ink` sobre solo e `--on-offset` sobre laranja ≥ 4,5:1.

### Stems (paleta Okabe-Ito, segura para daltonismo)

| Stem | Token | Claro | Escuro |
|---|---|---|---|
| Voz | `--stem-vocals` | `#2f86c9` | `#6cb8f0` |
| Bateria | `--stem-drums` | **`#d0602f`** (antes `#c4572b`) | `#e07a4f` |
| Baixo | `--stem-bass` | `#1f9373` | `#3fb896` |
| Outros | `--stem-other` | `#9c5aa5` | `#c98bd0` |

A moldura (`--offset`) é a cor da Bateria, de propósito: uma família de cores só. Stem mutado = cor a 30% + waveform tracejada. A cor **sempre** acompanha o nome do stem e diz *qual* canal; *como* ele está (ligado/mudo) vem da forma (cheio × vazio).

### Fita e ondas em LED ([ADR 0026](../decisions/0026-o-som-e-led.md))

O som é LED, o controle é papel. As cores do LED são "hardware", **iguais nos dois temas** (só em `:root`, conferido em `tokens.test.ts`), e por isso não usam os `--stem-*` do tema claro:

| Token | Valor | Uso |
|---|---|---|
| `--led-back` · `--led-grid` | `#0d0c0a` · tinta a 28% | fundo do painel e trama (já da capa, ADR 0021) |
| `--led-off` | `#22201b` | LED apagado |
| `--led-lit` | `#ece2cc` | LED neutro (parte da coluna ainda sem stem gravado) |
| `--led-white` | `#fffaee` | alvo do clareamento acima de 100% |
| `--led-vocals` · `--led-drums` · `--led-bass` · `--led-other` | `#6cb8f0` · `#e07a4f` · `#3fb896` · `#c98bd0` | cada stem aceso, igual ao `--stem-*` do tema escuro |
| `--led-dim` | `#545048` | fita: o trecho ainda não separado |
| `--led-red` | `#ec3a2e` | o LED com defeito (falha) no painel, na fita e no ícone pequeno |
| `--led-dead` · `--led-crack` | `#0e0d0b` · `#781e18` | LED morto e a borda da rachadura (falha) |
| `--led-stuck-a` · `--led-stuck-b` | `#d228be` · `#28d26e` | LEDs presos (magenta e verde) no painel sem força |
| `--led-seq-step` | `#2e5cb8` | a coluna do passo do sequenciador (fila) |
| `--led-grid-strong` | tinta a 55% | a trama da capa grande (272/480 px): 1px desde a #146 (48×48), 2px no 16×16 |

**O som é LED, o controle é papel.** Tudo o que mostra o som ou o trabalho da máquina (capa, fita, ondas, sequenciador, sinal do download) é LED sobre `--led-back`; tudo o que se toca (botões, faders, presets) continua papel e tinta. O estado também vai **em texto** ao lado: os LEDs são decorativos (`aria-hidden`).

### Presets ([ADR 0023](../decisions/0023-presets-na-mixagem-e-solo.md))

Cada preset é reconhecido pelas **mini-barras** (`PresetBars`): quadrado de papel com borda de tinta (30px; 24 nas pílulas, com borda de 2px) e 4 barras de 4px nas cores dos stems. A altura é o volume que se ouve (até 16px); um stem mudo, ou calado pelo solo de outro, vira um traço de 2px em `--muted`. O ícone e a cor da #62 (e os tokens `--preset-*`) saíram.

### Traço, moldura e textura

- **Traço** `--stroke` 3px em tinta, **cantos retos** (nenhum raio; só formas que são círculo de verdade, como o knob do pan, usam `50%`). Divisórias de listas `--divider` 2px. **Sem sombra.**
- **Moldura deslocada** `--frame` (`--offset-shift` 6px para baixo e para a direita, em `--offset`) só no **elemento principal da tela**: cartão da música, Separar, Tentar de novo, Abrir mixer. `--frame-bad` (vermelha) na falha. Componente `Frame` e `Button framed`.
- **Retícula** `--halftone` (pontos de 1,6px a cada 7px, cor `--dot`) por cima de blocos chapados: barras de progresso, blocos de cor. **Hachura** `--hatch` no mudo e em miniatura sem imagem.
- **Cursor** `--cursor-w` 4px em `--offset` com contorno de tinta `--cursor-outline` 2px, para não sumir sobre a faixa da Bateria. ~~Faixa do loop = `--offset` a 22%.~~ Desde a #139 não há faixa: o loop apaga a onda fora dele ([ADR 0027](../decisions/0027-loop-acompanha-o-player.md)).
- **Estados:** ativo = tinta cheia; mudo = papel vazio com hachura; tracejado = "ainda não".
- **Foco:** `outline` de 3px em `--offset`.

### Tipografia

- **Archivo** (variável em peso e largura), self-host em `src/styles/fonts.css` (subconjunto latin, normal e itálico, ~190 kB) e no precache do PWA: funciona offline. Substitui Sora e IBM Plex Mono.
- **Negrito itálico largo** (900, largura 112%) só em títulos, nome da música e tempo; **controles retos** (o pause em itálico parecia "//"). Tempo, `ST-###` e métricas usam `font-variant-numeric: tabular-nums`.
- Escala: display 30/900 itálico · title 22/900 itálico · body 16/400 · label 13/700 · forte 800 · número grande 64/900 itálico · número 28.
- Ícones: **Material Symbols Sharp** (cantos retos, peso 600, mesmos nomes), via `<link>` do Google Fonts.
- Sem caixa alta em botões.

### Movimento (#68, [ADR 0024](../decisions/0024-movimento.md))

Corte seco (sem mola), mexer como papel, a moldura deslocada como assinatura, quieto enquanto toca; a porta é o único momento grande. Curva e duração **só** pelos tokens (`src/styles/motion.test.ts` acusa literal).

| Token | Valor | Uso |
|---|---|---|
| `--ease-out` · `--ease-in` · `--ease-in-out` | `(.2,.8,.2,1)` · `(.6,0,.8,.4)` · `(.65,0,.35,1)` | saída (entradas), entrada (saídas), ida e volta (viagens) |
| `--dur-dim` | 40 ms | escurecer no toque (`--press-shade`, tinta a 16%) |
| `--dur-press-in` / `--dur-press-out` | 50 / 90 ms | botão com moldura afunda 6px sobre ela |
| `--dur-fade` | 120 ms | o que sobra com "reduzir movimento" |
| `--dur-fill` | 140 ms | a tinta entra da esquerda no preset/trecho ativo |
| `--dur-sheet-in` / `--dur-sheet-out` | 200 / 160 ms | gavetas (deitado, pela direita), véu, diálogos e o Adicionar do PC |
| `--dur-cascade` / `--cascade-step` | 240 / 35 ms | cascata das listas (até 8 linhas) ao abrir, paginar e filtrar |
| `--dur-bar-in` / `--dur-bar-out` | 240 / 180 ms | barrinha entrando (música nova) e saindo (✕) |
| `--dur-page-in` / `--dur-page-out` | 380 / 280 ms | Adicionar sobe e desce (celular) |
| `--dur-expand` / `--dur-collapse` | 460 / 360 ms | barrinha → mixer e o ‹ de volta |
| `--dur-row` | 320 ms | a folha da Prática sobe uma linha, com a retícula, quando a de cima termina (#293) |
| `--dur-mixer-out` / `--dur-return` | 220 ms / 750 ms (PC 600) | volta do mixer: ele some e o ícone viaja até a barrinha |
| `--dur-door` / `--dur-skip` | 3 s (PC 2,4 s) / 200 ms | a porta e o pulo dela |
| `--dur-mixing` | 360 ms | mixer A ↔ Mixagem em pé (#129 PR 4) |
| `--dur-open-mixer` | 900 ms (PC 1,2 s) | passagem Pronta → mixer (#129 PR 4) |
| `--dur-scan` · `--ease-led-rows` | 2,4 s · `steps(19)` | faixa de luz no ícone da barrinha enquanto toca; no Trocar capa buscando, a varredura dos painéis apagados desce uma linha de LED por vez |
| `--dur-spin` · `--dur-pulse` · `--dur-progress` · `--dur-toast` | 800 ms · 1,4 s · 300 ms · 180 ms | spinner, esqueleto, barra de progresso, toast |

- **Reduzir movimento**: `--motion` 0 (os deslocamentos multiplicam por ele), durações em `--dur-fade`, toque e tinta em 0, nenhuma porta; as trocas de tela viram fade.
- **Trocas de tela**: View Transitions do roteador, com o tipo em `data-vt` no `<html>` (`src/styles/viewTransitions.css`). Sem suporte no navegador, corte seco.
- **A porta**: camada própria (`src/features/door/`), painel `LedPanel` 48×48 ou 60×34; tocar ou Esc pulam.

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
| ProgressBar | borda 2px, preenchimento tinta com retícula; `thin` (4px, sem borda) e `lg` (52px, borda 3px); `grow` faz a barra crescer da esquerda ao aparecer (uso de espaço, #190) |
| Spinner | quadrado de tinta girando com um lado aberto |
| Switch | chave quadrada: desligada = papel vazio, ligada = tinta |
| Toast | papel + borda 3px; ação sublinhada |
| Dialog / Modal | papel + borda 3px, sem raio nem sombra, título 22/900 itálico |
| BottomSheet | fundo `--bg`, borda de topo 3px, alça 44×5 em tinta; ações em linhas com divisória |
| Menu | papel + borda 3px, itens de 44px, divisória de tinta; destrutivo em `--bad-text` |
| LedWave (#129) | fita e ondas em LED num `<canvas>` (`src/ui/`, fórmulas em `waveGrid.ts`): LED quadrado de 6px com 1px de vão e margem de 4px sobre `--led-back`; `stack` (voz, bateria, baixo e outros empilhados na proporção de cada peak) ou `lane` (um stem). O brilho por stem (0 fantasma, 1 normal, > 1 clareia, ~150ms) só muda a cor, nunca a forma; ~~o loop clareia o fundo das colunas~~; desde a #139, `lit` acende só as colunas do loop (ou do rascunho) e as de fora apagam até o fantasma, na mesma transição do brilho (direta com menos movimento); `litTo` lê a ponta que segue o cursor num rAF próprio, que só repinta quando a coluna muda; `window` recorta um intervalo dos peaks (a mini onda das linhas dos Trechos). Sem peaks, fita sem forma. O cursor fica fora, em quem usa. `only` desenha só uma camada da pilha (com a forma da pilha inteira) e `transparent` tira o fundo e os LEDs apagados (as camadas da passagem do PC) |
| VisorWave (#129) | a onda do visor do mixer A (`features/mixer/`): `LedWave` em pilha com o brilho do mix, cursor contínuo (4px `--offset` com contorno de tinta, alça 20×12), ~~marcas dos trechos acima (2×7) e a régua do tocado (4px) embaixo, por `--progress`~~ (saíram na #139); tocar ou arrastar faz o seek ao soltar; desde a #139, `lit`/`litTo` vão ao `LedWave` e `lock` prende o seek em [A, B − 0,1] (`lockToLoop`), com `onOutside` para o tranco |
| LedFrame (#129, #146) | a moldura do painel de LED (contorno de tinta, `--led-back`, canvas ampliado sem suavizar e a trama), usada pelo `LedCover` (16×16) e pela capa grande do acompanhamento (48×48); `grid` = LEDs por lado (16 por padrão; 48 na capa grande, que vira `--led-cells` e a trama acompanha); `large` = contorno e trama em `--led-grid-strong` (2px a 16×16, **1px a 48×48**) |
| TrackPanel · TrackTape (#129, #146) | a capa grande e a fita da tela de acompanhamento (`features/session/`), desenhadas por uma cena fora do React (`trackScene.ts`, fórmulas em `ui/panelFrames.ts` e `ui/tapeFrames.ts`); a % suavizada é escrita pela cena, o estado em texto vai em `role="status"`. **O painel é 48×48 (2304 LEDs) em todas as fases** (#146): a imagem vem do `cover.json` da porta, a fila e o download são blocos de 3×3 LEDs, e a separação acende ponto a ponto na mesma ordem para a mesma capa |
| Skeleton, EmptyState, ErrorState | esqueleto em `--faint`; vazio com borda tracejada e as 4 barras apagadas |

## Telas

### Desktop (1440×900)
- **Topbar** 60px ([ADR 0020](../decisions/0020-navegacao-biblioteca-inicial.md), [ADR 0038](../decisions/0038-abas-musicas-partituras-pratica.md)): logo 30 + `stemma` (vai para a Biblioteca, `/`) e, ao lado, as **abas das seções** (Músicas, Partituras, Prática: emblema de 26 + nome; a ativa em tinta cheia com o traço de 4px sobre a borda de baixo); à direita, o **chip de versão sempre à vista** (#114: "vX disponível" com o ponto laranja, "Atualizando…" ou a versão instalada; abre o Sobre), o chip do yt-dlp desatualizado, Abrir no celular, ⓘ e **+ Adicionar** (tinta cheia com moldura, `/add`).
- **Sobre o Stemma (#83)**, `?sobre=1`, painel "PC · Impresso" (Biblioteca com o Sobre aberto): diálogo de 920px com fundo `--bg`, borda 3px e moldura deslocada; cabeçalho de 64px com o título 28/900 itálico e **Esc ✕**; à esquerda (440px, divisória de 3px) **Aplicativo**; à direita **Download do YouTube**, **Armazenamento** (#190: o disco e o Google Drive no mesmo cartão, com a barra do limite no PC) e **Aparência**. Abre pelo chip "vX disponível" e pelo ⓘ; Esc, ✕, o véu e o back fecham. As seções são as do celular. Do Armazenamento, o Google Drive (`/nuvem`) o limite de espaço (`/nuvem/orcamento`) e a restauração da biblioteca (`/nuvem/restaurar`, #176: oferta, baixando, reiniciando, capas e ondas, pronto; sem painel no Impresso ainda, só os componentes existentes) abrem **neste mesmo diálogo** (altura fixa, largura 640px, a tela nova entra deslizando; ‹ e o back sobem um nível, ✕/Esc/véu saem); no celular seguem em tela cheia.
- **Mixer** (#116, painel "Mixer · PC"), uma tela só, sem rolar a página (com a janela baixa, só as faixas rolam):
  - **cabeçalho** de 104px: ‹ (volta no histórico), capa em LED de 72, título 38/900 itálico + lápis (Editar artista e título) e "artista · ST-### · duração · criada em DD/MM"; à direita, **Personalizado** (tracejado) quando o mix não bate com um preset, as **3 teclas de 60px** do Na Mixagem (mini-barras e nome; a ativa em tinta; a de origem de um Personalizado tracejada), **Todos · N ▾** (popover de 340px com todos os presets, os da Mixagem primeiro e marcados, e **Gerenciar**, que troca a coluna Trechos pelo painel Presets, `?painel=presets`) e **Salvar preset** (só com o mix Personalizado; abre o mesmo painel com o mix atual);
  - **transporte** de 72px com moldura: −5 e +5 (52×48 com borda), play 76×52, o tempo 40/900 itálico em décimos **com vírgula** (`4:12,0 / 9:35,0`), ~~o chip "Loop · trecho · intervalo ×" com o trecho ativo~~ (saiu na #139), LUFS/dBTP e **Exportar ▾** (o popover de sempre);
  - **régua** de 36px com os tempos e as **marcas numeradas dos trechos** (18×16, o ativo em laranja);
  - **4 faixas** com cabeçalho de 240px: o quadrado do stem (18, borda e retícula), nome 17/800, **M** e **S** de 44px (M ativo em tinta cheia, S em âmbar), Vol (fader + %) e Pan (slider + valor); faixa muda ou calada pelo solo com hachura e o nome apagado; ~~a onda na cor do stem (tocado cheio, resto apagado). A faixa do loop e~~ desde a #129 (PR 4), a onda é um `LedWave` `lane` na cor do stem, que M, S e volume deixam mais ou menos acesa ~~e cujo fundo clareia no trecho do loop~~ e que, desde a #139, apaga fora do loop (ou do rascunho); com loop, clicar ou arrastar fica preso no trecho, sem tranco; o cursor (com a alça laranja em cima) atravessa as faixas; arrastar move só o cursor;
  - **coluna Trechos** de 340px à direita (#73, [ADR 0022](../decisions/0022-trechos-e-loop.md)) ou o painel Presets (#76, [ADR 0023](../decisions/0023-presets-na-mixagem-e-solo.md)); desde a #138, a coluna segue o quadro do PC da página "Trechos · marcar e loop" (R20): "Trechos · N" com **Novo trecho** (vira **Cancelar** com a tecla Esc), o trecho com o lápis, as pontas e a nota ("em loop · 41,2 s"), a lista com a mini onda, **Começo aqui** / **Fim aqui** e a linha −0,1 / +0,1 (⇧← ⇧→); trocar a coluna pelos presets descarta o rascunho;
  - **rodapé** com os atalhos: Espaço tocar · ← → 5 s · 1–4 mutar · ⇧1–4 solo · **P** próximo preset (Original → 1 → 2 → Original; do Personalizado, a 1ª) · **T** próximo trecho (o loop passa para o seguinte ao ativo; sem ativo, o 1º depois do cursor; no fim, volta ao 1º) · ~~A / B marcar no cursor~~ desde a #138, ⇧← ⇧→ 0,1 s · **A** começo aqui · **B** fim aqui · **Esc** cancela · **L** loop (desliga; sem loop, liga o trecho sob o cursor sem pular, senão o último usado). Nada dispara em campo de texto nem com um diálogo aberto.
- **Música processando ou com falha** (#129, painel `R17-Acompanhar-PC`): a **tela de acompanhamento do PC**. Cabeçalho com **‹ Biblioteca**; à esquerda a capa grande em LED (painel 48×48, 480px; 400 em janelas baixas); à direita o título 38/900 itálico + lápis, "artista · ST-### · duração · Ver no YouTube", o estado (palavra + % de 56px + detalhe), a fita (12 linhas de LEDs de 7px) com "0:00 · legenda · duração", o cartão "Separando agora" (na fila) ou o motivo (na falha) e as ações em linha: "Pode sair…" + **Cancelar**; **Abrir mixer** (pronta); **Tentar de novo**, **Escolher outro vídeo** e **Descartar** (falha e cancelada). ~~O esqueleto do mixer do PC (#116).~~
- **Adicionar** (`/add`, #115, painel "Adicionar · PC"): um **painel de 1120×772** com borda de 3px e moldura, sobre a Biblioteca escurecida (a de onde se veio, com o mesmo filtro, sempre na 1ª página e inerte). Cabeçalho de 68px: "Adicionar" 30/900 itálico, a dica "↑↓ escolhe · Enter separa" e **Esc ✕**. Esquerda (600px, divisória de 3px): busca de 48px com o foco ao abrir, "N resultados do YouTube" e a lista (thumb 144×81 com a duração, título e canal; o escolhido em papel com a tarja de tinta de 6px à esquerda). O 1º resultado de toda busca já vem escolhido. Direita: a thumb grande (352×198) com a duração, o título do vídeo, "Confirme artista e título" (22/900 itálico, divisória de 3px em cima), Artista com o chip "Artista · já usado em N sessões" (ponto verde) ou "Artista novo na biblioteca" (tracejado), Título, e embaixo a previsão da fila e **Separar** com moldura e o selo "Enter". Teclado: ↑↓ trocam o escolhido (fora dos campos; num resultado com foco, partem dele), Enter separa (num resultado com foco que não é o escolhido, escolhe ele primeiro); Esc, ✕, o véu e o back fecham. O modo troca (#82) usa o mesmo painel.
- **Biblioteca** (#114, painel "Biblioteca · PC"): **barra lateral** de 280px (borda direita 3px, até o pé da tela) com "Todas as músicas · N" em tinta cheia e a **barrinha no pé** (24 à esquerda, 20 do pé, 240 de largura); os Repertórios (#77) entram entre os dois. No conteúdo (padding 20/32): "Biblioteca" 38/900 itálico + "N sessões"; busca de 48px (`/` foca) e a ordenação ao lado; pílulas de estado de 40px **todas com a contagem** (`Todas · 18`, ativa em tinta); tabela capa 44 · Música (título 16/800 itálico, artista 13 embaixo) · Código · Estado · Duração · Criada · ação principal (Abrir mixer em tinta cheia; Acompanhar / Continuar / Tentar de novo em papel) + ⋯; cabeçalho de 36px com borda de 3px, linhas de 60px com divisória de 2px. A música que toca na barrinha aparece como **Tocando** (marca laranja). **8 por página** com a paginação centralizada (‹ 1 2 3 ›, teclas de 44px, atual em tinta, e "1–8 de N"); a página fica na URL (`?p=`), volta a 1 ao mudar busca, filtro ou ordenação, e uma página além do fim cai para a última.
- **Dock de processamento** (#114): recolhido com 340×56 (capa 36, "Separando 62% · falta ~40s", "Artista — Título · N na fila", seta de 44 e barra de 4px na base). A seta abre a **fila** no mesmo canto (400px): cabeçalho "Fila · N" de 52px; a música atual com capa 44, Cancelar, as 3 etapas em lista (marca quadrada: feita em verde, atual pela metade, pendente vazia) e a barra; as próximas com "1º" e **Remover**; a falha com o motivo em vermelho, **Tentar de novo**, **Escolher outro vídeo** e ✕ (descartar); a pronta recente com Abrir mixer; e "Ver em andamento na lista" (`/?f=active`, recolhe a fila).

### Celular (390×844)
- **Tela da música (#92)**, `/sessions/:id`, painel "Telas · Impresso" (`Música processando`, `Música que falhou`): uma tela só por música, em tela cheia.
  - **Acompanhamento** (#129, [ADR 0026](../decisions/0026-o-som-e-led.md), painel `R17-Acompanhar`): ‹ e ⋯ no topo; a **capa grande em LED** (painel 48×48, 272px) com o título e "artista · ST-### · duração" centralizados; o estado em texto (palavra da etapa + % suavizada + detalhe, `role="status"`); a **fita** (9 linhas de LEDs de 6px) com "0:00 · legenda · duração"; embaixo a dica (com "Depois desta: …" quando há fila) e **Cancelar** (borda `--bad`). ~~O esqueleto do mixer A (#92).~~
    - **Fila:** a capa é um sequenciador de 16 passos (o padrão vem do id da música; a próxima ganha a linha de baixo), "Nª na fila" + "começa em ~X", a fita apagada e o cartão "Separando agora" com a música da vez.
    - **Baixando:** conectando (o 1º LED da fita pisca), chegando (o sinal cinza sobe na capa, linha a linha, e a fita chega como ruído) e procurando a capa. A % nunca pula: anda no máximo 1/16 a cada 75 ms.
    - **Separando:** a capa acende espalhada; o brilho dos recém-acesos segue a energia da música na posição do progresso; a fita mostra a forma, separada × não separada (`--led-dim`), e cada stem gravado pinta a sua parte ("Voz, Bateria gravados · gravando baixo").
    - **Pronta:** "Pronta" + **Abrir mixer**; não vira o mixer sozinha.
  - **Falhou:** o painel dá defeito (um LED vermelho pisca, a rachadura abre, o painel fica sem força e o LED volta a piscar a cada 3 s); "Falhou" em `--bad-text`, onde parou ("O download parou em 55%." / "Parou em 2:01, separando."), o motivo numa caixa `--bad-soft` (`role=alert`) e o LED vermelho na fita. Embaixo, **Tentar de novo** (o painel se conserta) e, lado a lado, **Escolher outro vídeo** e **Descartar**.
  - **Cancelada:** não é defeito: o painel desliga linha a linha, a fita drena e apaga, sem vermelho; as mesmas 3 ações.
  - **Escolher outro vídeo (#82):** abre o Adicionar em `/add?q=<artista título>&troca=<id>`, com a faixa "Trocando o vídeo de …" (borda `--bad`, ✕ = "Adicionar como música nova") acima da busca. A confirmação vem com o artista e o título da música e o botão **Trocar e separar**; depois volta para a tela da música, que vira o processando no lugar.
  - **O ⋯** só tem "Editar artista e título".
  - **Pronta aberta direto** (sem ter acompanhado): o mixer, com um cabeçalho mínimo (‹, ícone, título e "Abrindo o mixer…") enquanto o mix carrega. ~~A passagem animada da pronta para o mixer é do PR 4 da #129.~~ A passagem é só para a pronta vista ao vivo (ver Movimento).
  - **O rascunho** continua com o formulário de identidade e Separar.
- **Navegação** ([ADR 0020](../decisions/0020-navegacao-biblioteca-inicial.md), [ADR 0038](../decisions/0038-abas-musicas-partituras-pratica.md)): **abas no pé** com as três seções (Músicas `/`, Partituras `/partituras`, Prática `/pratica`): 64px, ícone de emblema de 30 (vinil, folha com pauta, metrônomo em triângulo; aceso com o selo laranja e a moldura deslocada) e rótulo de 12 em negrito; borda de 3px em cima e o traço de 4px na ativa. A Biblioteca (`/`) é a tela inicial. Logo acima das abas fica a **barrinha** de reprodução (quando há música) e, só na Biblioteca, o **Adicionar** (tinta cheia, moldura, 56px) à direita, que sobe acima dela; sem música ele desce para o pé. O **processamento** é um ícone no cabeçalho da Biblioteca, ao lado do ⓘ (#124). O mixer, o Sobre e a nuvem são tela cheia, sem as abas e sem o pé.
- **Sobre o Stemma (#83)**, `/sobre`, painel "Telas · Impresso" (`Sobre o Stemma`): tela cheia, com ‹ e o título 28/900 itálico sobre uma borda de 3px. Entra pelo chip "vX disponível" (ponto `--offset`, só texto) e pelo ⓘ do cabeçalho da Biblioteca.
  - **Aplicativo** ("Verificado há X" à direita): cartão de papel com a marca 40, a versão 24/900 itálico + "instalada no PC" e o selo **vX disponível** (`--offset`, texto `--on-offset`). Com versão nova, o cartão ganha a moldura e mostra "Novidades da vX" (divisória de 2px), o aviso de ~1 min fora do ar, **Verificar** e **Atualizar agora** (52px). Instalando: caixa com spinner (`role=status`); atualizado: caixa `--good-soft`; falha: caixa `--bad-soft` com o motivo; com job ativo, o botão desabilitado e o aviso em `--warn`. Em dia, um **Verificar atualizações** largo.
  - **Download do YouTube**: "yt-dlp <versão>" 16/800 e a nota (desatualizado em `--warn`, atualizando, em dia); **Atualizar** com versão nova.
  - **Espaço em disco** ("X livres de Y" à direita): barra de 32px com borda 3px, dividida em stems (Voz com retícula), originais (Bateria, #153; fora do painel), exportações (`--offset`), backups (Baixo), outros (hachura) e livre (papel), `role=img` com tudo no rótulo; legenda em 2 colunas com quadradinhos de 14px; a retenção embaixo.
  - **Aparência**: o seletor de tema (Automático, Claro, Escuro).
- **Biblioteca** (`/`, painel "Telas · Impresso", `Biblioteca`): logo + `stemma` e o ⓘ (com o chip "vX disponível" quando há versão nova) no topo; busca ("Buscar em N sessões ou colar link"; colar um link leva ao Adicionar, e uma busca sem resultado oferece buscar no YouTube); **uma linha de filtros compactos** (#78): **Artista ▾**, **Estado ▾** e a ordenação ("Mais recentes ▾"), chips de 44px com borda de 3px, em tinta cheia quando filtram, cada um abrindo uma gaveta (`?filtro=artista|estado|ordem`, o back fecha) com caixas de marcar e contagens (Artista com busca no servidor); linhas com a capa em LED de 44, título 16/800 itálico, "artista · `ST-###` · data", o chip de estado quando não está pronta e ⋯ (gaveta de ações). **10 de cada vez com rolagem infinita**: chegando perto do fim a próxima leva carrega sozinha, e o **Mostrar mais** embaixo fica de reserva (sem paginação numerada nem `?p=`); a lista entra em cascata ao abrir e filtrar, e cada leva nova também. O título "Biblioteca" é só para leitor de tela.
- **Adicionar** (`/add`): ‹ (volta para a Biblioteca) + título "Adicionar" 28/900 itálico, busca com o botão colar; os resultados com a thumb do YouTube (borda de tinta; o escolhido com contorno laranja de 4px e ✓), título e canal; escolher abre a gaveta de **identidade** (o vídeo, Artista com autocomplete e contagem, Título, a previsão da fila e **Separar** com moldura). Sobe como uma folha sobre a Biblioteca (#68).
- **Prática** (`/pratica`, #292, [protótipo da Prática](https://claude.ai/artifact/R1PwW9gst5penk7xRNyYvL)): o mesmo cabeçalho da Biblioteca; o cartão **Continuar** (moldura deslocada; só com tentativa), o painel **Seu treino** (mapa de 7 semanas em LED de 11px, com `--led-heat-1`/`--led-heat-2`/`--led-drums` e o dia de hoje em `--led-seq-step`, e três números), a busca e os filtros (Todos, Já toquei, as quatro famílias) e a lista por família: linhas de 64px com o **emblema da família** (círculo, quadrado, triângulo, losango, com o número da PAS; aceso com a sombra laranja e a cor do stem da família), o nome 16/800 itálico, a evolução em texto ("+16 BPM desde 10/11" em `--good`) e o BPM limpo 22/900 itálico.
  - **Praticar** (`/pratica/:n`, sem rolar): ‹, o cartão do rudimento (moldura deslocada) com o cabeçalho, o **visor** do andamento e da duração (− visor +, número 60/900 itálico; tocar troca o destaque; embaixo, as teclas Devagar / No limpo / Subir 4 ou os atalhos da duração com o ⇄) e a **folha da sequência** (borda de tinta e `--halftone-ink`; letras grandes de até 48px, acento em caixa cheia, enfeite pequeno no canto, pausa tracejada; até 3 linhas, as que couberem); a linha da entrada (abre os Ajustes, `?ajustes=1`) e o transporte (Clique 84×80 e Tocar em tinta).
  - **Contagem e Tocando** (#293, a mesma tela, nada muda de lugar): no lugar do ‹, "Contagem" (quadradinho cinza) ou "Tocando" (quadradinho `--offset`); o − e o + somem e o visor fica no andamento; a fileira das teclas vira a **faixa leve** (borda de 2px `--faint-line`): "contando" 1 2 3 4 e depois "compasso" (1 a 8, ou "3 de 16") | "tempo" 1 a 4, números 18/900 itálico em `--faint-line` que acendem em tinta com o traço de 3px `--offset` embaixo. Na **folha**, a nota da vez fica `--offset` com texto `--on-offset`, as já tocadas da linha de cima a 40% e o número do tempo da vez sublinhado; a linha da vez fica no alto e, quando termina, as linhas e a retícula sobem uma (`--dur-row`). Embaixo do cartão, na contagem, com que mão começa; a linha da entrada fica tracejada ("ouvindo") e o Tocar vira Cancelar (papel com contorno) e depois Parar e ver (quadrado).
  - **Ajustes** (gaveta, só com o que é da entrada): a entrada (MIDI ou microfone), a seção da escolhida e, por fim, o comparativo do que cada uma mede (a escolhida com o traço laranja embaixo do nome). A duração fica no visor da tela de praticar (#334).
  - **A Bateria nos Ajustes** (#294, #334): o estado por extenso ("TD-07 conectada. Preparando o kit da Prática…", e depois "no kit da Prática. Quando você sair, ela volta ao kit em que estava."), em `--bad-text` quando pede ação; **Conectar pelo Bluetooth** sem bateria, **Preparar de novo** quando o preparo falha. Embaixo de uma divisória de 2px `--faint-line`, a **Calibração**.
  - **A calibração** (#334, #349): "Atraso de 42 ms, variando ±5,5 ms · medido em 19/12" (ou que falta calibrar), uma frase de como se faz e **Calibrar** (depois, "Calibrar de novo"); teclas de 44px com borda de tinta, desligada tracejada em `--faint-line`. Na rodada, a frase do momento em 16/800, a **faixa leve** (borda de 2px `--faint-line`) com os tempos em números 34/900 itálico em `--faint-line`: na bateria, **1 2 3 4**, um por clique ("Só ouça estes quatro cliques." e depois "Bata junto com cada clique."); no microfone, **1 clique** e **2 você bate**. O da vez acende em tinta, com o traço de 4px `--offset` embaixo. Depois, **12 quadrados**: cheio em tinta quando a batida chegou, tracejado quando passou sem ela, com a borda `--offset` no da vez; e Cancelar. Com o microfone, antes da rodada, "Fique em silêncio, o app está se ouvindo: 3 de 8". A rodada que o PC recusa (batidas de menos, fora do lugar ou variando mais de ±25 ms) mostra o motivo em `--bad-text` e, se havia uma calibração, "A calibração de antes continua valendo."
  - **A linha da entrada com o MIDI** (#294, #334): conectada, "MIDI · TD-07" no nome; a segunda linha diz o que falta em `--bad-text` ("nenhuma bateria conectada", "a bateria não ficou pronta", "calibre a bateria nos Ajustes") ou, em `--muted`, o que está em andamento ("conectando pelo Bluetooth…", "preparando o kit da Prática…"). Sem a bateria conectada, preparada e calibrada, o Tocar não começa e o motivo aparece acima da linha: é ela que faz o som.
  - **O microfone nos Ajustes e na linha da entrada** (#298): com o microfone, a seção "Microfone" no lugar da Bateria: o estado (pedindo, bloqueado, ligado) por extenso, em `--bad-text` quando pede ação, e a mesma Calibração. Na linha da entrada, sem calibrar, "calibre o microfone nos Ajustes" em `--bad-text`; tocando, "sem o microfone calibrado, nada é medido"; no fim, enquanto as últimas batidas chegam, "ouvindo as últimas batidas…" e o Parar e ver desligado.
  - **Histórico do rudimento** (`/pratica/:n/historico`, #297; o link "Histórico" sublinhado à direita do topo, na tela de praticar e no resultado): ‹ ("Voltar a praticar" ou "Voltar ao seu treino"), o cartão (moldura deslocada) com o cabeçalho do rudimento, o **BPM limpo** 64/900 itálico e "+N desde dd/mm" em `--good` à direita, e Tentativas ("N limpas") e Tocando ("X,Y min", "desde dd/mm") lado a lado com divisórias de 2px. Embaixo, o **gráfico do BPM** (SVG 354×168 em largura cheia: grade em `--faint`, a linha em degraus do BPM limpo em tinta de 3px, quadrados de 10 cheios nas limpas, vazios nas outras, a última limpa em `--offset`; as datas da primeira e da última tentativa), as **abas de ícone do resultado** (relógio, mãos, ff, grade), cada uma com a pergunta e o selo: Tempo (firmeza por tentativa, faixa `--good-soft` até ±10 ms), Mãos (média da direita em tinta e da esquerda em `--offset` tracejada), Dinâmica (% de acentos certos, com o traço `--offset` quando saiu forte a mais) e Notas (a folha do resultado com o atraso médio de cada nota nas últimas 5 e uma frase embaixo). Por fim "Todas as tentativas", por dia: hora, "N BPM" 16/900 itálico, a % e o quadradinho `--offset` do BPM limpo novo, "≈ microfone" embaixo quando foi, e limpa (`--good`) ou não limpa à direita. A tela rola.
  - **Seu treino** (`/pratica/treino`, #297; o painel da lista inteiro abre a página, com "ver tudo ›" sublinhado ao lado de "N dias nesta semana"): ‹, o título 26/900 itálico, o cartão com moldura ("7 semanas, até hoje", o mapa grande com LEDs de 16 px e 4 de vão, centrado, a legenda e quatro números em grade 2×2: BPM limpo no mês, Tempo tocando com "N min nesta semana", Tentativas limpas "K de M" no mês e Rudimentos "N de 40"), "Seus rudimentos" (as linhas da lista, do último tocado ao primeiro, que abrem o histórico) e "Últimas tentativas" por dia, com o nome do rudimento e "N BPM · X% no tempo".
- **Processamento** (o ícone do cabeçalho da Biblioteca, #124): gaveta com a música atual (etapas, ETA, Cancelar), a fila, a falha recente com Tentar de novo / Descartar e a pronta com Abrir mixer.
- **Exportar** (⋯ do mixer → `?export=1`): gaveta com o resumo da mixagem (preset, LUFS, níveis por stem), **Exportar MP3 320** e o seletor WAV / MP3 320, o progresso e os exports anteriores com tamanho e download. Só herda tokens, fonte e bordas.
- **Mixer** — variações:
  - **Mixer A (simples, #74)**, a tela do mixer em pé, painel "Telas · Impresso" (`Mixer (modo prática)`): ‹ e ⋯ no topo; **visor com moldura** (capa 44, título 22/900 itálico, artista · `ST-###`, tempo 64/900 itálico + total 22, ~~onda 52px em tinta com cursor laranja e alça de 20×14~~ desde a #129 (PR 4), a **onda em LED** de 8 linhas (6 abaixo de 780px de altura) com o brilho do mix, o cursor contínuo, as marcas dos trechos acima e a régua do tocado embaixo, **sem loop**: arrastar move só o cursor e o seek acontece ao soltar); "Presets" + link **Mixagem** e **3 teclas de 92px** (tinta cheia na ativa, marca e nome em até 2 linhas); "Ir para" com os trechos em **grade 2×2** de 56px (número em quadrado de 26px, nome e início; o atual em papel com o número em `--offset` e "· agora"; tocar pula sem ligar loop); transporte com −5 e +5 de 84×80 com borda e play em tinta ocupando o resto (80px). Sem rolagem a 390×844. Desde a #73, ~~a onda mostra o começo de cada trecho e~~ o link **Trechos e loop** abre a tela de Trechos. **Desde a #139** ([ADR 0027](../decisions/0027-loop-acompanha-o-player.md)), o loop ligado nos Trechos continua aqui: a onda apaga fora dele, tocar ou arrastar fica preso em [A, B − 0,1] e o toque fora dá um tranco no "Ir para" do trecho em loop (contorno com menos movimento); ~~o "Ir para" com loop diz "o loop vai junto", leva o loop ao trecho tocado e desliga no que está em loop (em tinta, "0:41–2:10 · loop"); sem loop só pula.~~ Desde a #160 ([ADR 0028](../decisions/0028-ciclo-de-tres-toques.md)), o "Ir para" segue o ciclo de três toques: vai ao começo, liga o loop (com o cursor dentro), desliga (o em loop, em tinta, "0:41–2:10 · loop"). O −5/+5 não trava. Sem marcas nem régua na onda.
  - **Trechos (#138)**, `?view=trechos`, página "Trechos · marcar e loop" do painel (quadros R20, [ADR 0027](../decisions/0027-loop-acompanha-o-player.md)): ‹ + "Trechos" 24/900 itálico ao centro; visor compacto com moldura (capa 44, música 18/900, artista · `ST-###`, tempo com décimos 26/900 + "de 4:28") e a onda em LED de 8 linhas, acesa só no trecho em loop ou no rascunho (do começo até o cursor), cursor livre; o trecho (nome + lápis, nota "em loop · 41,2 s" ou "sem loop", Começo e Fim com o tempo, o fim do rascunho ao vivo); "Trechos · N" + **Novo trecho** (link que guarda e desliga o loop e vira **Cancelar**); a lista (o ciclo de três toques da #160; só ela rola; linhas de 56px, número 28, nome, intervalo, a mini onda do trecho de 77px, "· loop" / "· agora"; o trecho novo pisca uma vez); a dica em `aria-live`; **Começo aqui** / **Fim aqui** (a próxima ponta em laranja; Fim aqui tracejado sem começo) e o transporte fino **−0,1 · play · +0,1** (pausam; segurar repete e acelera). **Fim aqui** pausa e abre "Nome do trecho" (`?trecho=novo`, no alto da tela): "Trecho N", o intervalo e a duração, **Voltar** (mantém o rascunho) e **Salvar trecho**; o trecho nasce sem loop. **Desde a #244**, o transporte fino tem a mesma caixa do transporte do mixer (84×80, ícone de 48; só os passos mudam) ~~e a tela, assim como Presets, entra subindo em cascata (visor, resumo e lista) como a Mixagem.~~ **Desde a #247** ([ADR 0024](../decisions/0024-movimento.md)), os Trechos deixaram de ser uma tela à parte: são o **mesmo mixer da Mixagem** com `data-view="trechos"`, e a troca (ida e volta, também pelo back) é a da Mixagem: o visor baixa e o relógio (com décimos, sem o "de 4:28") encolhe para o lado do título (o ‹ volta ao mixer, sem ⋯ nem Salvar), as teclas de preset (64, 48 ou 44 px, com "Todos · N") diminuem e sobem, e no lugar dos stems entram, na mesma cadência (o trecho aos 20% da troca, depois a cada 8%), o cabeçalho da lista, as linhas já existentes uma a uma e Começo aqui / Fim aqui; o puxador e o transporte fino ficam no mesmo pixel do mixer. A onda tem as mesmas linhas do mixer (6 abaixo de 780 px); a lista rola sozinha (≥ 56 px, ~85 px no pior caso, 360×740 com loop). Com "reduzir movimento", fade curto como na Mixagem.
  - ~~**Trechos (#73)**~~ (até a #138), `?view=trechos`, painel "Telas · Impresso" (`Trechos e loop preciso`): ‹ (volta ao mixer) + título "Trechos" 28/900 itálico + **Novo trecho**; mapa da música (44px, trechos como faixas, o ativo com retícula laranja, cursor de tinta); lista dos trechos (linhas de 60px, número em quadrado de 30px, nome, intervalo e "Tocar"/selo **Loop**; só a lista rola, 4 à vista); visor com moldura: nome do trecho ativo + lápis (ou o título da música e "música inteira"), a onda inteira e fixa com a faixa do loop, etiquetas A e B e o cursor com alça, a dica em `aria-live` e as linhas A/B (−0,1 · Marcar aqui · +0,1, 44px); embaixo, o tempo com décimos (`4:01,2`) e o transporte compacto (52 / 72×52 / 52). ~~O loop só existe nesta tela ([ADR 0022](../decisions/0022-trechos-e-loop.md)).~~
  - **Mixagem desde a #129 (PR 4)**, painéis `R19-Mixagem` e `R19-Mixagem-Compacto`: o mixer A com uma parte trocada em 360ms. ‹ volta ao mixer A; "Mixagem" entra ao lado do ‹; o ⋯ vira **Salvar** (44px, ativo só em Personalizado); o relógio encolhe para o lado do título; "Presets" + etiqueta tracejada + **Todos · N**; teclas de 64px (quadrado de 24 e o nome numa linha); o "Ir para" desce e os **4 stems** (as faixas de antes, 92px (90 até a #150)) sobem no lugar dele, um de cada vez; o transporte grande fica. A onda segue no visor e mostra o mix pelo brilho. Alturas, sem a página rolar e com toque ≥ 44px: abaixo de 840px o transporte compacto (64×56 / play 56) e teclas de 72 / 48 (na Mixagem, o quadrado de 18 ao lado do nome); abaixo de 780px a onda de 6 linhas e stems de 82px (80 até a #150); abaixo de 700px só a lista dos stems rola. Desde a #139, com loop, o visor ganha 40px para a linha **"Em loop · Refrão · 1:07–1:34"** com o link **Desligar** (os stems rolam por dentro); a onda apaga fora do loop e o toque fora fica preso no trecho, com o tranco no Desligar. **Desde a #282**, o desenho do fader (trilho e polegar) fica dentro da faixa, no espaço abaixo dos botões, e encolhe com ela (trilho de 12 a 8px, polegar de 26 a 12px); o alvo de 44px continua sobrando para baixo. As faixas vão de 92 a 72px; com o loop ligado na Mixagem as teclas vão a 48px (como com o clique) e os stems cabem sem rolar; abaixo de 800px de altura, com o loop, o visor e o cabeçalho dos presets fecham como abaixo de 780, as teclas vão a 44px e as faixas a 68px. Nas teclas de 48 e 44px, e nas de 64px abaixo de 400px de largura, o quadrado fica ao lado do nome, que tem até duas linhas de 13px ("Sem bateria" inteiro até em 360px).
  - ~~**Mixagem (#75)**~~ (até o PR 4 da #129), `?view=mixagem` (antes `?view=ajustar`, o 1e), painel "Telas · Impresso" (`Mixagem: presets e canais`): tela cheia sem rolagem a 390×844. Cabeçalho com ‹ (volta ao mixer A), título "Mixagem" 28/900 itálico e **Salvar preset** (apagado a 50% até o mix virar Personalizado; aí, tinta cheia), com borda de 3px embaixo. "Presets" + etiqueta tracejada (**Personalizado**, ou **Ativo: …** com o preset ativo fora das teclas) + link **Todos · N**; **3 teclas de 64px** (as mesmas do mixer A), com a tecla de origem de um Personalizado tracejada. O espaço livre fica entre os presets e as faixas. **4 faixas** de papel com borda: quadrado de 20px na cor do stem com retícula, nome, valor (`N%`, `mudo` ou `calado` fora de um solo), **M · S · pan** numa linha (44×44, 44×44 e 56×44 com "pan" e o valor) e o **fader inteiro** embaixo (44px de alvo, trilho de 12px com borda e **14px de folga** em cada lado, preenchimento na cor com retícula, polegar de tinta 20×36). Mudo ou calado: sem fundo, quadrado vazio, nome apagado, fader hachurado. Rodapé de papel: barra de progresso (8px, cabeça laranja, arrastar só move o cursor), tempo 30/900 itálico + total e o transporte compacto (52 / 72×52 / 52). O pan abre uma gaveta (`?pan=<stem>`): "Pan de …" + valor 30/900, slider de 56px (trilho de 12px com borda, marca do centro, polegar 24×36), Esquerda · Centro · Direita, **Centralizar** e **Pronto**. **Todos · N** abre a gaveta "Todos os presets" (`?todos=1`): Gerenciar, **Na Mixagem** e **Outros presets** em linhas de 48px (marca, nome, selo **Ativo**); tocar aplica e fecha.
  - **Gerenciar presets (#76)**, `?view=presets`, painel "Telas · Impresso" (`Gerenciar presets`): ‹ (volta de onde veio) + título "Presets" 28/900 itálico + **Novo preset** (tinta cheia), com borda de 3px embaixo. **Na Mixagem** ("N lugar livre" ou "cheia · tire um para pôr outro"): o Original com "sempre o 1º, não muda" e sem botões; os 2 escolhidos com ✎ e ↓ (44×44, borda de 3px); lugar vazio com a marca tracejada e "Lugar livre: use a seta ↑ num preset abaixo". **Outros presets**: ✎, ↑ (a 30% e `aria-disabled` com a Mixagem cheia) e lixeira; excluir troca a linha por "Excluir "…"?" com Cancelar e Excluir (`--bad`). Linhas de 56px com as mini-barras e o nome em até 2 linhas; o aviso da última ação embaixo (`role="status"`). **Criar e editar** (`&preset=<id|novo|atual>`): ✕ + "Novo preset" ou "Editar preset"; Nome com contador `n/24`; as 4 faixas da Mixagem (`MixLanes`, com o pan na gaveta `?pan=`); no pé, **Ouvir** (120×60, play/pause da música aberta com o rascunho) e **Salvar preset** / **Salvar alterações** (tinta cheia com moldura; a 35% sem nome válido). Sem rolagem a 390×844.
  - ~~**1g Paisagem**: console horizontal.~~ Saiu na #84: deitado, o mixer A, os Trechos e a Mixagem têm o desenho abaixo.

### Treino: puxador, gaveta e popover (#249, [ADR 0034](../decisions/0034-clique-e-batidas.md))

Fonte visual: protótipo v4 (versão 2) e o Design System (TrainingHandle, TrainingDrawer, popover do PC, MixerViews).

- **Teclas** (`features/training/Key`): mínimo de 44 px, moldura de 3 px, ativa em tinta cheia; tocar escurece (`--press-shade`) e só −/+ afundam. Velocidade 60 · 70 · 80 · 90 · 100%, passos da rampa 2 · 5 · 10, Clique, Contagem e as quatro luzes do Tempo 1 (a batida de agora pisca com a música tocando; a que abre o compasso tem borda laranja e o número 1).
- **Puxador** (`TrainingHandle`, celular): **56 px**, logo acima do transporte: bloco com o metrônomo, "Treino", apoio "Velocidade · Clique · Subir aos poucos" ou o selo laranja do estado ("96 → 120 BPM · Clique"), e a setinha. Arrastar para cima abre a gaveta; tocar ou Enter/Espaço também.
- **Gaveta** (`TrainingDrawer`): sobe do puxador e acompanha o dedo; altura até `min(776px, 92dvh)`, uma coluna: Velocidade, ritmo da música, Clique (Contagem e Tempo 1), Subir aos poucos (só com loop). Sem área reservada para próximas funções (era só marcação do protótipo, #256). Fecha arrastando para baixo, por "Fechar" ou Esc. Sem BPM, tudo em %.
- **Popover do PC** (`TrainingPopover`): as mesmas teclas em duas colunas (velocidade, ritmo e atalhos à esquerda; Clique e rampa à direita), 720 px, ancorado no botão Treino (ícone: o metrônomo); em janela estreita desliza para a esquerda. A tecla `0` aciona o 100% e desliga a rampa.
- **Contagem** (tecla ao lado do Clique): com o Clique ligado diz "1 compasso antes", ligada ou não (o estado aparece pela tinta da tecla); com o Clique desligado fica apagada e diz "com o Clique ligado" (#256).
- **Alturas medidas** (390×844, 360×780, 360×740, com e sem Clique e loop): a página não rola e nenhum alvo tem menos de 44 px; a gaveta rola por dentro só com o Clique ligado em 360 px de largura.

### Celular deitado (#84, 844×390)
Painel "Telas · Impresso", última linha ([ADR 0020](../decisions/0020-navegacao-biblioteca-inicial.md), "Celular deitado"). Vale com `(orientation: landscape) and (max-height: 599px)` (`LANDSCAPE_QUERY`); de 900×600 para cima é o PC. A URL e o componente de cada tela são os mesmos de em pé, e girar não perde o trecho ativo, o rascunho nem a gaveta aberta. A família do mixer usa `features/mixer/Landscape.module.css` (padding 6/16/10/24, topo de 44px).
- **Mixer A:** (desde a #129, PR 4, a onda do visor é a `VisorWave` em LED, preenchendo a altura)
  - no topo, ‹, capa 32, título 18/900 itálico e artista, os botões **Trechos e loop** e **Mixagem** (44px, papel com borda) e o **⋯** (menu suspenso em `?acoes=1`: Exportar mixagem, Gerenciar presets e Editar artista e título);
  - à esquerda, o visor com moldura (tempo 44 + total, o preset ou "Personalizado" à direita, a onda na altura que sobra com as divisões dos trechos) e o transporte `wide` (−5 e +5 de 76×56, play ocupando o resto);
  - à direita, uma coluna de 300px (250 abaixo de 700px de largura) com as 3 teclas `sm` (52px, mini-barras de 24 ao lado do nome) + **Todos · N** tracejado em 2×2, e **Ir para · N trechos**, uma lista com rolagem (linhas de 44px, número de 24px, o atual em papel com o número em `--offset`); desde a #139, com loop, o "Ir para" leva o loop como em pé, e o trecho em loop fica em tinta.
- **Trechos:**
  - desde a #138 (quadro R20 deitado): no topo, ‹, "Trechos", o tempo com décimos + "de 4:28" e o transporte fino `slim` (−0,1 · play · +0,1); o visor com moldura e a onda em LED na largura toda, acesa só no loop ou no rascunho; embaixo, à esquerda (330px), "Trechos · N" + Novo trecho/Cancelar e a lista (com a mini onda); à direita, o trecho (nome + lápis, nota, Começo e Fim), a dica e **Começo aqui** / **Fim aqui**;
  - ~~no topo, ‹, "Trechos" 24, o tempo com décimos, o selo **Loop · a–b** (laranja) ou **Sem loop** (tracejado) e o transporte `slim` (52×44 / 64×44);~~
  - ~~o visor com moldura: a onda inteira na largura toda (64px), com a faixa do loop, as etiquetas A e B e as divisões, e a **régua** com o número de cada trecho embaixo (o ativo em laranja);~~
  - ~~embaixo, à esquerda (até 330px), a lista (linhas do PC, "Tocar em loop") e **Novo trecho**; à direita, "Ajustar o loop de …" com o lápis, a dica e as linhas A/B.~~ (até a #138)
- **Mixagem:**
  - à esquerda, ‹, "Mixagem" e a etiqueta tracejada (Personalizado / Ativo: …), e as **4 faixas verticais** (até 104px): cor e nome, **Pan C** (44px, abre `?pan=`), o fader vertical (trilho de 14px com borda, polegar 44×20, 14px de folga), o valor e M · S (44px); mudo ou calado com hachura;
  - à direita, as teclas `sm` 2×2 + Todos, **Salvar como preset** (apagado até o Personalizado) e, embaixo, o tempo e o transporte compacto; desde a #139, com loop, a linha "Em loop · … · Desligar" logo acima do tempo.
- **Gerenciar presets:** a lista na coluna em pé; o editor com as faixas verticais à esquerda e, à direita, ✕ + título, Nome, Ouvir e Salvar.
- **Gavetas** (Todos, pan, Ir para, Exportar, ações da Biblioteca, processamento, confirmação do Adicionar): painel lateral de 340px à direita, na altura toda, com borda esquerda de 3px e ✕ no lugar da alça; entra pela direita em 200ms.
- **Só adaptadas** (Biblioteca, Adicionar, Sobre, a música processando ou com falha, rascunho): a coluna em pé (`--landscape-column`, 390px) centralizada e rolando, com bordas de 3px e a retícula nas laterais. A linha de pé e a barrinha compacta ficam na largura da coluna.

## Mini player (barrinha de reprodução global)

Fonte: o componente "Barrinha" do painel Impresso. Aparece em todas as telas **fora do mixer da própria música**; tocar na barra (fora dos botões) abre `/sessions/:id`, com a barrinha se expandindo até a tela (#68). Decisão de arquitetura: [ADR 0017](../decisions/0017-player-global.md).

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
| Posição celular | fixed · inset 12 · no pé: safe area + 12 (o Adicionar da Biblioteca sobe acima dela, #124) |
| Posição deitado | na coluna em pé centralizada (`--landscape-column` − 24), compacta; o Adicionar também (#84) |
| Posição desktop | fixed · left 24 · bottom 24 · width 360 (o dock de processamento fica à direita); na Biblioteca, no pé da barra lateral: left 24 · bottom 20 · width 240 (`--player-*` da casca, #114) |
| z-index | barrinha 20 (`--z-player`) · Adicionar (celular) e dock 21 (`--z-dock`) · topbar 30 (`--z-nav`) |
| Empilhamento no celular | safe area → 12 → barrinha 64 → 8 → Adicionar 56 (só na Biblioteca) → toast (`--player-offset` + `--foot-offset`) |
| Estados | tocando `pause` · pausada `play_arrow` · carregando spinner + `aria-busy` |
| A11y | `<section aria-label="Player">` · link "Abrir mixer: {título}, {artista}" · "Tocar"/"Pausar", "Fechar player" · `role="progressbar"` sem aria-live |
| Foco | `:focus-visible` outline 3px `--offset`, offset 2 · ordem: barra → play → fechar |
| Entrada / saída | translateY(100%→0) + opacity, `--dur-bar-in` `--ease-out` (só quando uma música nova aparece fora do mixer) · ✕: desce em `--dur-bar-out` `--ease-in` · reduzir movimento: só opacity, `--dur-fade` |
| Tocando | faixa de luz varre o ícone (`--dur-scan`), parada no pause (#68) |

Reservado para a fila (#45): um botão "próxima" de 44 entre Tocar/Pausar e Fechar; a altura não muda.

## Decisões pendentes

- [x] **Mixer no celular** (decidido na F4a, 2026-10-05): **1f (Modo prática) é a tela inicial do mixer**; "Ajustar" abre **1e (Lanes compactas)**; ao girar para paisagem, **1g**. Na F7, o 1f virou o **mixer A** (#74), e o "Ajustar" virou o link **Mixagem**, que trocou o 1e pela tela cheia da #75. O 1g saiu na #84: deitado, o mixer A, os Trechos e a Mixagem têm desenho próprio.
- [x] **Identidade visual** (#66, #69): direção **Impresso**, decidida em 2026-11-28 e implementada na F7 ([exploracao-identidade.md](exploracao-identidade.md), seção "Sessão 2").

## Funcionalidades que o design adicionou ao escopo

Todas já refletidas nas fases (`docs/plan/`):
- Export em **WAV ou MP3 320**, com tamanho do arquivo e LUFS do export.
- ~~**Loop A–B** (marcar com teclas A/B ou arrastando na timeline).~~ Virou **trechos com nome** na #73: o loop é o trecho ativo na tela de Trechos ([ADR 0022](../decisions/0022-trechos-e-loop.md)); desde a #139 ele segue pelas telas da música ([ADR 0027](../decisions/0027-loop-acompanha-o-player.md)).
- Autocomplete de artista com **contagem de sessões** por artista.
- **Posição na fila e ETA** por job; **Cancelar** job; **Descartar** job falho.
- **Duração** da faixa na biblioteca e no mixer.
- Biblioteca com filtros por estado **com contagem** e ordenação.
- Atalhos de teclado (desktop).
- ~~"Continuar de onde parou" (sessões recentes) no Descobrir.~~ Saiu na #67: a Biblioteca, ordenada por recentes, é a tela inicial.

## Desvios

Os grupos da F3 à #44 comparam o app com o projeto antigo do Claude Design (telas M1–M6 e 1d–1g); os da F7 (#69 em diante), com o painel Impresso. O que foi superado está riscado, com o que vale hoje.

Feitos na F3 (frontend fora do mixer), de propósito:

- **Sem "Vai entrar como ST-046"** no card de identidade do desktop. A API só gera o código no `POST /api/sessions`, e não há como prevê-lo antes. O card mostra só a previsão de fila, como o M3 do celular já fazia. O código aparece no toast "ST-046 entrou na fila".
- **Previsão de fila** é "N jobs na frente · começa em ~X" (X = maior ETA entre os jobs ativos) ou "Fila livre · começa agora", e não "pronto em ~2 min". O backend não estima a duração de um job que ainda não existe.
- ~~**`/sessions/:id` (detalhe/acompanhar)** não tem tela no design. É uma página simples feita com peças existentes.~~ ~~Desde a #92, é a tela da música no esqueleto do mixer.~~ Desde a #129, a tela de acompanhamento em LED (ver "Telas").
- **"Duplicar"** saiu do menu ⋯ e do sheet de ações (decisão da F1).
- **Filtros no celular**: a pílula visível tem 36px, como no M5, mas o alvo de toque é de 44px.
- **Ordenação no celular**: o M5 não mostra ordenação. Ela aparece como um menu "Mais recentes ▾" abaixo dos filtros.
- **Logo no celular**: só aparece no topo da Biblioteca (desde a #67). As outras telas começam pelo título.
- **"Colar link"** é um botão (ícone + texto no desktop) no lugar da dica `⌘V`. No Windows o atalho seria Ctrl+V, e o botão funciona igual nos dois.

Feitos na F4b (mixer e export), de propósito:

- **Mixer no celular é tela cheia**: sem a navegação (hoje a linha de pé, antes a bottom nav) e sem a pílula de processamento, como no 1e/1f/1g/M6. Para sair, use o "‹" do cabeçalho (ou o back do Android).
- **1e: ícone de editar no lugar do ⋯.** O menu só teria "Editar artista e título", então o atalho vai direto.
- ~~**Desktop: botões A e B (e ×) ao lado do chip de loop.**~~ Saíram na #73: o loop é o trecho ativo da coluna Trechos.
- ~~**1f: sem botões A/B.**~~ O 1f virou o mixer A (#74), e o loop saiu dele (e voltou na #139, vindo dos Trechos).
- **Export**: o formato começa em **MP3 320** (o design mostra WAV): é o arquivo mais leve para baixar no celular. O popover e o M6 ganharam um botão explícito "Exportar MP3 320". O design mostra só o seletor e o progresso.
- **LUFS/dBTP do transport e do resumo do M6 são do áudio original** (medidos no processamento). O LUFS da mixagem aparece em cada export pronto, na lista "Anteriores".
- ~~**1g (paisagem)**: nome do stem numa linha e knob de pan com o valor na de baixo (no design ficam lado a lado e o nome não cabe). Os presets quebram linha em vez de rolar, para todos e o "Personalizado" ficarem à vista. A waveform ocupa o espaço livre. (A linha de loop A–B que havia aqui saiu na #73.)~~ O 1g saiu na #84.
- **Stem mudo no celular**: apaga nome, valor e fader, mas não os botões M/S (no design o card inteiro fica a 55%). Assim o M ativo continua legível.
- **Desktop = 900px de largura e 600px de altura.** O celular deitado fica no layout de celular (no mixer, o 1g), e não no desktop espremido. Abaixo de 1180px de largura, o transport do desktop esconde LUFS/dBTP.

Feitos na F5 (PWA), de propósito:

- **Ícone maskable** (`frontend/pwa/icon-maskable.svg`): fundo de papel cheio, sem a borda de tinta, com as 4 barras na zona segura. O Android recorta no formato do launcher; a borda ficaria cortada. O ícone "any" (192/512) e o favicon são a marca com borda, como no design. O `apple-touch-icon` usa a versão maskable (o iOS não aceita transparência).
- **Splash do Android** = `background_color` creme (`--bg` do tema claro) + ícone 512 + nome (gerada pelo Chrome a partir do manifest). Sem splash própria no iOS (exigiria uma imagem por tamanho de iPhone).
- **Modo app**: instalado, o app não seleciona texto ao segurar, não abre o menu do toque longo e não dá zoom com dois dedos. No navegador nada disso muda.


Feitos na F5b (instalador), de propósito:

- **"Abrir no celular" (só desktop)**: não há tela no design. É um botão só com ícone (`qr_code_2`, *ghost*) no canto direito da topbar, que abre um Dialog com o QR code do endereço atual, a dica de instalar o app e o endereço em mono. Se o app foi aberto por `localhost`/`127.0.0.1`, o Dialog explica que esse endereço só funciona no PC, em vez de mostrar um QR que não abre nada.
- **QR code escuro sobre claro** (`--qr-dark` tinta sobre `--qr-light` papel, iguais nos dois temas): no tema escuro, a única área clara do app. QR invertido (claro sobre escuro) falha em parte das câmeras.
- **Fora do app**: as telas do instalador usam o ícone da marca e os controles nativos do Windows, sem os tokens. ~~A bandeja também.~~ Desde o fechamento da F7, a bandeja (menu e "Abrir no celular") usa as cores do Impresso.

Feitos na F5c (atualizar pelo app), de propósito:

- **Aviso de versão nova do servidor** não tem tela no design. Ele usa peças existentes (decidido com o usuário):
  - desktop: ~~chip discreto na topbar, à esquerda do QR (pílula `surface` com borda `line`, ponto `accent` e "vX.Y.Z disponível"; alvo de 44px);~~ desde a #114, o chip de versão sempre à vista na topbar (ver "Telas");
  - ~~celular: faixa fina no topo da Biblioteca (até a #67, também do Descobrir) (card `surface`, ponto `accent`, "Stemma vX.Y.Z disponível" e botão **Ver**);~~ desde a #83, o chip "vX disponível" no cabeçalho da Biblioteca;
  - durante a atualização, os dois mostram um spinner e "Atualizando…".
- ~~**"Ver"** abre um Dialog (desktop) ou BottomSheet (celular) por `?atualizacao=1`~~ (substituído pelo Sobre da #83: `/sobre` no celular, `?sobre=1` no PC), com:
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

- ~~**Paisagem**: a barrinha compacta fica **à direita**, acima da linha de pé (desde a #67, sem bottom nav).~~ Desde a #84, na coluna em pé centralizada.
- ~~**Sem animação de saída**: a barrinha entra com a animação do design, mas some na hora ao fechar (a saída de 180 ms exigiria atrasar o unmount).~~ Sai animada desde a #68 (`usePresence`).
- **Fim da música**: a barrinha fica com o play e o progresso cheio, como o mixer; o design pedia `--progress: 0`. Tocar de novo recomeça do início.
- **Desktop < 820px** não existe: o desktop do app começa em 900×600, então a regra de empilhar sob o dock não foi implementada.

Feitos na #69 (linguagem Impresso), de propósito:

- **Seletor de tema** (Automático / Claro / Escuro) no "Sobre o Stemma". O painel não tem seletor; o usuário pediu. Desde a #83 é a seção **Aparência**, no fim.
- ~~**Adicionar** sem ▶ de prévia nem etiqueta do tipo de vídeo (#79).~~ Vieram na #79. O nome, a rota `/add` e a navegação nova vieram com a #67.
- **Miniatura do YouTube** com borda de tinta no Adicionar; escolhida = contorno laranja de 4px. A capa em LED (#80) fica para as músicas, não para os resultados da busca.
- **Tela da música processando/falhou**: cartão com moldura (vermelha na falha) com o cabeçalho, a % grande, a barra com retícula, as 3 etapas em células e Cancelar com borda vermelha; na falha, "Falhou" grande, o motivo numa caixa `--bad-soft` e **Tentar de novo** com moldura. ~~Ainda não é o esqueleto do mixer.~~ Desde a #92, o celular usa o esqueleto do mixer, e o cartão ficou só no PC ~~(até a #85)~~; desde a #116, o PC também tem o esqueleto. "Escolher outro vídeo" é da #82.
- **Biblioteca no celular**: logo + `stemma` no topo e o título só para leitor de tela; a contagem vai para o placeholder da busca ("Buscar em N sessões"). Mantém os filtros e a ordenação atuais (os filtros compactos são da #78). As linhas ganharam a capa em LED na #80.
- ~~**Etapas no dock do PC**: células mais baixas e sem o ✓, para "Separando 62%" caber nos 340px.~~ Desde a #114, a fila do PC tem as etapas em lista.
- **Mixer, export, presets, update, yt-dlp, disco e QR** só trocaram tokens, fonte, bordas e o cursor: o desenho Impresso deles vem com as issues de cada um.
- ~~**Fora do app**: a janela da bandeja (`installer/tray`) e o QR gerado pelo instalador (`installer/qr.py`) ainda usam as cores do tema escuro antigo; o ícone (`installer/stemma.ico`) já é o novo. Ficam para o fechamento da F7.~~ No fechamento da F7: o QR do instalador usa `--qr-dark`/`--qr-light`; a bandeja segue o tema dos aplicativos do Windows (claro ou escuro, relido a cada abertura), com o menu em papel, borda e divisórias de tinta e o item escolhido em tinta cheia, e a janela "Abrir no celular" com o título em negrito itálico, o link sublinhado em tinta e o QR num cartão com borda de tinta e a moldura deslocada. Cantos retos (Windows 11). A fonte continua a Segoe UI (a Archivo não vem no Windows).

Feitos na #67 (navegação, [ADR 0020](../decisions/0020-navegacao-biblioteca-inicial.md)), de propósito:

- **Adicionar só na Biblioteca** (celular): é a ação da tela inicial, como no painel. Nas outras telas, o pé só tem a barrinha.
- ~~**Pílula estreita**: ao lado do Adicionar ela mostra só o ícone, a % e o ETA.~~ A pílula saiu do pé na #124 (aparecia como um bloco em branco no celular, item 6b da issue; a causa exata não foi reproduzida): o processamento virou um **ícone de aviso de 44px no cabeçalho da Biblioteca**, ao lado do ⓘ, só quando há job. Um **anel** em volta mostra o progresso da separação (cheio em verde quando pronta, em vermelho quando falhou) e o **selo** a quantidade de jobs (laranja trabalhando, vermelho falhou, verde pronta, seguindo o job em destaque). O nome do botão leva o estado ("Abrir processamento: Separando · 62% · ~40s"). Abre o mesmo sheet (`?jobs=1`). Fora da Biblioteca (Adicionar, música) não há ícone: a tela da música já acompanha.
- **Barrinha no pé, Adicionar acima (#124)**: com música tocando, a barrinha ocupa o pé e o Adicionar sobe 72px (60 deitado), com a mesma transição da barrinha. Antes, a barrinha ficava acima do Adicionar e a lista parecia ter uma faixa inteira e um botão solto embaixo. O ✕ da barrinha continua (é o que solta o player e a notificação de mídia).
- **Placeholder da busca**: "Buscar em N sessões ou colar link" (o painel diz "músicas"; o app ainda chama de sessão em toda parte). No PC: "Buscar artista ou título, ou colar link".
- **Sem resultado**, a Biblioteca oferece "Buscar "q" no YouTube" (o painel não mostra esse estado).
- **Toast depois de Separar** sem "Acompanhar": a tela da música já abre.
- ~~**`/add` no PC** continua uma página com as duas colunas de antes; o painel sobre a Biblioteca escurecida (com Esc) é da #85.~~ Veio com a #115.
- ~~**Avisos do topo no celular** (versão nova, yt-dlp) continuam como faixas, agora só na Biblioteca; o chip "v1.9 disponível" no cabeçalho é da #83.~~ Saíram na #83.

Feitos na #80 (capa em painel de LED, [ADR 0021](../decisions/0021-capa-em-painel-de-led.md)), de propósito:

- **Onde aparece**:
  - linha da Biblioteca no celular, 44px à esquerda, dentro do link;
  - tabela do PC, ~~coluna de 36px entre Código e Música~~ 44px na 1ª coluna, na ordem do painel desde a #114;
  - barrinha (40/36);
  - tela da música, 44px ao lado do título;
  - cabeçalho dos mixers (44; 36 no 1g);
  - fila (`JobCard`, 36);
  - dock recolhido (36).
- ~~**Mixer do PC com 44px**, e não os 72 do painel: o cabeçalho novo do PC é da #85.~~ 72px desde a #116.
- **Fila e dock**: a capa entra no lugar do ✓ (pronta) e do ! (falhou) e do spinner do dock recolhido; o estado continua no texto e na cor. O ícone do celular mostra o estado no anel e no selo.
- **Sem capa** (vídeo sem thumb antes da separação terminar, música antiga sem capa): o ícone do app (papel + 4 barras dos stems), como o "logo" do componente do painel.
- **Adicionar** continua com a thumb crua do YouTube (resultados da busca). ~~O **Media Session** (tela de bloqueio) também.~~ Desde a #195, o **Media Session** (notificação do Android e tela de bloqueio) mostra a capa grande em LED (48×48) em 512 px: moldura de tinta de 16 px (`--ink`, segue o tema), LEDs de 10 px sobre `--led-back` e a trama de 1 px em `--led-grid-strong`, como a `LedFrame` grande; sem capa, o ícone do app.
- **Acender**: anima ~400 ms entre dois avisos de progresso (chegam a cada ~0,5 s); ao abrir uma tela, a capa já aparece no progresso atual, sem animar do zero.

Feitos na #74 (mixer simples no celular em pé), de propósito. Recorte da F7, que tem a #74 antes da #73 (trechos) e da #76 (Na Mixagem):

- **Ir para sem trechos**: no lugar da grade fica um quadro tracejado ("Os trechos que você marcar aparecem aqui") com a altura da grade 2×2. Até a #73 a lista era sempre vazia; agora são os trechos da música.
- ~~**As 3 teclas** são os 3 primeiros presets com "Mostrar no seletor", na ordem do usuário.~~ Desde a #76 são o "Na Mixagem" (Original + 2 escolhidos). Com menos de 3, a sobra fica tracejada. Um preset ativo fora das teclas, ou o **Personalizado**, aparece em texto apagado ao lado de "Presets" (o painel não mostra esse caso).
- **Mixagem** abria o 1e (`?view=ajustar`, com Mais, Salvar e Gerenciar) até a #75; agora abre a Mixagem (`?view=mixagem`).
- ~~**Loop**: o mixer A não tem loop.~~ Desde a #139, o loop ligado nos Trechos segue no mixer A. Na #74 ele desligava o loop salvo ao abrir; desde a #73 o loop nem é salvo ([ADR 0022](../decisions/0022-trechos-e-loop.md)).
- **⋯** abre um sheet com Exportar mixagem e Editar artista e título (o painel só mostra o botão).
- ~~**Marca do preset**: a da #62 (ícone ou barrinhas, na cor).~~ Desde a #76, as mini-barras do painel.
- **Onda**: uma só, a do mix, com os níveis atuais, em tinta (tocado cheio, resto a 28%). As divisões dos trechos entraram com a #73.
- ~~**Sem movimento**: a tinta entrando no preset ou trecho ativo (140 ms) e o afundar dos botões ficam com a #68.~~ Vieram com a #68.

Feitos na #73 (trechos com nome e loop preciso, [ADR 0022](../decisions/0022-trechos-e-loop.md)), de propósito:

- **Renomear e excluir**: o painel não mostra. Um lápis de 44px ao lado do nome do trecho ativo (no visor do celular e em "Ajustar o loop de …" no PC) abre um diálogo com o nome (até 40 letras), Cancelar/Salvar e **Excluir trecho**, que confirma na própria linha (Manter/Excluir). Desde a #109 o diálogo fica na URL (`?trecho=1`): o back do Android o fecha sem sair dos Trechos.
- ~~**Ao entrar, nenhum trecho ativo**~~ (até a #139; desde então o loop ligado segue ativo): a música toca inteira, o visor mostra o título da música e "música inteira", e no lugar das linhas A/B vem a dica "Toque num trecho para tocar em loop…" (o texto do PC). Tocar no trecho ativo desliga o loop (no PC também pelo × do chip).
- ~~**Novo trecho** nasce "Trecho N" no cursor, com 10 s (sem passar do fim), já ativo; a dica pede para levar o cursor ao fim e marcar o B. Sem trechos, a lista dá lugar a um texto que ensina isso.~~ Desde a #138, Começo aqui / Fim aqui e o nome no diálogo.
- **Lista com rolagem** quando passa de 4 trechos (no painel ela corta). ~~O mapa tem 44px de altura (32 no painel), para o toque. Tocar no mapa fora de todo trecho desliga o loop. O mapa fica fora do Tab: pelo teclado, a lista faz o mesmo.~~ (O mapa saiu na #138.)
- ~~**Onda dos Trechos** em tinta como a do mixer A (tocado cheio, resto apagado), com a faixa do loop em laranja a 22% por cima; no painel, a parte dentro do trecho é que fica escura.~~ Desde a #138, a onda em LED, acesa só no trecho.
- **Ir para com mais de 4 trechos**: os 3 primeiros e a tecla **"Todos · N"**, que abre um sheet com a lista inteira (`?ir=todos`). O painel só mostra 4.
- ~~**Deitado**: a tela de Trechos abre com o layout em pé, só sem quebrar; o desenho deitado é da #84.~~ Desde a #84, os Trechos deitados têm desenho próprio.
- **PC**: só a coluna Trechos e o chip do loop (saiu na #139) entram agora. ~~A régua com as marcas dos trechos, "Todos · N" dos presets, o cabeçalho de 72px e as teclas T e L são da #85.~~ (Vieram com a #116.) O dock de processamento fica por cima do pé da coluna, que reserva espaço para ele.
- **Tempo das pontas e dos Trechos com vírgula** (`4:01,2`), como no painel; o transporte do PC continua com ponto (`1:12.4`).

Feitos na #138 e #139 (trecho no cursor e o loop que acompanha o player, [ADR 0027](../decisions/0027-loop-acompanha-o-player.md); página "Trechos · marcar e loop" do painel, quadros R20), de propósito:

- **Mixagem deitada** (o painel não desenha): a mesma linha "Em loop · … · Desligar" da Mixagem em pé, na coluna da direita, acima do tempo e do transporte.
- **Rodapé do PC**: o quadro escreve "1–4 solo · ⇧1–4 mudo"; o app segue com 1–4 mutar · ⇧1–4 solo, e só troca "A / B marcar no cursor" por ⇧←→ 0,1 s · A começo aqui · B fim aqui · Esc cancela.
- **PC sem tranco**: clicar fora do loop nas faixas só prende o cursor no trecho (o quadro do PC não pulsa nada).
- **−5 / +5** do mixer A e da Mixagem não travam: com o play a partir do cursor, a música volta ao trecho sozinha.
- **O fim do rascunho que segue o cursor** é lido num rAF do `LedWave` e do texto ao vivo, que só repintam quando muda; o React não roda a 60 fps.
- **Diálogo do nome na URL** (`?trecho=novo`, como o `?trecho=1` da edição): o back do Android faz o mesmo que o Voltar (mantém o rascunho). Ele abre no alto da tela, para o teclado do celular não cobrir os botões.

Feitos na #160 (o ciclo de três toques, [ADR 0028](../decisions/0028-ciclo-de-tres-toques.md); sem quadro novo no painel, o visual é o dos R20), de propósito:

- **Tocar num trecho** segue o mesmo ciclo no "Ir para" do mixer A (grade, lista deitada e "Todos"), na lista dos Trechos e na coluna do PC: fora dele, vai para o começo (e desliga o loop de outro trecho); com o cursor dentro, liga o loop sem pular; em loop, desliga e o cursor fica. Sai o "o loop vai junto" do cabeçalho do "Ir para".
- **"· agora" em todos os trechos sob o cursor** (vários quando se sobrepõem), com o número em laranja, também na coluna do PC (antes só no celular). O em loop continua em tinta.
- **Gaveta "Todos"**: ir para o começo a deixa aberta (o 2º toque é ali); ligar ou desligar o loop a fecha.
- **Dica do 1º toque** nos Trechos: "No começo de "Tema". Toque de novo para ouvir em loop."; ao criar: "Toque nele para ir até lá e de novo para o loop."
- **PC**: T vai para o começo do trecho seguinte, sem loop; L liga o loop do trecho do cursor (o que começa mais tarde, com sobreposição) ou desliga.

Feitos na #75 (Mixagem em tela cheia), de propósito. Recorte da F7, que tem a #75 antes da #76 (Na Mixagem, mini-barras):

- **As 3 teclas e o "Na Mixagem"** são os mesmos do mixer A. Até a #76 eram os 3 primeiros com "Mostrar no seletor"; agora são o Original + os 2 escolhidos (`mixingPresets` em `presets.ts`).
- ~~**Marca** da #62 nas teclas e na gaveta Todos.~~ Desde a #76, as mini-barras.
- **Origem tracejada**: a tecla do último preset aplicado fica tracejada enquanto o mix está Personalizado. Ela é lembrada só na tela: ao abrir a Mixagem já Personalizado, nenhuma fica tracejada (o preset continua derivado do mix, [ADR 0018](../decisions/0018-presets-editaveis.md)).
- **Salvar preset** abria o diálogo antigo em `?salvar=1`; desde a #76 abre o editor de presets com o mix atual (`?view=presets&preset=atual`).
- **Gerenciar** (na gaveta Todos) abre o gerenciador (`?view=presets` desde a #76) no lugar da gaveta: o back volta direto para a Mixagem.
- **Saíram do 1e**: a capa e o título da música, Exportar e Editar (estão no ⋯ do mixer A), a onda da gaveta e a dica do fader. O duplo toque no fader continua voltando a 100%.
- **M ativo em tinta cheia** (e não vermelho, como no 1g e no PC), como no painel: o estado é forma, não cor. O S ativo continua âmbar.
- **`?view=ajustar` antigo** abre o mixer A.
- ~~**PC não muda**: o mixer do PC é da #85 e segue com o seletor e o "Mais · N".~~ Desde a #116, as 3 teclas e "Todos · N". ~~Deitado também~~ (a Mixagem deitada veio na #84).

Feitos na #62 (marca dos presets), de propósito, sem tela no design ainda. **Substituídos na #76** ([ADR 0023](../decisions/0023-presets-na-mixagem-e-solo.md)): ficam como histórico.

- **Marca** = quadrado de 26px (raio 7) antes do nome do preset em todos os seletores, no "Mais" e no gerenciador. Com ícone: o ícone (Material Symbols, preenchido) na cor do preset. Sem ícone: 4 barrinhas com o volume de cada stem nas cores dos stems (mudo = traço no pé). Com cor: fundo = 22% da cor sobre `surface` (opaco, para não sumir no preset ativo âmbar); sem cor: fundo `soft`.
- **Nome**: nas pílulas, até 128px com reticências; na grade do 1f, até 2 linhas; no "Mais" e no gerenciador, até 2 linhas.
- **1f sem o ✓ no preset ativo**: com a marca, o nome não cabia na coluna; o preenchimento âmbar já marca o ativo.
- **Editar** (antes "Renomear") no menu ⋯ do gerenciador abre o mesmo diálogo de salvar com nome, grade de ícones (44px, "Sem ícone" primeiro, mostrando as barrinhas) e cores (bolinhas de 26px em alvos de 44px, "Sem cor" tracejado primeiro).

Feitos depois, no gerenciador de presets (celular e gaveta do desktop). **Substituídos na #76** pela tela Gerenciar e pelo painel do PC:

- **Linha em duas linhas**: em cima a marca, o nome (até 2 linhas, quebrando entre palavras), as barrinhas do mix e o ⋯; embaixo a descrição (até 2 linhas, em vez de cortar no primeiro stem), Aplicar e a chave "Mostrar no seletor". Numa linha só, no celular de 360px, sobravam uns 60px para o nome.
- **Sem o selo "Ativo"**: o "✓ Aplicado" no lugar do botão já marca o preset ativo.

Feitos na #76 (gerenciar presets, [ADR 0023](../decisions/0023-presets-na-mixagem-e-solo.md)), de propósito:

- **Novo preset nasce do Original** (100%, centro, sem M nem S), no celular e no PC. O painel do PC dizia "Novo preset com a mixagem atual"; quem quer o mix atual usa o **Salvar preset** (Mixagem, cabeçalho do PC), que abre o mesmo editor partindo do que está tocando.
- **Pan no editor do celular** na mesma gaveta da Mixagem (`?pan=`), e não trocando de valor a cada toque como no painel.
- **Nome sem `maxlength`**: um nome antigo com mais de 24 letras aparece inteiro, com o contador e o erro em vermelho, e só salva depois de encurtar. O painel cortava a digitação em 24.
- **"Ouvir com …"** leva o título da música aberta (o editor só se abre pelo mixer); títulos longos cortam com reticências no botão de 120px.
- **Erro e repetido**: nome repetido mostra "Já existe um preset com esse nome." embaixo do campo (o painel não mostra).
- **Mini-barras com o volume que se ouve**: o painel desenha só volume e mudo; aqui o stem calado pelo solo de outro também vira traço.
- ~~**PC** continua com o seletor até a #85 (o 1g, com as pílulas, saiu na #84): o Na Mixagem nas pílulas e os Outros no "Mais · N". O ativo fora das pílulas aparece como "Ativo: …" tracejado (antes, com o ícone de escondido no 1º lugar). O cabeçalho do PC com "Todos · N" e as 3 teclas de 60px é da #85.~~ Veio com a #116: o seletor e o "Mais · N" saíram.
- **PC**: o painel ocupa a coluna Trechos também em "Salvar preset" e no Gerenciar do "Mais"; ‹ Trechos (ou o back do navegador) volta. As faixas recebem o preset ao abrir o editor, e Cancelar devolve o mix de antes; o loop ativo dos Trechos continua valendo enquanto o painel está aberto.
- **Excluir no PC** confirma com Manter/Excluir (como no painel do PC); no celular, Cancelar/Excluir (como no painel do celular).

Feitos na #83 (Sobre o Stemma, [ADR 0020](../decisions/0020-navegacao-biblioteca-inicial.md)), de propósito:

- **Aparência** (o seletor de tema da #69) entra como 4ª seção; o painel não tem.
- **yt-dlp desatualizado no celular** vira um ponto `--offset` no canto do ⓘ (com "· yt-dlp desatualizado" no rótulo); o painel não mostra esse caso fora do Sobre. No PC continua o chip **Atualizar yt-dlp** na topbar.
- ~~**PC com a topbar atual**: o diálogo abre pelo chip e pelo ⓘ de hoje; a topbar nova (chip de versão sempre à vista) e a barra lateral são da #85.~~ Vieram com a #114.
- **Legenda do disco** com 5 itens em 2 colunas, como no painel; "Backups" são os do banco.
- **Notas** com os títulos das seções do release-please (Novidades, Correções) e, com mais de uma versão, o número de cada uma.

Feitos na #92 (tela da música e mixer numa só, [ADR 0020](../decisions/0020-navegacao-biblioteca-inicial.md)), de propósito:

- **Rascunho** em tela própria (o formulário de identidade e Separar), na mesma URL. O painel não desenha o rascunho.
- **Descartar** (falha) exclui a música, com a confirmação da Biblioteca, e volta para ela. O diálogo não empilha no histórico, para o back não cair na música excluída.
- **Presets tracejados com o Na Mixagem de verdade** (os presets são globais, então os nomes já se sabem). Na falha, os 3 lugares ficam vazios, como no painel.
- **Na fila**, que o painel não mostra: "Nº na fila" (40px) + "começa em ~X" no lugar da %, com a barra vazia e as 3 etapas tracejadas.
- **Ao ficar pronta**, a tela vira o mixer ~~sem animação (os tracejados se preenchendo são da #68)~~ depois de os tracejados se preencherem no lugar (#68). O mixer espera o play.
- ~~**Preparando o mixer…**: entre a virada e o mix carregar, o esqueleto fica em 100% com as etapas feitas.~~ Desde a #129, a tela de acompanhamento espera "Abrir mixer".
- **Barrinha** na tela de outra música (processando, falhou, rascunho): ela continua no pé, e a tela encolhe para não cobrir o Cancelar.
- ~~**PC**: o cartão da #69 continua como esqueleto até a #85 e vira o mixer do PC no lugar.~~ Desde a #116, o esqueleto do mixer do PC.
- ~~**Deitado**: o esqueleto em pé numa coluna de até 420px, centralizada e rolando, até a #84.~~ Desde a #84, a coluna em pé da casca (390px).
- **‹** volta no histórico (`useGoBack`), como o do Adicionar; antes era um link para `/`.

Feitos na #82 (escolher outro vídeo, [ADR 0020](../decisions/0020-navegacao-biblioteca-inicial.md)), de propósito:

- ~~**Só no celular**: o cartão do PC, a fila e o dock continuam só com Tentar de novo até a #85.~~ A fila do PC ganhou "Escolher outro vídeo" na #114, e o esqueleto do PC na #116.
- **Em toda falha** (download, separação, cancelada), não só na do download, como no painel.
- **A confirmação** vem com o artista e o título da música que falhou (não os do vídeo novo) e diz isso no PC ("Artista e título da música que falhou."). O painel não desenha o modo troca: a faixa "Trocando o vídeo de …" e o botão "Trocar e separar" são daqui.
- **O vídeo novo leva** a capa em LED, os trechos, o mix e os exports do vídeo antigo (é outra gravação; os tempos não batem). A música fica com o mesmo código.

Feitos na #84 (celular deitado, [ADR 0020](../decisions/0020-navegacao-biblioteca-inicial.md)), de propósito:

- **⋯ com Editar artista e título**, além de Exportar mixagem e Gerenciar presets (o painel só tem os dois). Girar não tira uma função.
- **Pan da Mixagem deitada** abre a mesma gaveta `?pan=` (deitado, painel lateral com o slider), e não troca entre 5 valores a cada toque, como no painel. O botão tem 44px (40 no painel).
- **Gerenciar presets**, que o painel não desenha deitado: a lista fica na coluna em pé; criar e editar usa as faixas verticais da Mixagem.
- **Todas as gavetas** viram painel lateral (o painel só desenha o Todos), com ✕ no lugar da alça (o ✕ só existe deitado). O menu do ⋯ tem um fundo transparente que fecha e absorve o toque de fora.
- **Barrinha e Adicionar** na largura da coluna em pé, e não à direita (cobririam a coluna).
- **Teclas de preset deitadas** com as mini-barras de 24px ao lado do nome, numa linha (no painel, barras soltas em cima do nome).
- ~~**Régua dos Trechos** embaixo da onda (no painel, em cima), para não brigar com as etiquetas A e B; só leitura: tocar num trecho é pela lista, também pelo teclado. Um trecho colado no anterior (a menos de 3% da largura) fica sem número, para não se cobrirem; o ativo sempre tem. O mapa da música de em pé não aparece deitado.~~ A régua saiu na #138.
- ~~**Lista dos Trechos** com as linhas do PC (52px, "Tocar em loop"); **Novo trecho** com 44px (40 no painel).~~ Desde a #138, as linhas da lista em pé, com a mini onda.
- **Mixagem em tela estreita** (≤ ~700px): as faixas encolhem até 72px (76 até a #282), e o tempo sobe para cima do transporte quando não cabe ao lado.
- **Ir para deitado** é sempre a lista inteira; o `?ir=todos` de em pé, se estiver aberto ao girar, continua aberto como painel lateral.

Feitos na #114 (Biblioteca do PC, sub-issue da #85), de propósito:

- ~~**Sem Repertórios** na barra lateral (#77)~~ (vieram na #77) e ~~**sem Artista ▾** nem o clique no artista para filtrar (#78: a API não filtra por artista)~~ (vieram na #78). A coluna # (ordem do show) veio com a #77.
- **"sessões"** na contagem e na busca, e não "músicas" como no painel (o app inteiro ainda diz sessão; desvio da #69).
- **Ordenação** pelo menu com as 6 opções, e não alternando 3 a cada clique como no painel (não simplificar).
- **"Todas as músicas"** leva a `/` (limpa busca, filtro e ordenação) e só é a página atual sem busca nem filtro.
- **Tocando** só enquanto a música da barrinha toca (pausada ou com erro, volta a "Pronta").
- **Abaixo de 1180px** a coluna Criada sai, para a música caber (como o LUFS no mixer).
- **Trocar de página empilha** no histórico (o back volta à anterior); busca, filtro e ordenação continuam substituindo.
- **Fila**: a pronta recente (Abrir mixer) e o ✕ de descartar a falha continuam, embora o painel não os mostre; a falha ganhou **Escolher outro vídeo** (o que ficou da #82). Sem nada rodando nem na fila, o cabeçalho é só "Fila". As etapas da fila usam os nomes de sempre (Baixado, Separando NN%, Pronto), e não os longos do painel.
- **O celular não muda**: rolagem infinita de 30 em 30, pílulas e lista de antes.

Feitos na #77 (repertórios, [ADR 0029](../decisions/0029-repertorios.md); painel "Telas · Impresso", Repertório, e "PC · Impresso", Biblioteca), de propósito:

- **"Todas as músicas · N"** da barra lateral conta a biblioteca inteira (`library_total`), sem a busca nem o artista; o "N sessões" do topo continua contando com eles.
- **Editor do celular é uma tela cheia** com ✕ e Salvar no pé (o painel tem ✕ e "Salvar" no topo): o Salvar fica ao alcance do polegar, como nos outros formulários do app. O "Adicionar músicas" sobe por cima do editor, fica na URL (`&musicas=1`) e o back o fecha antes do editor.
- **Arrastar pela alça** (≡) troca a linha a cada meia linha andada; na alça, **↑ ↓ do teclado** também movem (no painel do PC, além dos botões ↑ ↓). Sem animação das outras linhas abrindo espaço.
- **"Adicionar a repertório"** no ⋯ da música (o painel só desenha o editor): caixas de marcar que salvam a cada toque, e "Novo repertório" já com a música.
- **Excluir repertório** pede confirmação no próprio pé do editor ("Excluir de vez"), e não num diálogo por cima.
- **Repertório vazio** mostra o estado vazio com "Editar repertório"; link de um repertório excluído mostra "Repertório não encontrado." com "Todas as músicas".
- **Coluna #** (a ordem do show) só aparece filtrando por repertório; a ordenação "Ordem do show" é a padrão ali e some fora dele.

Feitos na #78 (filtros compactos e paginação; painel "Telas · Impresso" e "PC · Impresso", Biblioteca), de propósito:

- ~~**Sem Repertório ▾** na linha de filtros nem na barra lateral: entra com a #77.~~ Veio na #77.
- **Artista pela forma normalizada**: `?artist=` guarda o nome escolhido e o servidor compara pela mesma chave do autocomplete do Adicionar ("Queen Official" = "Queen"). As contagens por estado respeitam o artista.
- **Lista de artistas pelos mais usados** (50; a busca acha o resto), e não em ordem alfabética como no painel: com centenas de artistas, os mais usados vêm primeiro. "Todos os artistas" fica sem contagem.
- **Ordenação na gaveta com as 6 opções** do PC, e não só 4 como no painel.
- ~~**Celular sem rolagem infinita**: 7 por página com a mesma paginação do PC (‹ 1 2 › e "1–7 de N"), como no painel.~~ Voltou a rolagem infinita, de 10 em 10 com "Mostrar mais" de reserva: no celular, as teclas de página atrapalhavam mais que ajudavam.
- **No PC, o artista da linha é um botão** à parte do título (o título abre a música; o artista filtra), com o nome acessível "Filtrar por …" e sublinhado ao passar o mouse.
- ~~**"Todas as músicas · N"** e "N sessões" contam com a busca e o artista aplicados, como já faziam com a busca.~~ Na #77, o "Todas as músicas · N" passou a contar a biblioteca inteira.

Feitos na #115 (Adicionar em painel no PC, sub-issue da #85), de propósito:

- ~~**Sem o ▶ de prévia**, sem a tecla Espaço e sem a etiqueta do tipo de vídeo (#79); a dica do cabeçalho fica só com "↑↓ escolhe · Enter separa".~~ Vieram na #79.
- **Colar link** continua o botão do campo de busca (aparece com o campo vazio; com texto, o ✕ limpa), e não um botão separado ao lado.
- **A Biblioteca por trás** é a de onde se veio (filtro, busca e ordenação, levados no `state` do link), sempre na 1ª página e só para ver; aberto direto pelo endereço, a Biblioteca padrão. Se o painel remontar (a janela vira celular e volta), o fundo volta para a padrão.
- **Separar** sem o ícone, com o selo "Enter"; com a previsão da fila sem espaço ao lado (PC estreito), o botão desce para a linha de baixo.
- **Chip do artista** só aparece quando a lista de artistas é a do texto atual (sem "Artista novo" piscando antes de carregar). O rascunho (`/sessions/:id`) continua com o "já usado · N sessões" dentro do campo.
- **Modo troca** pela fila do PC: "Trocar e separar" volta para onde se estava (a Biblioteca), e não para a tela da música.
- **Na coluna da direita** as setas rolam o formulário, e não trocam o vídeo.

Feitos na #79 (prévia de 30 s e etiqueta do tipo de vídeo, [ADR 0026](../decisions/0026-previa-de-30s.md)), de propósito:

- **Etiqueta "Outro vídeo"** (tracejada, como o Cover) quando o título e o canal não dão pista: o painel só tem os 4 tipos, e a issue pede etiqueta em todos os resultados.
- **A barra do que já tocou fica dentro da thumb**, no pé (4px laranja), na lista e na thumb grande do PC; o painel a desenha 6px abaixo da thumb (na lista) e num trilho de 6px embaixo da thumb grande. O tempo ("0:12 / 0:30") e o "Baixando os primeiros 30 s…" ocupam o selo da duração da thumb grande, como no painel.
- **A barra da prévia do celular** fica no pé da lista (gruda no pé da tela ao rolar), e não flutuando sobre a lista. Com o sheet aberto, ela fica atrás dele, e o ▶ da thumb do sheet toca e para a mesma prévia.
- **Ouvir não escolhe**: o ▶ fica por cima da linha, que inteira escolhe o resultado (a thumb também).
- **Espaço** ouve o escolhido com o foco no resultado escolhido ou fora de botões e campos; num campo é do campo, e num outro botão (o ▶, o ✕) é do botão.
- **Começar a prévia pausa a música da barrinha**; parar a prévia não a retoma.
- A thumb da lista do celular (e a do sheet) passou para **128×72**, a do painel; o sheet ganhou o ▶ e a etiqueta.

Feitos na #116 (mixer do PC, sub-issue da #85), de propósito:

- **Pan** continua o slider (o painel alterna 5 posições a cada clique), como na #76 e na #84; por isso Vol e Pan ficam em duas linhas no cabeçalho da faixa.
- **M e S de 44px** (40×36 no painel), para o alvo de toque.
- **Lápis de Editar artista e título** continua ao lado do título; o painel não mostra.
- **Sem o "voltar ao início"** no transporte, como no painel: o T, a lista dos Trechos e o arrastar no cursor fazem esse papel.
- **Faixas com rolagem** quando a janela é baixa (cada faixa precisa de ~118px para os controles); o resto da tela não rola.
- **Abaixo de 1180px**: LUFS some, o título desce para 30px, as teclas de preset ficam com 104px e a coluna Trechos com 300px.
- **O popover "Todos"** leva o foco para dentro ao abrir, e os atalhos do mixer não disparam com ele aberto.
- **Esqueleto do PC** desenhado aqui (o painel não tem): a estrutura do mixer, com a % e Cancelar no transporte e as ações da falha na coluna Trechos, junto do link do vídeo de origem.

Feitos na #146 (capa grande em 48×48 no acompanhamento e na passagem, [ADR 0026](../decisions/0026-o-som-e-led.md)), de propósito:

- **48×48 em todas as fases**, no celular (272px, LED de ~5,7px) e no PC (480 / 400px), sem trocar de resolução no meio. O painel Impresso desenha a capa grande em 16×16; este é o desvio mais visível. Os ícones pequenos (Biblioteca, barrinha, fila, mixer) seguem 16×16.
- **Fila e download continuam como hoje, em blocos de 3×3 LEDs** sobre a grade de 48×48 (o sequenciador, o sinal e o ruído são desenhados em 16×16 e ampliados por bloco). A falha também: o LED vermelho é um bloco de 3×3, a rachadura e os LEDs presos também.
- **A capa vem do painel 48×48 do servidor** (`cover.json`, o mesmo da porta, com o mesmo cache); antes de ela existir só aparecem os padrões. A thumb larga do YouTube (60×34) é recortada no quadrado do meio (34×34) e ampliada para 48×48 no front (bilinear). Se o painel falhar ao carregar, o ícone de 16×16 vira blocos de 3×3 (último recurso).
- **Separando:** a capa acende ponto a ponto (2304), espalhada, **na mesma ordem para a mesma capa** (semente = o ícone do banco).
- **Capa que muda no meio do job:** o painel segura o desenho antigo e troca por um fade de 240ms quando o novo chega; sem piscar.
- **Cor do painel grande** = a do painel da porta (`brilho 1`, apaga mais cedo), diferente do ícone 16×16.
- **Trama de 1px** (`--led-grid-strong`) no 48×48, em vez dos 2px do 16×16: com LED de ~5,7px, 2px comeriam um terço do LED.
- **Passagem Pronta → mixer:** parte do 48×48 e pousa no ícone 16×16 do visor; o ícone sobe por cima de 55% a 100% da viagem, já pequeno, como o ícone da porta. Com "reduzir movimento", o fade curto de sempre.

Feitos na #129 (PR 4, ondas do mixer em LED e passagens, [ADR 0026](../decisions/0026-o-som-e-led.md)), de propósito:

- **Mixer A deitado** também ganha a onda em LED (preenche a altura do visor); a Mixagem deitada fica como estava. ~~Os Trechos (em pé e deitado) seguem com a onda em tinta.~~ Desde a #138, os Trechos também têm a onda em LED.
- **Teclas da Mixagem**: o painel põe as marcas de 18px sem quadrado; aqui o quadrado das mini-barras encolhe (30 → 24px; 18px ao lado do nome nas teclas de 48px), para caber nos 64 e 48px sem cortar o nome. Desde a #282 o nome tem até duas linhas de 13px nas teclas de 48px e abaixo de 400px de largura (aí, com o quadrado de 22px ao lado).
- **Abaixo de 840px, as teclas do mixer A** mostram o nome numa linha (com 72px, duas linhas não cabem com o quadrado).
- **Forma da fita na pronta** só dos 4 stems (sem a energia de origem), para a fita e a onda do visor casarem na passagem.
- **Passagem do PC**: as 4 camadas descem com a forma da fita (pilha) e cruzam com a onda de cada faixa no fim (82–100%), como no painel; o mixer aparece de 55% a 90%.
- **Sem pouso** (ex.: celular deitado, onde o mixer não tem a onda no mesmo lugar) ou com "reduzir movimento", a passagem vira um fade curto.
- **"Abrir mixer"** tira o `?view` da URL sem empilhar (o back continua voltando à Biblioteca).

Feitos na #129 (PR 3, tela de acompanhamento em LED, [ADR 0026](../decisions/0026-o-som-e-led.md)), de propósito:

- **Pronta vista ao vivo** espera "Abrir mixer"; ~~o toque troca para o mixer no lugar, ainda sem a passagem (capa → ícone, fita → onda), que é do PR 4~~ a passagem veio no PR 4.
- **Pronta aberta direto** vai para o mixer, com um cabeçalho mínimo enquanto o mix carrega (o painel não desenha esse caso); o ícone dele é o `DoorTarget`, para a porta continuar pousando.
- **Ícone pequeno** (pílula, fila do PC, Biblioteca): separando acende, baixando mostra o sinal subindo (sem relógio: muda só quando a % muda), fila parado, falha cinza com um LED vermelho (o 1º da ordem de acender daquela capa), cancelada cinza sem vermelho.
- **Fita depois da falha**: o áudio baixado é apagado ao terminar o job (também na falha e na cancelada), então a fita só tem a forma se a tela já tinha os peaks de origem; aberta depois, mostra o trecho até onde parou sem forma.
- **Celular deitado** (#136, ainda sem desenho): a mesma tela em pé, na coluna da casca.
- **Reduzir movimento**: sequenciador parado, passagens e conserto viram fade de 120 ms, falha e cancelada direto no estado final. Com a aba escondida, o relógio para e volta no estado atual, sem replay.

Feitos na #68 (movimento, [ADR 0024](../decisions/0024-movimento.md)), de propósito:

- **Fundo da porta** com o próprio painel em LED desfocado, e não a thumb do YouTube: funciona sem rede e já está no app.
- **A porta só abre** para a música pronta, com capa em LED, que não está no player. A que já toca abre pela barrinha se expandindo; processando, falhou e rascunho abrem direto; com "reduzir movimento", nunca.
- **Tocar na porta (ou Esc) pula** para o pouso em 200 ms (proposto no painel, não prototipado).
- **A música abre por baixo** aos 15% da porta (o fundo já cobriu a Biblioteca); no painel, a Biblioteca some aos 0,45 s e o mixer aparece aos 2,35 s.
- **Celular deitado**: a porta põe o título ao lado do painel, como no PC (o painel só desenha em pé).
- **Adicionar no PC**: o painel sobre a Biblioteca só aparece e some (tempo das gavetas); o painel do design só anima o do celular.
- **Chip de estado sem transição de cor** (estava na issue antiga): o acender da capa já mostra o progresso.
- **Escurecer no toque** com tinta a 16% por cima; nos botões de tinta cheia, pelo brilho (a tinta sobre tinta não aparece).
- ~~**Virada do processando**: o esqueleto fica à vista o tempo da tinta (~300 ms) antes de o mixer assumir, para os tracejados se preencherem à vista.~~ Saiu com o esqueleto na #129.

Feitos na #81 (capa do álbum, capa gerada e Trocar capa, [ADR 0025](../decisions/0025-origem-da-capa-e-capa-gerada.md)), de propósito:

- **Antes da separação** (sem álbum e sem thumb), o ícone do app, e não um painel cinza: a capa gerada precisa dos peaks.
- **Capa gerada**: ícone e painel com os mesmos parâmetros sorteados (no painel, cada tamanho sorteava os seus); no Blocos com nº de blocos ímpar, o meio bloco de deslocamento é arredondado para baixo. As cores são as dos stems do tema escuro nos dois temas, como no painel.
- **Trocar capa no PC**: o painel só desenha o celular. No PC é um diálogo de 880px com a prévia (292px) e "Na lista" à esquerda, as opções à direita (com a divisória de tinta) e Cancelar / Usar esta capa no rodapé.
- **Prévia de 196px** no celular (200 no painel), para cada LED cair em 4px sem moiré; a prévia é sempre quadrada, também para quadros do vídeo e imagens largas.
- **Entra também pelo ⋯ do mixer no celular** (em pé e deitado), além do ⋯ da Biblioteca; o ‹ e o Cancelar fecham (voltam para onde se estava).
- **Começa na capa atual**: automática selecionada ("Manter a automática"); escolhida à mão, a atual fica na prévia e o "Usar esta capa" só acende ao escolher outra.
- **Sortear de novo** começa num nº sorteado (ou no da gerada atual); o ↶ guarda até 20 sorteios.
- **Gerar sem stems** (música que falhou): a seção mostra "Precisa dos stems: reprocesse a música para gerar."

Trocar capa animado (depois da #81), de propósito, com o vocabulário do acompanhamento ([ADR 0026](../decisions/0026-o-som-e-led.md)):

- **A prévia grande é uma cena de LED 48×48** (`features/cover/CoverPreview.tsx`, quadros em `previewFrames.ts`): ao abrir, a capa **acende** LED a LED; trocar de opção é a troca espalhada (`scatter`) do acompanhamento, em 560 ms, a partir do que está na tela. O `requestAnimationFrame` só roda enquanto algo anima.
- **Buscando** (as opções demoram: o servidor busca o álbum e baixa as imagens): a prévia já mostra a **capa atual** (não mais "Sem capa"), um pouco apagada, com a linha clara do "procurando a capa" varrendo; ao lado, "Buscando outras capas…". As opções viram **duas linhas de 3 painéis apagados** com a varredura em degraus de uma linha de LED, defasada entre eles, em vez do texto solto.
- **Sorteando** (a capa gerada nova ainda não chegou): a prévia vira um **dado de LED**, blocos de 3×3 nas cores dos stems trocando a cada 100 ms, e a capa sorteada entra LED a LED quando chega; o ícone "Na lista" e o quadradinho da gerada ganham a faixa de luz, e o dado do botão dá uma volta.
- **Opções**: entram em cascata quando chegam; o LED afunda ao tocar e o escolhido ganha a moldura deslocada (4px, `--offset`).
- **Reduzir movimento**: a troca vira fade de 120 ms, sem varredura nem dado (a prévia fica na capa anterior até a nova chegar).
- **Seção vazia some** (sem álbum achado, vídeo fora do YouTube); "Voltar para a automática" só aparece se houver automática.
- **Imagem do aparelho**: JPEG, PNG ou WebP até 10 MB, conferida e reduzida no servidor (no painel, reduzida no aparelho); o erro aparece embaixo do botão.
