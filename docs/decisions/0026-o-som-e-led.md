# 0026: O som é LED, o controle é papel: acompanhamento, fita e ondas em LED

- **Status:** aceita (2026-12-02)
- Issue [#129](https://github.com/Arthur-Luciani/stemma/issues/129), item 2 da [#124](https://github.com/Arthur-Luciani/stemma/issues/124) (com os itens 8 e 9, que mexem nas mesmas ondas).
- **Desenho:** painel Impresso, página "Acompanhar · fila, download, separação".
  - Artboards `R17-*`: espera, falha, cancelada e Pronta → mixer.
  - Artboards `R18-*`: mixer simples, Mixagem, mixer do PC e Pronta → mixer no PC.
- **Relação com outras ADRs:**
  - estende a [0021](0021-capa-em-painel-de-led.md) (o LED sai da capa e vai para o som);
  - usa a [0024](0024-movimento.md) (durações, "reduzir movimento" e a porta como ponto alto);
  - revê a [0025](0025-origem-da-capa-e-capa-gerada.md) (a busca da capa do álbum passa para o download);
  - revisada pela issue [#146](https://github.com/Arthur-Luciani/stemma/issues/146) (a capa grande passa a ser 48×48; ver "Capa grande em 48×48" abaixo);
  - mudada em parte pela [0027](0027-loop-acompanha-o-player.md) (o loop apaga a onda fora dele em vez de clarear o fundo; o `VisorWave` sem marcas nem régua; os Trechos com a onda em LED).

## Contexto

O LED só existia na capa (ADR 0021). A tela da música em processamento era o esqueleto do mixer (#92, #116): um mixer vazio esperando. Ali, o acender da capa quase não aparecia, o download não tinha identidade e a capa do álbum trocava no meio da separação. As ondas do mixer eram tinta sobre papel e não mostravam a mixagem: mutar ou dar solo num stem não mudava o desenho.

O desenho da #124 achou uma regra que resolve as duas coisas: **o que é som é LED; o que é controle é papel.** A espera passa a ter o que mostrar (a capa e a música chegando em LED), e o mixer ganha uma onda que reflete o que vai tocar.

## Decisão

### A regra
- **Em LED:** capa, fita (a linha do tempo da música) e ondas dos stems. Tudo sobre o fundo escuro do "hardware" (`--led-back`), com LEDs quadrados.
- **Em papel e tinta:** controles, textos, presets, transporte e moldura do visor.
- **A porta (ADR 0024) continua sendo o ponto alto**, com o painel fino 48×48 sobre o fundo colorido. ~~A espera usa o ícone 16×16 grande, sobre o papel e sem fundo, e é mais simples de propósito.~~ Desde a #146 a espera usa o **painel 48×48** (o mesmo da porta), sobre o papel e sem fundo colorido; segue mais simples que a porta de propósito.

### Um renderer só
- **Um componente em `<canvas>`** desenha a fita da espera, a onda do mixer simples, a da Mixagem e as faixas do PC. O React só passa props. O canvas redesenha quando mudam o tamanho, os peaks, o brilho ou o loop, e o cursor continua desenhado fora do React.
- **Modo pilha:** cada coluna tem a altura da energia da mistura, empilhada de baixo para cima em voz, bateria, baixo e outros, na proporção de cada stem naquele ponto (peaks de cada stem).
- **Modo faixa:** um stem só, na cor dele (faixas do PC).

### A mixagem muda o brilho, nunca a forma
- volume = brilho;
- mudo = fantasma (quase apagado, com um resto da cor);
- solo = só ele aceso;
- acima de 100%, clareia;
- a transição leva ~150 ms;
- presets mudam as luzes na hora.

**Por que brilho e não altura:** se a altura mudasse, o desenho mudaria a cada ajuste. A pessoa perderia a referência de onde estão o refrão e os trechos, e as marcas ficariam boiando. Com o brilho, a forma da música fica fixa e só as luzes contam o que vai tocar. Luz apagada é som desligado.

**Consequência para o "já tocado":** ele deixa de ser marcado pelo brilho e vira uma régua fina embaixo da onda. O cursor é uma linha contínua por cima dos LEDs, e o seek continua preciso. As colunas valem alguns segundos cada no celular; o cursor não anda de coluna em coluna.

### A espera
- **Fila:** a capa vira um sequenciador de 16 passos.
  - o padrão é gerado pelo id da sessão;
  - a cor segue a altura da nota, como um analisador de espectro;
  - ser a próxima faz o padrão crescer.
  
  A fila não é um placar.
- **Baixando:** áudio **e** capa do álbum. Os LEDs da capa acendem de baixo para cima com um "sinal" cinza, e a fita chega como ruído.
- **Passagens sem corte seco:** fila → baixando e baixando → separando trocam LED a LED, espalhados, com um brilho curto na troca.
- **Separando:** a capa acende (ADR 0021), e o brilho dos LEDs recém-acesos segue a energia do trecho que o Demucs está separando: os peaks do áudio baixado, na posição do progresso. Isso funciona porque o `htdemucs` anda pela música em pedaços de tempo, com os quatro stems juntos, então o progresso corresponde a uma posição na música.
- **Stems gravados:** no fim, cada stem gravado pinta a sua parte da fita. É a ordem real do pipeline.
- **Falha:** começa no painel, como um LED com defeito. Pisca, abre uma rachadura de LEDs mortos e deixa o painel sem força. A tela mostra onde parou.
- **Tentar de novo:** o painel se conserta.
- **Cancelada:** não é defeito; o painel desliga linha a linha, e a % e a fita voltam a zero.
- **Pronta:** espera o toque em "Abrir mixer". A passagem reaproveita as peças:
  - a capa vira o ícone do visor;
  - a fita vira a onda do mixer;
  - no PC, as 4 camadas descem para as 4 faixas.

### Dados novos (backend)
- **A busca da capa do álbum começa no início do job**, em paralelo com o yt-dlp, e a capa é aplicada antes de `separating`. Ela não troca mais durante a separação. Revê o "Busca no job" da ADR 0025: o orçamento `ALBUM_BUDGET_S` passa a contar do início do job.
- **Peaks do áudio baixado** (`raw/source.peaks.json`), calculados logo depois do download com o mesmo `compute_peaks` dos stems. Uma falha aqui não falha o job.
- **`stems_done`** (0–4) no job, para o front não deduzir pelos números do progresso. O banco continua a fonte da verdade.

### Renderer (PR 2 da #129)
- **`LedWave`** (`src/ui/LedWave.tsx`) com as fórmulas puras em `waveGrid.ts` (o nome não pode diferir de `LedWave.tsx` só na maiúscula, como o `ledGrid.ts` da 0021).
- **Props:** `mode` (`stack` | `lane`), `peaks` por stem, `energy` (peaks de origem), `stem`, `brightness` por stem, `loop` + `duration`, `rows` e `cell`. Sem `peaks`, a fita fica "sem forma" (LEDs apagados), como na espera antes de os peaks de origem chegarem.
- **Forma só dos peaks:** a altura da coluna é `energy` (ou a soma dos stems) normalizada pelo ponto mais forte, com ao menos 1 LED acima de 3%. O brilho nunca entra nessa conta.
- **Stems parciais** (os últimos ~8% da separação, quando cada stem gravado já tem peaks): com `energy`, cada stem presente pinta a sua parte e o que falta fica no neutro, supondo que o ausente tenha a média dos presentes. A forma não muda quando o resto chega, e o PR 3 só passa os stems já gravados.
- **Brilho:** ≤ 0,02 é o fantasma (14% da cor sobre o LED apagado), até 1 vai de 30% a 100% da cor, acima clareia até metade do caminho para o branco. A transição de 150 ms é um `requestAnimationFrame` fora do React e vira troca direta com "reduzir movimento".
- **Cores:** tokens `--led-*` de hardware em `:root`, iguais nos dois temas (os `--stem-*` do claro são outros); o canvas os lê com `getComputedStyle`.

### Acompanhamento (PR 3 da #129)
- **O React decide o estado, uma cena fora do React anima.** `trackState.ts` (puro) traduz sessão + job na fase (`queued`, `connecting`, `downloading`, `cover`, `separating`, `ready`, `failed`, `cancelled`), no progresso, em `stems_done` e em onde parou (`failAt`). A `TrackScene` (`trackScene.ts`, como o `player` e a porta) pinta a capa grande, a fita e a %, com um relógio `setTimeout` de 100 ms (200 ms no sequenciador) que **só roda enquanto algo anima**. O React não re-renderiza a 10 fps: a % é escrita num `<span>` por ref.
- **Fórmulas puras** em `ui/panelFrames.ts` (sequenciador, sinal, separação, passagens espalhadas, defeito, conserto, desligar) e `ui/tapeFrames.ts` (a fita, que usa o `waveColumns` do `LedWave` em pilha para a forma casar com a onda do PR 4).
- **Suavização** (`ui/chase.ts`): o mostrado anda no máximo 1/16 a cada 75 ms (0 → 100% em ~1,2 s), para cima e para baixo. Abrir a tela já num estado mostra o estado, sem replay; passagens só animam o que a tela viu acontecer.
- **Posição na música durante a separação:** o Demucs é 90% do progresso (`DEMUCS_SHARE` no backend); o front repete a constante como `SEPARATION_SHARE`, com comentário apontando o backend.
- **Onde parou:** cancelar zera o `progress` da sessão, então a tela lê o último job encerrado (progresso, etapa e `stems_done`). Os peaks de origem (em `raw/`) são apagados ao terminar o job (o áudio fica guardado em `source/` desde a #153, [ADR 0010](0010-pipeline-de-audio.md)), também na falha e na cancelada: a fita só tem a forma depois da falha se a tela já tinha os peaks de origem no cache. Sem o job encerrado (a lista ainda carregando, ou o card dispensado), não se sabe onde parou: texto neutro ("Parou antes de terminar.") e a capa cinza, sem afirmar que foi no download.
- **Peaks em cache:** os de origem (que chegam uma vez) são pedidos de novo a cada 2 s enquanto não existem, porque o "procurando a capa" pode chegar antes do arquivo. Todo job novo (reprocessar, outro vídeo) descarta os peaks da sessão, para a fita não mostrar o áudio antigo.
- **Capa grande** (~~16×16 ampliado, sem troca de grade~~): desde a #146 é o painel 48×48 em todas as fases (seção abaixo).
- **Pronta vista ao vivo** espera "Abrir mixer" ~~e troca para o mixer no lugar (a passagem é do PR 4)~~ (a passagem veio no PR 4, abaixo). **Pronta aberta direto** vai para o mixer, com um cabeçalho mínimo (`MixerLoading`) enquanto o mix carrega.
- **Ícone pequeno** (`LedCover` + `coverProps`): separando acende, baixando mostra o sinal subindo (props `signal`; anima só quando a % muda, como o acender), fila parado, falha cinza com um LED vermelho (prop `defect`), cancelada cinza.
- **Reduzir movimento** (ADR 0024): sem relógio contínuo; sequenciador parado, passagens e conserto como fade de 120 ms, falha e cancelada no quadro final. Com a aba escondida (`visibilitychange`) o relógio para e volta no estado atual.
- **Tokens novos** de hardware em `:root`: `--led-dim`, `--led-red`, `--led-dead`, `--led-stuck-a`, `--led-stuck-b`, `--led-crack`, `--led-seq-step` e `--led-grid-strong`. O `LedFrame` (a moldura do painel) sai do `LedCover` para a capa grande reusar.

### Mixer (PR 4 da #129)
- **Brilho = o que se ouve.** `waveBrightness` (`features/mixer/waveBrightness.ts`) é o `effectiveGains` do engine: mudo e fora do solo 0 (fantasma), volume/100 no resto. Presets, M, S e volume só mudam a cor; a forma é sempre a dos 4 stems. Como o volume do app vai até 100, o "clarear acima de 1" do renderer não aparece aqui.
- **Onda do visor** (`VisorWave`): o `LedWave` em pilha (8 linhas; 6 abaixo de 780 px de altura), com o cursor contínuo por cima, as marcas dos trechos acima e uma **régua do tocado** de 4 px embaixo (*mudado na [ADR 0027](0027-loop-acompanha-o-player.md): sem marcas nem régua; com loop, a onda apaga fora dele e o cursor fica preso; os Trechos passam a usar esta onda*), tudo por `--progress` (o `usePlayhead`, sem re-render). O tempo ↔ x é medido na área dos LEDs (`inset` = `LED_PAD` no `useTimelineGesture`), para o seek bater com o cursor. Deitado, o mixer A usa a mesma onda preenchendo a altura do visor. Os Trechos seguiam com a onda em tinta (fora do escopo; a 0027 os trouxe para cá).
- **A Mixagem em pé é um modo do mixer simples** (`SimpleMixer mixing`, `data-view="mixagem"`), não outra tela: em 360 ms (`--dur-mixing`) o transporte grande fica, o "Ir para" desce e os 4 stems sobem no lugar dele, um de cada vez; o relógio encolhe para o lado do título e a onda continua à vista. Deitado, a Mixagem segue no `MixingScreen`. O `SeekBar` saiu. A origem tracejada do Personalizado subiu para o `MixerScreen`, para sobreviver ao giro.
- **PC:** cada faixa é um `LedWave` em modo `lane`; M, S e volume mudam o brilho e o loop clareia o fundo das colunas do trecho (sai a faixa de loop sobreposta). *Mudado na [ADR 0027](0027-loop-acompanha-o-player.md): fora do loop as colunas apagam até o fantasma (sai o `--led-loop`); o rascunho de um trecho novo acende do começo até o cursor.*
- **Forma da pronta só dos stems:** na fase `ready`, a fita usa só os peaks dos 4 stems (sem a energia de origem), para casar quadro a quadro com a onda do visor na passagem.
- **Passagem Pronta → mixer** (`TrackToMixer` + `openMixer.ts`, como a porta): o acompanhamento e o mixer são irmãos com lugar fixo, então o acompanhamento **não remonta** (nem ao ficar pronto, nem até o pouso). No toque, o mixer monta por baixo, escondido; com ele pronto, o pouso é medido no DOM até parar (3 quadros; 500 ms sem pouso = fade), as posições viram variáveis CSS e `data-run` liga keyframes em fração de `--dur-open-mixer` (0,9 s no celular, 1,2 s no PC). Uma camada fixa leva a capa até o ícone (44 / 72) ~~(o mesmo 16×16 ampliado, sem troca de grade)~~ (desde a #146 o painel 48×48 parte do tamanho grande e troca para o ícone 16×16 no caminho, como a porta) e a fita até a onda do visor; no PC, a fita se abre em 4 camadas (`LedWave` com `only` e `transparent`) que descem cada uma para a sua faixa. "Abrir mixer" tira o `?view` (replace) e abre sempre o mixer principal. Com "reduzir movimento", um fade curto.
- **`LedWave`** ganha `only` (só uma camada da pilha, com a forma da pilha inteira) e `transparent` (sem fundo nem LEDs apagados).

### Capa grande em 48×48 (#146)

A capa grande do acompanhamento (272 px no celular; 480/400 px no PC) deixa de ser o ícone de 16×16 ampliado (LED de 17–30 px) e passa a ser o **painel de 48×48**, o mesmo da porta (ADR 0024) e da prévia do "Trocar capa". Os ícones pequenos (`LedCover` 16×16 na Biblioteca, na barrinha, na fila e no mixer) não mudam.

- **Uma grade só, do começo ao fim.** O painel é 48×48 (2304 LEDs) na fila, no download, na separação, na pronta, na falha e na cancelada; a resolução nunca troca no meio. Todos os quadros de transição (`enter`, `resolve`, `repair`, `fade` e a troca de capa) misturam quadros da mesma grade.
- **Imagem:** vem do `GET /api/sessions/{id}/cover.json`, com o mesmo `getCoverPanel` e a mesma chave de cache da porta (`useCurrentPanel`). Antes de a capa existir só aparecem os padrões. Sem rota nem schema novos; o backend não muda.
- **Thumb larga (60×34):** é a única grade diferente que o servidor devolve (a capa automática do YouTube; uploads são sempre quadrados). O front recorta o **quadrado do meio** (colunas 13..46, 34×34) e amplia para 48×48 por interpolação bilinear (`coverSquare` em `ui/ledGrid.ts`), a mesma regra do `cropOf` da porta, aplicada nos dados. Se o painel não carregar, cai no ícone de 16×16 em blocos de 3×3 (`iconToPanel`), que nunca troca de grade depois.
- **Fila e download em blocos 3×3.** As fórmulas do sequenciador, do sinal e do download seguem desenhadas em 16×16 (o desenho do painel Impresso) e cada LED vira um bloco de 3×3 (`expandBlocks`). O vermelho da falha também é um bloco 3×3, no lugar do último LED aceso (separação) ou da linha de cima (download); a rachadura e os vizinhos presos também são blocos. É um desvio deliberado do painel Impresso, que desenha tudo em 16×16.
- **Separação ponto a ponto.** O painel acende os 2304 LEDs espalhados (`litRanks(seed, 2304)`), com a **mesma ordem para a mesma capa**: a semente continua sendo o ícone do banco (`coverSeed`), que existe antes de o painel chegar. A janela de brilho recente (`FRESH`) e os tamanhos das passagens espalhadas foram multiplicados por 9 para manter a mesma duração visual.
- **Capa trocando no meio do job** (ADR 0025): a cena segura os pixels e a ordem antigos enquanto o painel novo carrega; quando chega, adota os dois juntos com um fade curto (`swap`, 240 ms) a partir do último quadro, sem piscar. Com "reduzir movimento", ou com outra transição em curso, a troca é direta.
- **Cores:** o painel grande usa a mesma fórmula do da porta (`PANEL_LED`: brilho 1, apaga mais cedo), não a do ícone 16×16. O ícone de 16×16 sobe por cima no fim da passagem, como na porta.
- **Pintura:** um `ImageData` por quadro (`putImageData`), no mesmo relógio de 100 ms, parado quando nada anima; nada novo a 60 fps nem no React.
- **Moldura** (`LedFrame`): ganha `grid` (LEDs por lado, padrão 16) e `--led-cells`; a trama da capa grande a 48×48 é uma linha de 1 px em `--led-grid-strong` (era 2 px a 16×16).
- **Passagem Pronta → mixer:** parte do 48×48 (o canvas do acompanhamento é copiado para a camada com `drawImage`) e pousa no ícone 16×16 do visor; o ícone sobe por cima de 55% a 100% da viagem, já pequeno, com contorno e trama compensados pela escala final, igual ao `.flyer .icon` da porta. Com "reduzir movimento" segue o fade curto de hoje (sem camada).

## Consequências
- `SessionSkeleton` e `DesktopSkeleton` saem e dão lugar à tela de acompanhamento. Presets e "Ir para" tracejados deixam de existir antes do mixer.
- O `LedCover` ganha estados novos (sequenciador, sinal, passagem, defeito, conserto, desligar). Eles continuam fora do React e trocam direto com "reduzir movimento".
- As ondas do mixer passam a depender dos peaks de cada stem (já existiam) e não mais da mistura calculada no front.
- Mais um arquivo pequeno (`raw/source.peaks.json`) e um campo no job (migration). O arquivo mora em `raw/`, que o job apaga ao terminar: ele só existe do download até o fim do processamento (a espera), e a rota dá 404 depois. Pronta e mixer usam os peaks dos stems.
- Pode acontecer de o download terminar e a separação esperar alguns segundos pela capa do álbum. É o preço de a capa não trocar no meio da separação; o orçamento continua limitando a espera.
- Uma onda em LED em 8–14 linhas tem altura em degraus. Isso basta para ler a música (onde entra o refrão, onde fica calmo); para achar uma batida exata, continuam os trechos e o ±0,1.
