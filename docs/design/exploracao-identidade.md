# Exploração de identidade visual (#66, #69)

Registro de duas sessões:

- **2026-11-25/26:** tentativas de dar uma cara própria ao app, sem direção escolhida (seções "Contexto" a "Outras lições").
- **2026-11-26/28:** sessão dedicada ao processo criativo. **Direção escolhida: Impresso.** Telas do celular (em pé e deitado), do PC e movimento prototipados; capa, prévia e contraste decididos. O projeto antigo no Claude Design foi descontinuado. Ver [Sessão 2: a direção Impresso](#sessão-2-a-direção-impresso).

- Painel com todas as rodadas (Design artifact, privado), **fonte da verdade visual**: https://claude.ai/artifact/LepaQsZL2pTcuJckKy14u1
  - **Telas · Impresso**: as telas do celular escolhidas, em claro e escuro, interativas (modo Play); celular deitado; Trocar capa e capas geradas;
  - **PC · Impresso**: mixer, Biblioteca (fila, repertório, Sobre), Adicionar, porta e as opções de volta;
  - **Movimento**: a porta (abrir música), os outros movimentos e a capa acendendo, em claro e escuro;
  - **Amostras (26/11)**: as rodadas da sessão 2 (Impresso, Aceso, Marcado à mão, Impresso A/B, itálico);
  - **Exploração (A–D)** e **Repaginada (E–G2)**: histórico da sessão 1.
- Issues: #66 (ideia-mãe), #67 (navegação), #68 (movimento), #69 (identidade).

## Contexto de uso (o que guia tudo)

- 90% do uso é **no celular, num suporte, enquanto o usuário toca bateria**: a ~1 m, com as baquetas na mão. Ele usa o app para tocar as músicas e praticar junto.
- Toca normalmente **com luz**, mas quer **tema escuro** também.
- A sala de ensaio atual é improvisada: **não serve de referência**.

## Gosto do usuário

- Discos: *Genesis* (1983), *Rage!* (Lettuce), *90125* (Yes), *Moanin'* (Art Blakey, 1959).
- Bandas: Genesis, Yes, Pink Floyd, America, Camel. Jazz: Miles Davis, Art Blakey, Clifford Brown.
- Não gosta de app genérico, "padrão, sem criatividade". **Também não gosta** quando a criatividade passa do ponto e **perde a praticidade**.
- Não tinha definições prévias de como o app deveria ser.

## Decisões que já valem (independem da identidade)

- **Navegação da #67**: a Biblioteca é a tela inicial; o botão **Adicionar** abre a busca/colar link; a aba Mixer sai.
- **A tela da música e o mixer viram uma só**: a música pronta abre direto no mixer; a que está processando mostra o progresso no mesmo lugar e vira o mixer ao terminar. (Issue #92, depois da #74; a direção está na ADR 0020.)
- **Tema claro e escuro.**
- **Não simplificar o que existe.** O usuário recusou: separar sem confirmar artista/título (fim do Rascunho), tirar filtros e ordenações, mover salvar/gerenciar presets para fora do modo prática, tirar o console em paisagem e juntar os avisos do topo. Tudo isso fica.
- As 4 cores dos stems continuam da paleta **Okabe-Ito** (daltonismo). Trocar de tom exige conferir contraste.

## O que cada rodada ensinou

| Rodada | O que era | Reação | Aprendizado |
|---|---|---|---|
| A · Blue Note | Tipografia condensada enorme, bloco de cor por música, réguas | Não escolhida | — |
| **B · Geometria 80** | Creme claro, tinta preta, linhas grossas, faixas diagonais dos stems | **Gostou**: "linhas bem marcadas e o app colorido com um creme bem claro" | Creme claro + linhas fortes + cor é um bom ponto de partida |
| C · Capa dupla | Noite verde-escura, serifa macia, rótulo de disco | Não escolhida | — |
| B + formas | Uma forma por stem (círculo, quadrado, triângulo, losango), X para "falhou" | No escuro "**ficou parecendo PlayStation**" | Círculo + quadrado + triângulo + X = controle do PlayStation. Evitar esse conjunto |
| D · Peças (Genesis 83) | Peças de brinquedo (círculo, bloco, arco, quarto de círculo) soltas | "**Ficou meio de criança**" | Formas como ícone/brinquedo infantilizam. Geometria precisa ser estrutura, não enfeite |
| E · Faixas | Suíço + capa anos 80; stems como faixas largas; tocar na faixa muta | Não escolhida | — |
| **F · Painel** | Visor escuro no topo, teclas grandes, LEDs, tecla de mute por canal, capa de medidores | "**Gostei, mas meio sem graça**"; depois: "**o mixer da F é bem mais legal que o nosso**" | A **estrutura** do mixer da F é a melhor até agora (ver abaixo) |
| G · Sala de controle 1983 | F + história: VU, fita crepe com marcador nos presets, contador de fita, carimbo do rolo (ST-###), teclas de gravador | "Até que gostei, mas algo não casou" | Faltava unidade: VU analógico, medidor de LED digital e UI chapada misturados; cores sem família |
| G2 | Uma luz âmbar para tudo que acende, stems com cor cheia de tampa de fader, painel bege, capa de faders; tema escuro completo | "**Ir para o lado de estúdio foi um erro**" | O tema de estúdio como fantasia não convenceu. Ficou literal demais |

### O que guardar do mixer da F (vale para qualquer estética)

- **Visor grande como protagonista** no topo: música, tempo grande, waveform e loop juntos.
- **Uma tecla por canal para mutar com um toque**, sem passar por preset nem pelo Ajustar. É o gesto mais útil para quem toca junto ("tira a bateria").
- **Teclas grandes** e bem separadas, com estado visível de longe (LED aceso ou apagado).
- O usuário notou que esse mixer "ficou muito fora do nosso padrão" (a estrutura atual: presets em grade → tempo → waveform → loop → transporte). Decidir se a estrutura do mixer muda faz parte da próxima sessão.

### Outras lições

- **Começamos pela pele, não pela ideia.** Cada rodada trocou cores, formas e fontes sem uma ideia condutora fixa. Por isso as direções ficavam plausíveis, mas nenhuma parecia inevitável.
- **As referências foram usadas só pelo nome.** Os protótipos saíram da memória dos discos, sem ver as capas. A próxima sessão precisa de **imagens reais** trazidas pelo usuário.
- **Uma metáfora literal vira fantasia** (estúdio, brinquedo). A identidade precisa de um motivo, mas que não seja uma fantasia.
- **Cores precisam de família**: poucas, com uma origem só. Misturar pastel de gráfico, cinza neutro, bege e laranja deixou tudo sem personalidade.
- O que não teve objeção: tempo grande em mono, linhas/teclas bem marcadas, capa gerada a partir dos stems (substitui a miniatura do YouTube), creme claro.

## Sessão 2: a direção Impresso

Sessão de 2026-11-26/28, seguindo o processo proposto no fim da sessão 1: princípios → núcleo da marca → referências reais → rodadas rápidas → escolha → telas.

### Princípios de uso

O celular fica **deitado numa mesinha, com a tela para cima e em retrato**, perto da bateria. O usuário enxerga bem, mas olha de cima e de lado.

1. **Lê-se de relance, mesmo de lado.** Tempo, play e estado de cada canal têm **peso** (fonte grossa, blocos cheios), não só tamanho. Traço fino some em ângulo.
2. **Toque grosso, perto da mão.** Ações da prática com teclas grandes (≥ 64px) na **metade de baixo**; o visor fica em cima, só para ler.
3. **Estado por forma e luz, não só por cor.** A luz do teto reflete na tela deitada: ligado e desligado se distinguem por luminosidade (cheio × vazio). A cor do stem diz *qual* canal, não *como* ele está.
4. **Duas distâncias.** A prática é feita para a mesinha; Biblioteca, Adicionar e Mixagem são usadas na mão, com densidade normal. A identidade é a mesma; muda a escala.
5. **Quieto enquanto você toca.** Na tela da prática só o cursor se mexe. A personalidade vem da estrutura, não de enfeite.

### Núcleo e referências

- **É:** parceiro de ensaio, ferramenta de músico, direto, pessoal, gráfico, a música aberta em quatro. **Não é:** brinquedo, fantasia de estúdio, app genérico, gamer, nostálgico literal, minimalista frio.
- Ideias testadas: **Impresso** (encarte, tinta e papel), **Aceso e apagado** (cortada: "muito genérica"), **Marcado à mão** (cortada: o traço atrapalha a leitura). "Quatro faixas sempre" e "visor em cima, teclas embaixo" viraram regras de estrutura, não direções.
- Referências trazidas pelo usuário (imagens): *Lar de Maravilhas* (Casa das Máquinas: a porta para outro mundo → **comportamento** da transição), *Fragile* (Yes), *Dark Side of the Moon* (simplicidade com impacto), *Invisible Touch* (a estética: cor chapada, retícula, moldura, negrito itálico), *Genesis* 83 (afeto, não visual), *Moanin'*, *Foxtrot*. Também: a bateria do Genesis dos anos 80 (gated reverb: tudo corta seco).
- Rodada da Impresso: **A · Invisible Touch** (escolhida) × B · Dark Side (cortada). O que pegou na A: **a retícula com a moldura deslocada**.

| Direção | Originalidade | Na mesa (1 m, de lado) | A cara do usuário |
|---|---|---|---|
| **Impresso A** | 4 | 5 | 5 (escolhida) |
| Impresso base | 3 | 5 | 4 |
| Impresso B · Dark Side | 3 | 4 | 2 |
| Marcado à mão | 4 | 2 | 2 |
| Aceso e apagado | 2 | 4 | 1 |

### A linguagem Impresso

- **Base:** papel creme e tinta preta. No escuro, o negativo (papel escuro, tinta creme).

| Token (proposta) | Claro | Escuro |
|---|---|---|
| fundo | `#f6f1e4` | `#14130f` |
| papel (cartões, teclas) | `#fffdf7` | `#1f1d18` |
| tinta | `#14130f` | `#f3ecdc` |
| apagado (texto secundário) | `#57524a` | `#b3ac9e` |
| moldura deslocada **= Bateria** | `#d0602f` | `#e07a4f` |
| solo | `#e0b43a` | `#e3c46a` |
| pronta / falhou | `#1b6b4f` / `#b3261e` | `#7fd1ae` / `#f08a80` |

  Os stems continuam Okabe-Ito (a tabela do `README.md`), com **uma mudança: a Bateria clara passa de `#c4572b` para `#d0602f`** (atualizar o `README.md` e os tokens no código junto com a implementação). A moldura **continua igual à Bateria**, de propósito: uma família de cores só.
- **Contraste AA (conferido nos dois temas):** texto principal 16–18:1; apagado 7–8:1; verde, vermelho e âmbar como texto 5,7–10:1; tinta sobre o amarelo do S 9,5–11:1; stems e moldura contra fundo e papel ≥ 3,4:1 (não-texto pede 3:1). O laranja antigo dava **4,20:1** com texto escuro em cima (selo Loop, "v1.9.0 disponível", nº do trecho ativo); com `#d0602f` vai a **4,78:1** e segue 3,45:1 contra o fundo. O `faint` (`#cdc6b6` / `#4a463d`) fica em 1,5–2:1: **só decorativo** (hachura, trilho de progresso), nunca a única separação de algo que importa.
- **Cursor com contorno:** linha laranja de 4px com **contorno de tinta de 2px**, para não sumir sobre a faixa da Bateria (que tem a mesma cor) no mixer do PC; vale em todas as telas com cursor.
- **Traço:** bordas de **3px** em tinta, cantos retos (sem raio). Divisórias de 2px nas listas.
- **Cor dos stems em blocos chapados com retícula** (pontos de impressão) por cima; corta seco, sem degradê nem sombra.
- **Moldura deslocada:** um bloco laranja 6px para baixo e para a direita, atrás do **elemento principal da tela** (visor do mixer, botão Adicionar, Separar, Salvar, Tentar de novo, versão nova). Na tela de falha ela fica **vermelha**.
- **Tipografia:** Archivo. **Negrito itálico largo** só em títulos, nome da música e tempo; **controles retos** (o pause em itálico parecia "//"). Sem caixa alta.
- **Estados:** ativo = tinta preenchida; mudo = papel vazio com hachura; tracejado = "ainda não" (preset de origem de um Personalizado, lugar livre, processando).

### Capa em painel de LED

A miniatura do YouTube passa a ser **traduzida** para o visual do app: um painel de LED com a cor de cada região da capa.

- **Ícone** (Biblioteca, mixer, barrinha, editor de repertório): 16×16 LEDs quadrados, encostados, com uma trama fina por cima; borda de tinta. **Em cor** quando a música está pronta; **em cinza** enquanto separa, em rascunho ou com falha.
- **Acender durante a separação:** o ícone cinza vai **ganhando cor pixel a pixel, espalhado** (sempre na mesma ordem para a mesma capa), na proporção do progresso da separação; o pixel recém-aceso brilha um pouco e assenta. ~~Download e preparo do mixer não acendem pixels.~~ Desde a #129, o download mostra um sinal cinza subindo (ver "O som é LED"). Vale na Biblioteca (celular e PC), no Processando, no dock e na fila. Comparado com varredura (linha a linha) e do centro (anéis); o espalhado ganhou.
- **Painel grande** (na porta): 48×48 LEDs **quadrados** (60×34 em 16:9), com 1px entre eles, cor reforçada e reduzida a 7 níveis por canal; regiões pretas viram LEDs apagados.
- **Fundo da porta:** a capa em cor, bem desfocada, com pontos grandes que crescem e deslizam.
- Descartados no caminho: retícula preto e branco (perdia tudo), duotone de tons contínuos ("parece só uma foto"), posterizado de 4 tons (não estilizava o suficiente), cor dominante (a "por região" ganhou).
- **De onde vem a capa** (decidido): **1)** capa do álbum (MusicBrainz + Cover Art Archive), aceita só com nota alta e artista batendo, porque melhor nenhuma que a errada; **2)** thumb do YouTube; **3)** capa **gerada da música**. A busca roda dentro do job, enquanto o Demucs separa, respeitando o limite do MusicBrainz (1 requisição/s, User-Agent próprio); o resultado fica salvo e não se busca de novo.
- **Capa gerada:** desenhada no painel de LED com a **energia de cada stem ao longo da música**, nas cores dos stems. **10 estilos** (Espelhada, Equalizador, Anéis, Quadros, Espiral, Caleidoscópio, Constelação, Faixas, Diagonal, Blocos) e um **nº de 1 a 9999** que escolhe o estilo e os parâmetros (ordem dos stems, giro, espelho, largura, fase, amplitude). A mesma música com o mesmo nº dá sempre a mesma capa: o banco guarda só o nº. Antes da separação terminar, fica o ícone cinza.
- **Trocar capa** (⋯ da música; implementado na #81, [ADR 0025](../decisions/0025-origem-da-capa-e-capa-gerada.md)): outras capas do álbum, **quadros do vídeo** (os 3 automáticos do YouTube; pequenos, mas o painel só precisa de 48×48), **gerar da música** com "Sortear de novo" e ↶ voltar ao anterior, imagem do aparelho e "Voltar para a automática". Prévia grande + o ícone como fica na lista.
- **Para o código:** o servidor gera as grades de cor uma vez, ao baixar a música, e guarda junto da sessão (são poucos bytes); o app desenha num canvas, não em milhares de elementos. Thumbs 16:9 aparecem inteiras; as barras pretas laterais (vídeos "Topic") são cortadas automaticamente. Thumbs montadas pelo canal (capa + vinil + texto) não dão para cortar.

### O som é LED (#129, [ADR 0026](../decisions/0026-o-som-e-led.md))

**O som é LED, o controle é papel.** O que mostra o som ou o trabalho da máquina vira LED: a capa, a **fita** (a linha do tempo da música em LEDs) e as ondas do mixer (o visor do mixer A, a Mixagem e as faixas do PC; desde o PR 4). Presets, mudo, solo e volume só mudam o **brilho** dos LEDs (o que se ouve); o loop clareia o fundo; a forma nunca muda. Botões, faders e presets continuam papel e tinta. Painéis `R17-*` do Impresso.

- **Tela de acompanhamento** (celular 272px, PC 480px): a capa grande e a fita embaixo, com "0:00 · legenda · duração". Substitui o esqueleto do mixer. ~~A capa grande é o ícone 16×16 ampliado.~~ Desde a #146 é o **painel 48×48** da porta, em todas as fases, com a fila e o download em blocos de 3×3 LEDs; a separação acende ponto a ponto na mesma ordem para a mesma capa, e a passagem Pronta → mixer parte do 48×48 e pousa no ícone 16×16.
- **Fila:** a capa é um **sequenciador** de 16 passos, semeado pelo id da música, com a cor pela altura da nota; ser a próxima faz o padrão crescer. Não é um placar.
- **Baixando:** conectando (1º LED da fita piscando), chegando (sinal cinza subindo na capa, ruído na fita), procurando a capa. Nada pula: no máximo uma linha do painel a cada 75 ms.
- **Passagens** fila → baixando → separando trocam LED a LED, espalhados, com um brilho curto. Sem corte seco.
- **Separando:** a capa acende; o brilho dos recém-acesos segue a energia do trecho que o Demucs está separando; cada stem gravado pinta a sua parte da fita.
- **Falha** é um LED com defeito: pisca, racha, o painel fica sem força (LEDs mortos e presos), e o LED vermelho volta a piscar a cada 3 s. **Tentar de novo** conserta o painel. **Cancelada** não é defeito: desliga linha a linha, sem vermelho.
- **Pronta** espera o toque em "Abrir mixer".
- **Ícone pequeno** (pílula, fila do PC, Biblioteca): separando acende, baixando mostra o sinal, fila parado, falha cinza com um LED vermelho.
- **Cores de hardware** (`--led-*`) iguais nos dois temas; os LEDs são decorativos e o estado vai sempre em texto.

### Telas do celular

Navegação da #67 mantida (Biblioteca inicial, Adicionar como ação, sem aba Mixer). Todas as telas estão no painel, em claro e escuro.

- **Biblioteca:** logo + busca ("Buscar em N músicas ou colar link") + **uma linha de filtros compactos**: Repertório ▾, Artista ▾, Estado ▾ e ordenação, cada um abrindo uma gaveta com contagens (Repertório e Artista têm busca). A lista fica com o espaço; 10 de cada vez com rolagem infinita (e "Mostrar mais" de reserva; a paginação numerada ficou só no PC); entrada em cascata. Embaixo: barrinha, pílula e **Adicionar** (com moldura). O título "Biblioteca" fica só para leitor de tela.
- **Adicionar:** thumb 128×72 com duração, **etiqueta do tipo de vídeo** (Áudio do álbum · provável estúdio / Clipe oficial / Ao vivo / Cover, estimada pelo título e canal) e **prévia de 30 s do começo** (▶ na thumb). A confirmação de artista e título repete a thumb com prévia.
- **Prévia de 30 s** (decidido; implementado na #79, [ADR 0026](../decisions/0026-previa-de-30s.md)): **trecho baixado pelo yt-dlp no PC** (só os primeiros 30 s do áudio), não o player embutido do YouTube, que é bloqueado em muitos vídeos de gravadora e não pode ficar escondido. Ao tocar ▶ a thumb mostra **3×3 LEDs acendendo espalhados** e "Baixando os primeiros 30 s…" (2 a 5 s); tocar de novo cancela. Caminho próprio no servidor, com timeout curto, que nunca atrasa uma separação. **Nada fica guardado por muito tempo:** pasta temporária própria, cada prévia apagada em ~15 min ou ao sair do Adicionar, com limite de tamanho total (as mais antigas saem primeiro), varredura automática periódica e na subida do serviço (sem depender do `cleanup` manual). Se o vídeo for escolhido, o download completo começa do zero e a prévia é apagada.
- **Depois de Separar:** entra na tela da música, que mostra o progresso e **vira o mixer** no mesmo lugar ao terminar.
- **Música processando:** o mesmo esqueleto do mixer: porcentagem grande no lugar do tempo, barra com retícula no lugar da onda, etapas, presets tracejados, Cancelar onde fica o transporte.
- **Música que falhou:** "Falhou" grande, motivo em PT-BR, etapa que falhou em vermelho; **Tentar de novo** (principal), **Escolher outro vídeo** (novo atalho) e Descartar.
- **Mixer (modo prática), estrutura A:**
  - visor com moldura: capa, título, tempo (64px), onda **sem loop** e cursor laranja com alça; arrastar na onda move só o cursor;
  - **Presets:** 3 teclas grandes (Original + os 2 escolhidos) e o link Mixagem;
  - **Ir para:** os trechos em grade 2×2; tocar pula para o começo do trecho (sem loop); o trecho atual fica destacado; link "Trechos e loop";
  - transporte grande embaixo. As teclas de mute por canal **saem** da tela principal (o mute fica na Mixagem e nos presets).
- **Trechos:** mapa da música, lista de trechos com nome (tocar = loop), quadro com a onda **inteira e fixa** e cursor; **arrastar move o cursor**, **Marcar aqui** grava A ou B no cursor, ±0,1 ajusta cada ponta. **O loop só existe aqui**: ao sair, a música continua tocando sem loop.
- **Mixagem** (antigo Ajustar), tela cheia sem rolagem: os 3 presets visíveis + "Todos · N" (gaveta com as seções Na Mixagem / Outros presets e Gerenciar); faixas com cor, nome, valor, **M · S · Pan numa linha** e fader inteiro embaixo, com folga de 14px nas bordas; "Personalizado" ao mexer; Salvar preset.
- **Gerenciar presets:** seções **Na Mixagem** (Original sempre o 1º e não muda; 2 lugares, com ↓ para tirar) e **Outros** (lápis, ↑ para a Mixagem, lixeira com confirmação na linha). **Criar e editar na mesma tela**: nome (até 24 letras) + as 4 faixas com M, **S** e pan + Ouvir com a última música + Salvar. O símbolo de favorito saiu: a seção já diz o lugar.
- **Repertórios:** a ordem importa (setlist, "Ordem do show"); editor com nome, músicas com × e alça para arrastar, "Adicionar músicas" com busca, chave "Todas | Já no repertório" e **20 por vez com "Mostrar mais"** (para 5000 músicas). Entradas: gaveta Repertório (lápis e Novo repertório) e ⋯ da música → "Adicionar a repertório" (caixas de marcar).
- **Sobre o Stemma:** vira tela cheia: versão instalada e atualização (novidades, Verificar, Atualizar), yt-dlp (desatualizado → Atualizar) e espaço em disco em barra dividida.

### Telas do PC

1440×900, página "PC · Impresso" do painel, em claro e escuro. Mesma linguagem e mesmas funções; o que muda é caber tudo numa tela.

- **Mixer:** uma tela só. Cabeçalho com o ícone de LED, 3 presets + "Todos · N" (popover) e Personalizado/Salvar; transporte com moldura, tempo com décimos, chip de loop, LUFS e Exportar; as 4 faixas com onda própria, M/S, volume e pan; régua com as marcas dos trechos, cursor arrastável e faixa do loop; coluna **Trechos** à direita (a lista liga o loop; Marcar aqui A/B e ±0,1); rodapé com os atalhos (Espaço, ←→, 1–4, ⇧1–4, P, T, A/B, L).
- **Biblioteca:** barra lateral com Todas as músicas, **Repertórios** (busca e + Novo) e a barrinha no pé; no topo, busca com "/", Artista ▾ (popover com busca), ordenação e os **estados visíveis com contagem**; tabela com # (ordem do show, só dentro de um repertório), ícone, música e artista (o artista filtra), código, estado, duração, criada e a **ação da linha** (Abrir mixer / Acompanhar / Continuar / Tentar de novo) + ⋯; 8 por página com a paginação **centralizada** embaixo da tabela.
- **Dock de processamento** no canto inferior direito; a seta abre a **fila** no mesmo canto: a música atual com as etapas e Cancelar, as próximas com Remover, a falha recente com Tentar de novo e "Ver em andamento na lista".
- **Gerenciar presets:** abre pelo Gerenciar do popover "Todos" e **ocupa a coluna dos Trechos** (‹ Trechos volta). Na Mixagem · 3 de 3 (Original fixo; ✎ e ↓ nos outros), Outros (✎, ↑ apagado quando a Mixagem está cheia, lixeira com confirmação na linha). **Criar e editar usa as próprias faixas do mixer**: o painel só pede o nome (até 24 letras), mostra o resumo das 4 faixas e Salvar/Cancelar; a música segue tocando. "Salvar preset" no cabeçalho abre o mesmo painel quando está Personalizado.
- **Editor de repertório:** painel lateral de 560px que entra pela direita sobre a tabela (+ Novo ou Editar repertório): nome, **Ordem do show** com ↑ ↓ × e alça de arrastar, duração total, "Adicionar músicas" com busca, chave Todas | Já no repertório, caixas de marcar e 20 por vez; Excluir repertório, Cancelar e Salvar.
- **Sobre:** diálogo centralizado em duas colunas (ⓘ ou o aviso "v1.9 disponível"): à esquerda versão, novidades, Verificar e Atualizar agora; à direita yt-dlp e espaço em disco.
- **Adicionar:** **painel de duas colunas** sobre a biblioteca escurecida. Esquerda: busca, Colar link e os resultados (▶ na thumb ouve 30 s sem escolher). Direita: o escolhido com a thumb grande e a prévia, a etiqueta, artista e título editáveis (com "já usado em N músicas" ou "Artista novo"), a fila e **Separar**. Teclado: ↑↓, Espaço, Enter, Esc.

### Celular deitado

844×390, última linha da página "Telas · Impresso". Num PWA não dá para travar a orientação por tela, então **toda tela precisa pelo menos não quebrar** deitada; só a família do mixer tem desenho próprio.

- **Mixer:** ‹ volta para a Biblioteca; **Trechos e loop** e **Mixagem** escritos no topo; o **⋯ fica só com Exportar mixagem e Gerenciar presets**. À esquerda o visor com moldura (tempo, onda com as divisões dos trechos, cursor) e o transporte; à direita os 3 presets + **Todos** (painel lateral com Na Mixagem / Outros e Gerenciar) e **Ir para como lista com rolagem**, com todos os trechos e o atual marcado. As faixas ficam só na Mixagem.
- **Trechos:** a onda inteira ocupa a largura toda (~790px, o dobro do celular em pé), com a régua dos trechos, a faixa do loop e o cursor; lista de trechos (tocar = loop) e ajuste de A/B com Marcar aqui e ±0,1; transporte compacto no topo. ‹ volta para o mixer e o loop termina.
- **Mixagem:** 4 faders verticais lado a lado, com pan, volume, M e S; à direita os presets, Salvar como preset, o tempo e o transporte.
- **Só adaptadas** (Biblioteca, Adicionar, Processando, Repertórios, Sobre): a coluna do celular em pé, centralizada e rolando, com a retícula nas laterais; as gavetas viram painéis.

### Movimento

Princípios: **corte seco** (curva de saída forte `cubic-bezier(.2,.8,.2,1)`; **sem a curva com mola** prevista na #68), mexer como papel e não como luz, **a moldura deslocada é a assinatura** (botões com moldura afundam sobre ela), quieto enquanto toca, a porta é o único momento grande, "reduzir movimento" vira fade curto.

| Momento | Decisão |
|---|---|
| **Abrir música (a porta)** | ~3 s. O **ícone de LED da linha cresce** até o painel grande (0–0,6 s) com o fundo colorido; título (0,55 s) e artista (0,7 s) entram deslizando; capa à vista ~1,6 s; o título sai e o painel **encolhe até o ícone do mixer** (2,35–2,95 s). **Volta: o ícone do mixer viaja até a barrinha** (0,75 s), onde a música segue tocando |
| **Porta no PC** | **2,4 s**, mesmas proporções: o ícone da linha clicada cresce até um painel de 540px à esquerda do centro; título (72px) e artista entram **ao lado** do painel; o painel pousa no ícone de 72px do cabeçalho do mixer. **Volta: o ícone viaja até a barrinha** no pé da barra lateral (0,6 s), com o mixer sumindo em 0,22 s |
| Por que a volta vai para a barrinha | Ao sair do mixer a música continua tocando na barrinha; o destino existe sempre (qualquer página ou filtro, ou se a música foi aberta pela própria barrinha) e é o caminho inverso de Barrinha → mixer. Comparada com voltar para a linha da música e com só um fade |
| Barrinha → mixer | A barrinha se expande até a tela (460 ms) e o ícone viaja até o cabeçalho; o ‹ encolhe de volta (360 ms) |
| Adicionar | Sobe de baixo como uma folha (380 ms, desacelerando), Biblioteca escurece atrás; desce em 280 ms |
| Gavetas | Sobem em 200 ms com corte seco + fundo escurecendo; descem em 160 ms |
| Toque | Botões com moldura **afundam 6px** (50 ms descendo, 90 ms voltando); os outros escurecem (40 ms) |
| Preset / trecho ativo | A tinta entra da esquerda (140 ms) |
| Lista | Cascata curta (240 ms, 35 ms entre linhas), ao abrir, paginar e filtrar |
| Processando → mixer | ~~Os tracejados se preenchem no mesmo lugar~~ Desde a #129, a tela de acompanhamento espera "Abrir mixer". No toque (PR 4), a **passagem**: no celular (0,9 s) a capa de 272 vira o ícone de 44 e a fita vira a onda do visor, e presets, "Ir para" e transporte sobem; no PC (1,2 s) a capa vai ao ícone de 72 e as 4 camadas da fita descem, uma de cada vez, até as suas faixas. Com menos movimento, um fade curto |
| Mixer ↔ Mixagem (em pé) | A mesma tela com uma parte trocada (360 ms): o "Ir para" desce e os 4 stems sobem no lugar dele, um de cada vez; o relógio encolhe até o título |
| Tocando | Uma faixa de luz leve varre o ícone de LED **só na barrinha** (2,4 s), parando no pause |

Pendente na porta: tocar na capa para pular a animação (proposto, não prototipado).

### Novas funcionalidades que o design pede (issues abertas, filhas da #66)

- #73 Trechos com nome e loop preciso (Marcar aqui, ±0,1 s, loop só na tela de Trechos).
- #74 Mixer simples no celular: presets à vista e "Ir para" os trechos; teclas de canal saem.
- #75 Mixagem em tela cheia, sem rolagem, com "Todos os presets".
- #76 Gerenciar presets: criar e editar numa tela própria, **com solo salvo** (migration) e nome até 24 letras.
- #77 Repertórios (setlists) com ordem do show.
- #78 Biblioteca com filtros compactos (repertório, artista, estado) e paginação no servidor.
- #79 Prévia de 30 s (trecho temporário do yt-dlp) e etiqueta do tipo de vídeo no Adicionar.
- #80 Capa em painel de LED, acendendo durante a separação.
- #81 Capa do álbum, capa gerada da música e "Trocar capa".
- #82 Música que falhou: atalho "Escolher outro vídeo".
- #83 Sobre em tela cheia (celular) e diálogo (PC).
- #84 Mixer, Trechos e Mixagem com o celular deitado.
- #85 Telas do PC na direção Impresso (dividir em sub-issues antes de implementar).
- Linguagem Impresso (tokens, Archivo, bordas, moldura, contraste) → #69; movimento (porta, volta para a barrinha, curvas) → #68; navegação → #67.

### Em aberto

Nada de design em aberto: o que falta é implementar (ver "Novas funcionalidades que o design pede").
