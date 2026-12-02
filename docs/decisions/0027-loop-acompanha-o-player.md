# 0027: O loop acompanha o player e o trecho nasce marcando

- **Status:** aceita (2026-12-02); implementação nas issues [#138](https://github.com/Arthur-Luciani/stemma/issues/138) e [#139](https://github.com/Arthur-Luciani/stemma/issues/139).
- Issue [#124](https://github.com/Arthur-Luciani/stemma/issues/124), item 7 (jornada de criação de trechos e loops). Desenho: página "Trechos · marcar e loop" do painel Impresso (claro e escuro, interativa): Trechos em pé e deitado, mixer A em pé e deitado, Mixagem e a coluna do PC. **Aguardando validação do usuário**: é pré-requisito das duas issues (ver "Em aberto").
- Muda a [0022](0022-trechos-e-loop.md) (o loop só existe na tela de Trechos; "Ir para" sem loop). Complementa a [0017](0017-player-global.md) (o player é dono do engine) e segue a [0003](0003-banco-como-verdade-e-fila.md) e a [0012](0012-audio-engine-sincronia.md) (o loop roda no `AudioEngine`). Não mexe na [0026-o-som-e-led](0026-o-som-e-led.md).

## Contexto

O item 7 da #124 pediu uma revisão da jornada de criar trechos e ligar o loop. Conferido no app (build do Vite, API com pipeline falso, stems sintéticos, 390×844, 844×390 e 1440×900), a jornada de hoje tem estes problemas:

- **O trecho nasce com 10 s e já em loop.** Com o loop ligado o cursor não sai de [A, B): `shouldWrapLoop` roda a cada 25 ms e leva de volta ao A. Estender o B tocando é impossível, e a dica "Leve o cursor ao fim e marque o B" ensina o que não funciona. O "Marcar B" nessa situação ora recusa (PC), ora grava o ponto em que o loop devolveu o cursor (celular: um trecho de 1,1 s, sem aviso).
- **O loop morre ao sair da tela de Trechos** (0022), então não dá para ouvir o loop no mixer simples ou na Mixagem, e fora do PC o loop quase não está à vista.
- **O "Ir para" pula sem loop**, o que, com o loop ligado, o puxaria de volta ao trecho antigo.
- Um bug à parte deixa o "Novo trecho" desabilitado no celular ([#137](https://github.com/Arthur-Luciani/stemma/issues/137)); não é decisão de arquitetura.

Decisões do usuário (2026-12-02): atrito em **tudo**; marcar tocando **substitui** o "Novo trecho de 10 s" e não liga o loop sozinho; **não** se cria trecho arrastando na onda, em nenhuma variação; o loop **continua ao sair da tela de Trechos**; o "Ir para" leva o loop; o indicador com jeito de sair fica nos Trechos e no mixer A; o nome automático **continua "Trecho N"**.

## Decisão

### O trecho nasce marcando, sem loop
- O botão de criar tem dois tempos: **Marcar começo** (grava o A no ponto atual) → **Marcar fim** (grava o B). O trecho só nasce no segundo toque, com o nome "Trecho N" (menor N livre, como hoje), A e B arredondados a 0,1 s. **Não liga o loop.**
- Entre os dois toques há um **rascunho que existe só na tela** (`useSectionEditor`): nada vai para o banco (segue a 0003: o servidor só tem trechos completos). O A fica fixo na onda e no mapa, o B acompanha o cursor, sem faixa de loop. Cancelar e sair da tela descartam.
- As regras da 0022 valem no segundo toque: B pelo menos 0,5 s depois do A e no máximo 1 s além da duração. Fora delas, aviso e o rascunho continua; fim antes do começo recomeça pelo ponto atual.
- No PC, sem trecho ativo e sem rascunho, as teclas **A** e **B** marcam o começo e o fim; com trecho ativo continuam ajustando as pontas.
- Ajustar as pontas (Marcar aqui e ±0,1) fica como na 0022.
- O nome continua "Trecho N". Como a lista numera pela ordem do tempo e o nome pela ordem de criação, "Trecho 3" pode ser a linha 1: conhecido e aceito.
- **Arrastar na onda continua só movendo o cursor** (0022 mantida; sem gesto de criar, em nenhuma variação).

### O loop é estado do player
- O trecho ativo deixa de ser estado da tela. Ele passa a viver no `Player` (`frontend/src/audio/player.ts`, dono do único `AudioEngine`, 0017) e é liberado junto com o engine: ao fechar o player ou abrir outra música. O `useSectionEditor` lê e escreve ali em vez de `useState`, e **desmontar a tela não chama mais `engine.setLoop(null)`**. Entrar em Trechos mostra o que já está ligado.
- O loop **não é salvo no banco** e **não sobrevive a recarregar a página** (como na 0022). O trecho ativo segue as pontas se forem ajustadas e **desliga ao ser excluído**, onde quer que seja.
- **Fronteira** *(proposta, em aberto até o desenho)*: o loop segue nas telas do mixer da música (Trechos, mixer A, Mixagem e os painéis do PC) e **termina ao sair da tela da música para a Biblioteca**, além de fechar o player e abrir outra música. Motivo: a barrinha e a Biblioteca não têm indicador, e fora da música a regra "o mixer simples toca a música inteira" continua valendo.
  - Descartada: continuar também na barrinha e na Biblioteca. Pede indicador e saída nas duas e deixa a música repetindo longe de qualquer controle de trecho.
  - Descartada: terminar ao voltar dos Trechos ao mixer A. É a 0022, o que o usuário recusou.

### "Ir para" leva o loop
- No mixer A (em pé e deitado), com loop ligado, tocar num trecho do "Ir para" pula para ele e **liga o loop nele**; tocar no trecho que já está em loop o desliga. **Sem loop**, o "Ir para" continua pulando sem ligar nada (0022).

### Indicador com jeito de sair
- Chip "Loop · Trecho · 0:30–0:55 **×**" nos **Trechos (em pé e deitado)** e no **mixer A (em pé e deitado)**, no estilo do chip do PC (`DesktopMixer.tsx`), que continua como está. O × desliga o loop. A tag "Loop" da linha deixa de ser o único sinal.
- A Mixagem passa a ter o loop ligado, mas o indicador dela **não foi pedido**: ver "Em aberto".

## O que muda nas outras ADRs
- **0022:** "O loop é o trecho ativo, e só existe na tela de Trechos", "desmontar a tela desliga o loop", "ao entrar, nenhum trecho está ativo", o "Ir para" "sem loop" e a consequência "o loop não sobrevive a sair da tela, de propósito" **não valem mais**. A 0022 ganha nota "Mudado na ADR 0027" nesses pontos. Seguem valendo: a tabela e a API, as regras de A e B (0,5 s; +1 s; 50 trechos; ordem do tempo), o arredondamento a 0,1 s, o debounce e a persistência, o loop fora do banco e o arrastar na onda.
- **0017:** o player continua dono do engine e passa a guardar também o trecho ativo (o loop). O `AudioContext` segue sendo fechado só ao fechar a barrinha ou trocar de música.
- **0013** (estado do mixer): sem mudança; o mix continua sem loop.

## Consequências
- O ensaio com loop fica possível no mixer simples e na Mixagem (mixar ouvindo o loop), mas o loop agora **pode ficar ligado fora da tela de Trechos**: sem indicador visível, é o tipo de coisa que parece defeito. Por isso o chip é parte da decisão, e a Mixagem não pode ficar de fora sem decisão (ver abaixo).
- Marcar tocando elimina a causa do "cursor preso no loop" ao criar. O ajuste de um trecho **ativo** continua sem poder estender o B tocando (o cursor não sai do loop): para isso valem ±0,1, pausar e Marcar aqui. Uma opção de repetir ao segurar o ±0,1 fica fora desta decisão e só vira issue se o uso pedir.
- O marcador do rascunho na onda precisa nascer pensando no canvas em LED da [#129](https://github.com/Arthur-Luciani/stemma/issues/129) (ADR 0026, PR 4): a prop entra no `MixWaveform` agora e é portada lá.
- O `useSectionEditor` deixa de ser dono do loop: os testes passam a cobrir o player (o ativo some junto com o engine) e o hook (excluir desliga).

## Em aberto
Pré-requisitos das issues #138 e #139 (sem eles elas não estão prontas):
1. **Validar o desenho no painel Impresso** (página "Trechos · marcar e loop", já publicado em claro e escuro): o botão em dois tempos e o rascunho nos Trechos em pé e deitado e na coluna do PC; o chip do loop nos Trechos e no mixer A, em pé e deitado, e o "Ir para" com o trecho em loop marcado. O desenho propõe duas regras que esta ADR não decidiu: **Marcar começo desliga o loop ligado** (com o loop ligado o cursor não sai do trecho, o problema de que a ADR parte) e **tocar numa linha com rascunho aberto descarta o rascunho** e liga o loop nela.
2. **Mixagem:** o loop segue até lá. Recomendação: chip pequeno no cabeçalho; a alternativa é aceitar o loop sem indicador ali.
3. **Fronteira:** confirmar "termina ao sair da tela da música para a Biblioteca".
