# 0024: Movimento: tokens, View Transitions no roteador e a porta em camada própria

- **Status:** aceita (2026-12-02)
- Issue [#68](https://github.com/Arthur-Luciani/stemma/issues/68), item 8 da [F7](../plan/F7-impresso.md). Desenho: painel Impresso, página "Movimento" (a porta, Adicionar sobe, barrinha → mixer, gavetas, toque e estados, tocando) e "PC · Impresso" (a porta no PC e as três voltas); porquês em [`exploracao-identidade.md`](../design/exploracao-identidade.md), seção "Movimento".
- Completa a [0020](0020-navegacao-biblioteca-inicial.md) (as trocas de tela animam) e a [0017](0017-player-global.md) (a barrinha sai animada). Usa o painel grande da [0021](0021-capa-em-painel-de-led.md).

## Contexto

O app trocava de tela num corte, o toque não respondia, e gaveta e barrinha sumiam sem animação. Nada atrasava o unmount. Havia 10 CSS com duração e curva soltas.

O painel decidiu os princípios:
- corte seco, com a curva de saída `cubic-bezier(.2,.8,.2,1)` e **sem mola**;
- mexer como papel;
- a moldura deslocada é a assinatura: os botões com moldura afundam sobre ela;
- quieto enquanto toca;
- **a porta é o único momento grande**;
- "reduzir movimento" vira fade curto.

A porta (abrir uma música pronta) não é uma troca entre duas telas. No meio existe uma cena que nenhuma das duas tem: o painel de LED grande, o fundo desfocado, título e artista. Ela dura ~3 s no celular e 2,4 s no PC.

## Decisão

### Tokens
- Curva e duração só em `frontend/src/styles/tokens.css`:
  - curvas `--ease-out`, `--ease-in` e `--ease-in-out`, que são as 3 do painel;
  - durações por papel (`--dur-press-in`, `--dur-sheet-in`, `--dur-door`…).
- No PC, `--dur-door` (2,4 s) e `--dur-return` (0,6 s) trocam pela mesma query do `DESKTOP_QUERY`.
- **"Reduzir movimento" num lugar só**, no próprio `tokens.css`:
  - `--motion` vira 0, e os deslocamentos são multiplicados por ele, o que deixa só o fade;
  - as durações viram `--dur-fade` (120 ms);
  - o toque e a tinta viram 0 ms.
- O teste `src/styles/motion.test.ts` falha:
  - se um CSS tiver duração ou curva literal em `transition`/`animation`;
  - se um componente animar por `style` inline.
- O `LIGHT_UP_MS` do `LedCover` (o acender da 0021) é um rAF curto e fica de fora.

### Saída animada (`usePresence`)
- `src/ui/usePresence.ts` mantém o elemento montado com `closing` até o `animationend` dele.
- Sem animação na saída (jsdom, ou animação não definida), desmonta na hora. Há um teto de 1 s.
- O `Modal`, e com ele as gavetas e os diálogos, e a barrinha usam isso.
- O foco devolvido e o Esc não mudam.

### Trocas de tela: View Transitions pelo roteador
- O `RouterProvider` vem de `react-router/dom`, que traz o `flushSync` pedido pela transição.
- Os links que abrem uma música ou o Adicionar passam `viewTransition`:
  - a linha da Biblioteca e o "Abrir mixer";
  - a barrinha, a fila e o dock;
  - o Adicionar e o "Buscar no YouTube";
  - o `useGoBack` quando troca a entrada.
- **O roteador só anima o POP (back do Android, ‹) se a ida foi com transição.** Ele guarda o par de caminhos. Por isso todo link para `/sessions/:id` pede a transição, inclusive o da porta, cuja transição não anima nada.
- `src/app/viewTransitions.ts` se inscreve no roteador **antes** do `RouterProvider` (os inscritos rodam na ordem). Ele põe no `<html>` o tipo da troca em `data-vt`, antes de a tela velha ser capturada:
  - `add-open` / `add-close`: o Adicionar sobe sobre a Biblioteca escurecida e desce (no PC, o painel só aparece e some);
  - `bar-open`: a tela cresce do retângulo da barrinha (`clip-path`), lido do DOM na hora;
  - `bar-close`: o ‹ de quem veio pela barrinha encolhe até ela;
  - `return`: sair do mixer da música do player; o mixer some, e o ícone viaja até a barrinha;
  - `door`: sem animação;
  - `screen` (#230): Trechos e Presets ↔ Mixagem/mixer da mesma música; a tela nova entra com fade de `--dur-sheet-in` (só `opacity`) e, por dentro, **sobe em cascata** como a Mixagem (#244): visor, resumo e lista de Trechos, e a lista de Presets, `screen-rise` de `--dur-mixing` × 0,6 com `--ease-out` e deslocamento de 16 px × `--motion` (o puxador e o transporte ficam parados; com "reduzir movimento" sobra o fade). `useUrlParam('view')` e a navegação de Presets (`presetsNav`, só a tela do celular) pedem `viewTransition`, e a entrada na Mixagem opta por sair (ela já anima por dentro, R19);
  - `none`: o resto, em corte.
- As animações ficam em `src/styles/viewTransitions.css`. A capa que viaja tem o nome `player-cover`, dado só nesses tipos (`DoorTarget.module.css`), para nada flutuar por cima nas outras trocas.
- **Sem `document.startViewTransition`** (navegador antigo, jsdom), o roteador troca direto.

### A porta: camada própria
- Não é View Transition. Durante uma transição, a página não recebe toque e a cena do meio não existe em nenhuma das telas.
- `src/features/door/`:
  - `door` é um store fora do React, como o `player`;
  - `DoorLayer` fica na casca, acima de tudo (`--z-door`);
  - o `LedPanel` (`src/ui/`) desenha o painel 48×48 (ou 60×34) num canvas, uma vez por grade.
- O movimento é CSS com keyframes em fração de `--dur-door`, nas proporções do painel:
  - o painel cresce de 0 a 20%;
  - o título e o artista entram e saem;
  - o painel pousa de 78,3% a 98,3%.
- As posições de origem e de pouso vão em variáveis CSS. O pouso é o ícone com `DoorTarget` (cabeçalho do mixer ou do esqueleto), medido no DOM por rAF até ficar estável, sem re-render.
- **O pouso é uma animação à parte**, criada só depois de o ícone do mixer ser medido (ajuste do ensaio, #124 item 3):
  - `door-fly` cresce o painel e o segura até 78,3%; `door-land` desce nos 20% finais e só começa com o pouso estável por 3 quadros (ou 500 ms sem ícone: volta à origem);
  - o motivo: o Chrome roda `transform` no compositor com os keyframes resolvidos quando a animação começa. Numa animação só, as variáveis do pouso medidas depois não chegavam, e o painel pousava onde estava a linha tocada da Biblioteca. O `getBoundingClientRect` mostrava o lugar certo; só a tela (vídeo, print) mostrava o erro;
  - o pular usa o mesmo caminho: para onde está e desce quando o pouso estiver medido.
- **O quadrado do meio pousa no ícone.** O painel largo (60×34, das thumbs) é recortado (`clip-path`, `--crop`) até o quadrado do meio, que é o mesmo recorte do ícone 16×16, e é esse quadrado que parte do ícone da linha e pousa no do mixer. Antes ele pousava como uma faixa de 44×25 no meio do quadrado.
- **Nas pontas, a porta é o próprio ícone.** Um `LedCover` 16×16 no quadrado do meio some no começo e volta no fim do pouso, com o contorno e a trama compensando a escala. O ícone do mixer fica escondido (`html[data-door]`) enquanto a porta está aberta. O último quadro é igual ao mixer, sem troca de grade nem de cor.
- **O painel fica fixo desde o toque.** O toque espera o `cover.json` por até 300 ms (`PANEL_WAIT_MS`); sem ele, a porta inteira usa o ícone 16×16. Antes, o painel chegando no meio trocava a forma no ar (quadrado → faixa).
- **A música abre por baixo** quando o fundo já cobriu a Biblioteca (15%). O mixer monta e carrega durante a porta.
- **Toque ou Esc pulam** para o pouso (`--dur-skip`). Voltar no meio fecha a porta. Um timer de segurança fecha a porta se o fim da animação não vier.
- **Quando abre:** só para a música pronta, com capa em LED, que não está no player, e sem "reduzir movimento".
  - A música que já toca abre pela barrinha (`bar-open`).
  - Processando, falhou, rascunho e música sem capa em LED (de antes da #80, sem o `covers`) abrem direto.
- **Fundo:** o próprio painel em LED, desfocado. Não usa a thumb do YouTube, que pede rede e não está no app.
- **Backend:** `GET /api/sessions/{id}/cover.json` serve o painel que o pipeline já gerava (404 `cover_not_found` sem capa). O app busca o painel no toque da linha. Sem ele, a porta usa o ícone 16×16 ampliado.

### Áudio
Os stems são 4 `<audio>` ([0012](0012-audio-engine-sincronia.md)), e o som não depende da thread principal. A ressincronia de 25 ms depende. Por isso, todo movimento é `transform`/`opacity`/`clip-path` em CSS ou View Transition, e o React só troca fases.

Medição feita (Playwright, Chromium headless, CPU 4× mais lenta, música tocando, 20 ciclos de volta, Adicionar, gaveta e barrinha → mixer):
- espalhamento entre os 4 stems: máximo de 0,84 ms e p95 de 0,03 ms, longe do limite de 30 ms;
- nenhuma tarefa longa registrada.

### Polimento do Treino e das telas do mixer (#230)
- `ui/Collapse` (`grid-template-rows` 0fr ↔ 1fr + fade, `--dur-fill`, com `usePresence`) abre e fecha "Subir aos poucos" e o Clique (contagem e Tempo 1).
- Popover do Treino no PC: `pop-in`/`pop-out` (6 px × `--motion` + fade, `--dur-fade`), com `usePresence`.
- Gaveta: a descida e o véu usam `--ease-in-out`. Faixa do Clique na Mixagem: fade na entrada e na saída.
- Toque: botões do Treino trocam fundo e cor em `--dur-press-out` e afundam em `--dur-press-in`. Nada em loop, só `opacity`/`transform`/`grid-template-rows`.

## Consequências
- Duração ou curva nova entra como token; o teste acusa literal.
- Links novos para a tela da música devem passar `viewTransition`, senão o back dela não anima.
- Uma gaveta fechada some depois da animação. Nos testes, no jsdom, ela continua sumindo na hora.
- O custo real do blur da porta na GPU do Android e o "de ouvido" ficam para o ensaio do fechamento da F7.
