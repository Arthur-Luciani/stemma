# 0038 — Navegação em abas no pé: Músicas, Partituras e Prática

- **Status:** aceita (2026-12-18)
- Revê a [0020](0020-navegacao-biblioteca-inicial.md): o celular volta a ter uma barra no pé, agora com três seções. A Biblioteca continua sendo a tela inicial (a raiz de Músicas). Mexe no empilhamento do pé da 0020 (#124) e na barrinha da [0017](0017-player-global.md).
- Issue [#289](https://github.com/Arthur-Luciani/stemma/issues/289), parte do épico [#288](https://github.com/Arthur-Luciani/stemma/issues/288) (Prática de rudimentos). A implementação é a [#291](https://github.com/Arthur-Luciani/stemma/issues/291).
- Desenho: [protótipo de navegação](https://claude.ai/artifact/LQNMqozGZAgy8jJi5kbJS1) (Opção B, "Ícones das abas, refeitos" e "Nomes para as duas abas novas") e [protótipo da Prática](https://claude.ai/artifact/R1PwW9gst5penk7xRNyYvL), que usa as mesmas abas.

## Contexto

Até aqui o Stemma era um app de uma seção só: a Biblioteca abre o app, o Adicionar é uma ação e a música abre em tela cheia (0020). A Prática de rudimentos (#288) é um assunto separado das músicas: não parte de uma música, tem lista, histórico e resultados próprios. E as Partituras (a bateria de cada música escrita em notas) vêm depois, com o mesmo peso. As duas precisam de um lugar fixo, que não dependa de passar pela Biblioteca.

O protótipo de navegação comparou quatro formas de chegar às seções novas sem mexer na Biblioteca, e a escolhida foi a **Opção B, abas no pé**.

## Decisão

### Três seções
| Aba | Raiz | O que tem |
|---|---|---|
| **Músicas** | `/` | O app de hoje, intacto: Biblioteca, Adicionar, a música e o mixer, Treino, repertórios, nuvem |
| **Partituras** | `/partituras` | Por enquanto, uma tela vazia dizendo que vem depois |
| **Prática** | `/pratica` | Os rudimentos ([ADR 0039](0039-engine-de-pratica.md)); as subtelas (praticar, resultado, histórico, Seu treino) ficam sob `/pratica/…` e são fechadas nas issues das telas (#292, #293, #296, #297) |

- **A aba ativa vem do caminho:** `/partituras…` é Partituras, `/pratica…` é Prática, e todo o resto (inclusive `/add`, `/sessions/:id`, `/nuvem…`, `/sobre`) é Músicas. Nenhum estado guarda a aba; a URL basta (CLAUDE.md: toda tela tem URL).
- **Os nomes:** Músicas fica. "Partituras" e "Prática" foram os recomendados no protótipo: dizem o que tem lá dentro. "Treino" ficou de fora porque o mixer já tem um Treino ([ADR 0033](0033-velocidade-de-treino.md)); "Lab" (o nome de trabalho) soava técnico.
- **O `start_url` do PWA continua `/`**: o app abre em Músicas, na Biblioteca, como na 0020.

### Histórico (back do Android)
- **Tocar numa aba empilha a raiz dela** (`navigate(raiz)`), e o back volta para a tela de onde se veio, na outra aba. Tocar na aba em que já se está, a partir de uma subtela dela, volta para a raiz da aba trocando a entrada (`replace`), sem empilhar a raiz de novo. Na raiz, tocar de novo não faz nada.
- **Cada aba abre na raiz.** Nesta versão a aba não lembra a última subtela visitada; se a falta fizer diferença no uso, entra depois.
- As regras da 0020 para dentro de Músicas não mudam (o `replace` da busca do Adicionar, o `useGoBack('/')` do ‹ da música e do Adicionar).

### Celular: a barra no pé
- **A barra de abas fica no pé**, acima da safe area: três botões do mesmo tamanho, 64 px de altura (alvo de toque bem acima de 44 px), ícone de 30 px e rótulo de 12 px em negrito embaixo. Borda de 3 px de tinta em cima; a aba ativa ganha um traço de 4 px de tinta sobre essa borda e o texto em tinta; as outras ficam em tinta apagada (`--muted`). Fundo do papel do app. É um `<nav>` com rótulo, e a aba ativa tem `aria-current="page"`.
- **Empilhamento**, de baixo para cima: safe area → abas (64) → barrinha da 0017 (64), quando há música → Adicionar (56, só na Biblioteca, como hoje) → toasts. Assim a barrinha fica logo acima das abas, como nos dois protótipos e como num app de música. Os offsets da 0020 (`--player-offset`, `--foot-offset`) passam a somar a altura das abas; o nome do token novo fica para a #291.
- **Onde as abas aparecem:** em toda rota que não é `fullscreen`. A música (`/sessions/:id`, com o mixer) e o Sobre (`/sobre`) continuam em tela cheia, sem abas, como na 0020. As telas da Prática mostram as abas, como no protótipo da Prática; o que a tela de tocar faz com a barrinha fica para a #293 (ver a [0039](0039-engine-de-pratica.md)).
- **Deitado** (#84): a barra segue a coluna em pé centralizada, como a barrinha e o Adicionar. A família do mixer, em tela cheia, não tem abas.

### Ícones: emblemas geométricos
O conjunto escolhido no protótipo, no espírito das capas de rock progressivo dos anos 70: três formas simples, uma por seção.

| Aba | Forma | Desenho |
|---|---|---|
| Músicas | Círculo | **Vinil com selo**: sulcos em tinta e o selo laranja no centro |
| Partituras | Retângulo | **Folha com pauta**: a pauta em faixas e duas notas |
| Prática | Triângulo | **Metrônomo em triângulo**: o pêndulo marcando o tempo |

- **Apagado:** a forma no papel, com o traço em tinta apagada.
- **Aceso:** traço em tinta cheia, mais a **moldura deslocada em laranja** (a mesma forma, cheia de `--offset`, deslocada para baixo e para a direita, como a sombra dura do Adicionar), sem sombra difusa.
- Os ícones são SVG inline do app (em `ui/`), com cores só por tokens, e decorativos (`aria-hidden`): o rótulo da aba é o nome acessível.
- O ícone do Sobre e o do sino de avisos passam para o mesmo estilo de emblema na [#287](https://github.com/Arthur-Luciani/stemma/issues/287), que pode andar junto com a #291.

### PC
As mesmas três seções, com as mesmas rotas. **Onde elas ficam no PC** (na topbar da 0020, ao lado do logo, ou numa barra lateral) a #291 decide com print no PR e registra aqui num adendo. O que não muda: o logo vai para `/`, o + Adicionar e os avisos continuam na topbar, e cada seção tem URL própria.

Descartado:

- **Opção A, seletor no topo:** a seção atual vira um seletor no cabeçalho. As outras seções ficam escondidas atrás de um toque, e o cabeçalho de cada tela perde espaço para ele.
- **Opção C, menu no nome:** tocar no "stemma" abre a lista de seções. É o caminho menos visível dos quatro: quem não sabe do menu não acha a Prática.
- **Opção D, botões na Biblioteca:** Partituras e Prática entram como botões dentro de Músicas. Elas viram subtelas da Biblioteca (o back sempre volta para ela), o que não condiz com seções do mesmo peso.
- **Abas no pé com a barrinha embaixo delas:** a barrinha é do player global e muda de tela para tela; as abas são fixas. Com as abas na borda, o lugar delas não muda com ou sem música, e o dedo acha a mesma posição sempre.
- **Os ícones de fonte de símbolos** (`library_music`, `biotech`…) do primeiro rascunho e as outras famílias de emblema do protótipo (disco em fatias, ondas em camadas, anéis de stems, disco de faixas): o vinil, a folha e o metrônomo foram os que ficaram, cada um com uma forma diferente para achar a aba sem ler.

## Consequências
- O pé do celular ganha 64 px fixos em toda tela que não é tela cheia. A lista da Biblioteca e os toasts somam esse espaço (os offsets da 0020).
- Os E2E e os prints (`docs/assets`, [ADR 0037](0037-biblioteca-de-demonstracao.md)) passam a mostrar a barra de abas; a #291 refaz os prints.
- `/partituras` existe antes de ter conteúdo. A tela vazia diz que vem depois, sem botão que leve a lugar nenhum.
- A seção Músicas não muda por dentro: a 0020 continua valendo para ela, menos o empilhamento do pé, que agora começa nas abas.
- A decisão do PC, quando a #291 fechar, entra como adendo nesta ADR.

## Adendo (2026-12-19, #291): implementação e o lugar das abas no PC

- **PC: as abas ficam na topbar, logo depois do logo**, na ordem Músicas, Partituras, Prática: emblema de 26 px e o nome ao lado (15 px em negrito), tinta apagada nas outras e tinta cheia na ativa, com o traço de 4 px de tinta sobre a borda de baixo da topbar (o espelho do traço de cima no celular). A barra lateral ficou descartada porque a Biblioteca do PC já tem uma (#114), com a barrinha no pé; uma segunda coluna empurraria a lista e o painel da música para dentro. Na topbar, as abas aparecem em toda tela, inclusive na da música (que é da seção Músicas), e o resto da topbar não muda.
- **Tokens:** `--tabbar-height` (64 px, a barra do celular sem a borda) e `--tabs-offset` (a barra com a borda), que a casca do celular define fora da tela cheia. A barrinha, o Adicionar, os toasts e o respiro da lista somam `--tabs-offset`; na tela cheia ele não existe e vale 0, então o mixer, o Sobre e a nuvem continuam como antes.
- **A barrinha mantém o desenho dela** (borda de tinta, respiro de 12 px dos lados e embaixo), agora 12 px acima das abas, em vez da faixa colada às abas do protótipo: o resto do app não muda de cara.
- **O histórico** segue as regras desta ADR num helper puro (`app/tabs.ts`: `tabForPath`, `tabMove`); Ctrl/⌘+clique numa aba fica com o navegador (abre em outra aba).
- **Partituras e Prática** mostram, por enquanto, o título e o cartão tracejado de "ainda não" com o emblema apagado; a Prática troca isso pela lista de rudimentos na #292.
- **Os ícones de linha da #287** (o "i" no quadrado do Sobre, no celular e no PC, e o sino dos avisos) entraram junto, em `ui/Emblem.tsx`, com os emblemas das abas.
