# 0027: O loop acompanha o player e o trecho nasce no cursor

- **Status:** aceita (2026-12-02); desenho validado em 2026-12-05; implementada nas issues [#138](https://github.com/Arthur-Luciani/stemma/issues/138) e [#139](https://github.com/Arthur-Luciani/stemma/issues/139).
- Issue [#124](https://github.com/Arthur-Luciani/stemma/issues/124), item 7 (jornada de criação de trechos e loops). Desenho: página "Trechos · marcar e loop" do painel Impresso, quadros R20 (Trechos em pé e deitado, mixer A em pé e deitado, Mixagem e o PC, claro e escuro). Os quadros são a fonte da verdade.
- **Mudada em parte pela [0028](0028-ciclo-de-tres-toques.md)** (2026-12-05, #160): o toque num trecho segue um ciclo de três toques (vai ao começo, liga o loop, desliga) no "Ir para", nos Trechos e no PC.
- Muda a [0022](0022-trechos-e-loop.md) (o loop só existia na tela de Trechos; "Ir para" sem loop) e a [0026](0026-o-som-e-led.md) (a onda apaga fora do loop; o visor sem marcas). Complementa a [0017](0017-player-global.md) (o player é dono do engine) e segue a [0003](0003-banco-como-verdade-e-fila.md) e a [0012](0012-audio-engine-sincronia.md) (o loop roda no `AudioEngine`).

## Contexto

O item 7 da #124 pediu uma revisão da jornada de criar trechos e ligar o loop. Conferido no app (build do Vite, API com pipeline falso, stems sintéticos, 390×844, 844×390 e 1440×900), a jornada antiga tinha estes problemas:

- **O trecho nascia com 10 s e já em loop.** Com o loop ligado o cursor não saía de [A, B): `shouldWrapLoop` rodava a cada 25 ms e levava de volta ao A. Estender o B tocando era impossível, e a dica "Leve o cursor ao fim e marque o B" ensinava o que não funcionava.
- **O loop morria ao sair da tela de Trechos** (0022): não dava para ouvir o loop no mixer simples ou na Mixagem.
- **O "Ir para" pulava sem loop**, o que, com o loop ligado, o puxaria de volta ao trecho antigo.

Decisões do usuário (2026-12-02): atrito em **tudo**; marcar no cursor **substitui** o "Novo trecho de 10 s" e não liga o loop sozinho; **não** se cria trecho arrastando na onda; o loop **continua ao sair da tela de Trechos**; o "Ir para" leva o loop. O desenho R20, validado em 2026-12-05, fechou o resto (abaixo).

## Decisão

### O trecho nasce no cursor, com nome, sem loop
- **Novo trecho** (link) não grava nada: guarda o loop de antes, **desliga o loop** (com ele ligado o cursor não sai do trecho, o problema de que a ADR parte) e vira **Cancelar** (Esc no PC), que descarta o rascunho e volta ao loop de antes.
- **Começo aqui** grava o começo do rascunho no cursor (pode ser regravado). **Fim aqui** pausa a música e abre o diálogo **"Nome do trecho"**, já com "Trecho N" (menor N livre) e o intervalo ("2:41,5 – 3:22,7 · 41,2 s"): **Voltar** mantém o rascunho (o back do Android faz o mesmo), **Salvar trecho** cria o trecho (`POST`). O trecho criado **não liga o loop**: entra na lista e pisca uma vez (com menos movimento, um contorno fixo).
- O rascunho **existe só na tela** (`useSectionEditor`): nada vai para o banco (segue a 0003). Sair da tela de Trechos (no PC, trocar a coluna pelos presets) o descarta, como o Cancelar. Tocar numa linha com o rascunho aberto o descarta e liga o loop nela.
- Fim antes do começo + 0,5 s só avisa; sem começo, o Fim aqui fica tracejado e só avisa. A próxima ponta a gravar fica em laranja.
- **Com um trecho em loop**, Começo aqui e Fim aqui gravam a ponta no cursor em **qualquer lugar** da música. Passar da outra ponta leva o **trecho inteiro**, com a mesma duração (0:00–0:30 → começo em 0:15 → fim em 2:30 dá 0:15–2:30). O lápis ao lado do nome abre o mesmo diálogo em modo edição (Cancelar / Salvar, e Excluir trecho, que confirma na linha).
- **−0,1/+0,1** (o transporte dos Trechos; uma linha na coluna do PC; ⇧← ⇧→) move o cursor e **pausa**. Segurar repete depois de 0,4 s e acelera: 0,1 s; 0,5 s depois de 1,3 s; 1 s depois de 2,6 s; 2 s depois de 4 s. Pelo teclado, um passo por toque.
- Nos Trechos o cursor é **livre** (inclusive no apagado da onda), e o trecho selecionado **nunca muda sozinho**.
- No PC, **A** e **B** são Começo aqui e Fim aqui, com ou sem trecho em loop. Nada dispara com um diálogo aberto ou digitando.
- **Arrastar na onda continua só movendo o cursor** (sem gesto de criar).

### O loop vive no editor da tela da música
- O trecho em loop é o ativo do `useSectionEditor`, que sobe para o `MixerScreen` (montado uma vez por música, `key={session.id}`) e é passado às views (Trechos, mixer A, Mixagem, `MixingScreen`, `DesktopMixer`). Trocar de view ou girar não o desmonta; o `engine.setLoop` segue o ativo, e **desmontar é a fronteira**.
- **Fronteira:** o loop segue nas telas da música (Trechos, mixer A, Mixagem e o PC) e **termina ao sair da música** (para a Biblioteca, ou ao abrir outra música), e ao fechar o player (o loop vai junto com o engine). A barrinha e a Biblioteca não têm indicador, e fora da música a música toca inteira.
- O loop **não é salvo no banco** e **não sobrevive a recarregar a página**. O ativo segue as pontas ajustadas e **desliga ao ser excluído**.
- Opção descartada: guardar o loop no `Player` (`player.ts`), com o editor lendo dali. Daria duas verdades (o ativo no player, a lista no editor), o "Ir para" teria de reimplementar ligar o loop fora do editor, excluir ou ajustar um trecho exigiria sincronizar o player, e a fronteira pediria um cleanup no `MixerScreen` de qualquer jeito.

### O engine: play a partir do cursor
- O loop só volta ao A ao **cruzar o B por dentro** (`shouldWrapLoop(anterior, posição, loop)`: anterior < B ≤ posição). O engine guarda a última posição vista (no tick, no seek e no play). Tocar depois do B segue a música (e, dando a volta, entra no trecho e fica nele); antes do A, toca até entrar. O fim da música com loop volta ao A.

### O cursor fica no loop fora dos Trechos
- No mixer A, na Mixagem e nas faixas do PC, com loop, tocar ou arrastar na onda fica **preso em [A, B − 0,1]**: fora, o cursor vai à ponta mais perto (`lockToLoop`). No celular, o toque fora dá um **tranco na saída** (o "Ir para" em loop no mixer A; o Desligar na Mixagem); com menos movimento, um contorno. O −5/+5 não trava: com o play a partir do cursor, a música volta ao trecho sozinha.

### "Ir para" leva o loop
- *Mudado na [ADR 0028](0028-ciclo-de-tres-toques.md) (#160): tocar num trecho segue o ciclo de três toques em todas as telas (vai ao começo, liga o loop, desliga); tocar em outro trecho com loop desliga o loop e vai ao começo dele, e o "o loop vai junto" sai. Na lista dos Trechos, o 1º toque também deixa de ligar o loop.*
- Sem loop, o "Ir para" só pula. Com loop, tocar num trecho **leva o loop** para ele; tocar no que está em loop **desliga**. O em loop fica em tinta ("0:41–2:10 · loop") e o cabeçalho diz "o loop vai junto".

### O loop à vista
- **Sem chip** em lugar nenhum: o loop aparece na onda (o resto apaga), na lista dos Trechos e no "Ir para" (em tinta).
- Só a **Mixagem**, que não tem lista de trechos, mostra a linha **"Em loop · Refrão · 1:07–1:34"** com o link **Desligar**: em pé, no visor (que cresce 40 px só com loop; os stems rolam por dentro); deitada, acima do tempo e do transporte.
- O PC perde o chip do transporte.

### A onda em LED apaga fora do loop
- Com loop (ou rascunho, do começo até o cursor), as colunas fora apagam até o fantasma, com a mesma transição do brilho (~150 ms; direta com menos movimento). Sem loop, a onda inteira, sem marcas. O `VisorWave` perde as marcas e a régua; sai o token `--led-loop`.

## O que muda nas outras ADRs
- **0022:** "o loop só existe na tela de Trechos", "desmontar a tela desliga o loop", "ao entrar, nenhum trecho está ativo", o "Ir para" "sem loop", o "Novo trecho" de 10 s, Marcar aqui A/B com ±0,1 nas pontas e a consequência "o loop não sobrevive a sair da tela" **não valem mais** (notas "Mudado na ADR 0027" lá). Seguem valendo: a tabela e a API, as regras de A e B (0,5 s; 50 trechos; ordem do tempo), o arredondamento a 0,1 s, o debounce e a persistência, o loop fora do banco e o arrastar na onda.
- **0026:** o loop apaga a onda fora dele em vez de clarear o fundo; o `VisorWave` fica sem marcas nem régua.
- **0017:** sem mudança: o player continua dono do engine, e o loop vai embora com ele.

## Consequências
- O ensaio com loop fica possível no mixer simples e na Mixagem (mixar ouvindo o loop). Como o loop pode ficar ligado fora dos Trechos, ele está sempre à vista: a onda apagada, a tecla em tinta do "Ir para" e, na Mixagem, a linha com o Desligar; tocar fora dá o tranco na saída.
- Criar não briga mais com o loop (o Novo trecho o desliga), e ajustar um trecho em loop não depende de o cursor sair dele: Começo aqui e Fim aqui gravam em qualquer lugar.
- Os testes cobrem o engine (`shouldWrapLoop`, play depois do B, fim com loop), as regras puras (`moveEdge`, `draftRange`, `lockToLoop`), o hold do ±0,1 e as telas (criar, cancelar, voltar, renomear, excluir; o loop seguindo pelas views e terminando ao sair da música).
