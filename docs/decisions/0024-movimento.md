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
  - `screen` (#230): **só Presets** ↔ mixer/Mixagem/Trechos da mesma música; a tela nova entra com fade de `--dur-sheet-in` (só `opacity`) e, por dentro, a lista de Presets **sobe em cascata** como a Mixagem (#244): `screen-rise` de `--dur-mixing` × 0,6 com `--ease-out` e deslocamento de 16 px × `--motion` (com "reduzir movimento" sobra o fade). A navegação de Presets (`presetsNav`, só a tela do celular) e o `useUrlParam('view')` pedem `viewTransition`, mas **a Mixagem e os Trechos optam por sair**: são estados do mesmo `SimpleMixer` e animam por dentro (R19 e #247, abaixo);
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

### Mixer, Mixagem e Trechos: o mesmo componente (#247)
Os Trechos eram outra tela (`SectionsScreen`) e, por isso, a troca era só um fade com `screen-rise`: não havia um elemento em comum para o visor encolher ou as teclas se moverem, ao contrário da Mixagem. Agora **os Trechos são um terceiro estado do `SimpleMixer`** (`?view=trechos` → `data-view="trechos"`), e `SectionsScreen` saiu.
- **O que os dois estados compartilham** vem de `[data-compact]` no `SimpleMixer.module.css`, com as mesmas transições (`--dur-mixing`, `--ease-out`): o visor baixa e o relógio encolhe para o lado do título, as teclas de preset diminuem (92 → 64, 72 → 48, 44) e sobem, o "Mixagem" vira "Todos · N", o ⋯ some e o ‹ volta ao mixer.
- **No lugar dos stems entram os Trechos**: o resumo do trecho aos 20% da troca, o cabeçalho da lista aos 28% e as linhas já existentes uma a uma (36%, 44%, 52% e as demais com a 4ª, 60%), com as pontas (Começo aqui e Fim aqui) junto da 2ª linha. É a mesma cadência dos stems (o 1º aos 20%, os outros a cada 8%); a saída é a dos stems (30% da troca, sem atraso). O painel é montado sempre (inerte e `aria-hidden` fora dos Trechos), senão nada transitaria.
- **Só mudam o que cada tela faz, sem mudar botões**: o tempo ganha décimos (o cursor anda de 0,1 em 0,1) e o título abre mais espaço para ele; a onda acende o trecho ou o rascunho e não prende o cursor (com `lit` e `lock` por `view`); o transporte vira o fino (−0,1/+0,1, na mesma caixa de 84×80). A onda tem as mesmas linhas do mixer, para não "pular" no meio da troca (em celular baixo, 6, não 8). O "de 4:28" do relógio e o título centralizado de antes saíram; o ⋯ e o "Salvar" não aparecem nos Trechos. As teclas de preset e o "Todos · N" passam a existir nos Trechos, como na Mixagem.
- **Roteamento:** ida e volta pedem `viewTransition: false` (e `classifyTransition` devolve `none` para trechos ↔ mixer/Mixagem), como a Mixagem; o `SectionDialogs` só monta nos Trechos.
- **Reduzir movimento:** vale por token, como na Mixagem (`--motion` 0 e durações em `--dur-fade`): sobra um fade curto e o visor e as teclas trocam de tamanho em 120 ms.
- **Medido** (Chromium com toque, 360×740, 390×844 e 412×915, com e sem clique, com e sem loop): a página não rola, o puxador (602, 706 e 777 px de topo) e o transporte ficam no mesmo pixel no mixer, na Mixagem e nos Trechos, e a lista dos Trechos mostra de 85 px (360×740 com loop, ~1,5 linha) a 265 px. As amostras por quadro mostram o visor 249 → 184 px e as teclas 92 → 64 px em ~360 ms nos dois sentidos, inclusive pelo back do Android, e os blocos subindo na cadência acima.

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

### Treino em teclas, gaveta arrastável e popover (#249)
- **Toque.** As teclas do Treino (`features/training/Key`) escurecem com `--press-shade` em `--dur-dim`; só as −/+ da velocidade e do ritmo mantêm a inversão afunda/volta (`--dur-press-in`/`--dur-press-out`). Teclas de escolha (60–100%, passo, contagem) não afundam: a seleção é o estado, não o toque.
- **Gaveta acompanha o dedo.** O puxador de 56 px (`touch-action: none`) arrasta a gaveta: a posição é aplicada direto no elemento (`transform` e a opacidade do véu, fora do React; o React só muda na fase e na intenção). Ao soltar, a animação (`rise`, `sink`, `scrim-in`, `scrim-out`) parte de onde o dedo largou (`--from`, `--from-op`) com `--dur-sheet-in`/`--dur-sheet-out` e `--ease-out`/`--ease-in-out`. Abre passando de 38% da altura ou com velocidade para cima > 0,45 px/ms; fecha passando de 28% para baixo ou > 0,5 px/ms; folga de 6 px antes de contar como arrasto. O toque simples abre como antes (Enter e Espaço também, com o foco indo para "Fechar" e voltando ao puxador).
- **"Reduzir movimento":** `--motion` 0 tira o deslocamento e deixa só o fade (`opacity: var(--motion)` nos keyframes); o arrastar continua acompanhando o dedo, porque é entrada direta, não animação.
- **Popover do PC:** entra deslizando da esquerda na janela estreita (mesmo `pop-in`/`pop-out`, `--dur-fade` com "reduzir movimento").
- **Exceção ao "quieto enquanto toca" e ao "nada em loop":** as **batidas do Tempo 1** (quatro luzes, a da batida de agora acende) piscam com a música tocando. É informação, não enfeite: mostram onde cai o 1 que o usuário está ajustando. Rodam num rAF (`useBeatLights`), trocando uma classe fora do React, só quando o Clique está ligado e o painel aberto; param ao pausar. O selo "Treino ativo" do puxador entra e sai só com fade.

## Consequências
- Duração ou curva nova entra como token; o teste acusa literal.
- Links novos para a tela da música devem passar `viewTransition`, senão o back dela não anima.
- Uma gaveta fechada some depois da animação. Nos testes, no jsdom, ela continua sumindo na hora.
- O custo real do blur da porta na GPU do Android e o "de ouvido" ficam para o ensaio do fechamento da F7.
