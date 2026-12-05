# 0028: Tocar num trecho: ir para o começo, ligar o loop, desligar

- **Status:** aceita (2026-12-05); implementada na issue [#160](https://github.com/Arthur-Luciani/stemma/issues/160).
- Muda a [0022](0022-trechos-e-loop.md) ("Ir para" sem loop só pula) e a [0027](0027-loop-acompanha-o-player.md) (com loop, o "Ir para" leva o loop; na lista dos Trechos, o 1º toque liga o loop). O resto da 0027 segue valendo: o loop acompanha a tela da música, a trava do cursor, o play a partir do cursor, a onda que apaga fora do loop.

## Contexto

Testando a v1.17.0 no celular, o usuário esperava ligar o loop pelo "Ir para" do mixer A, tocando de novo no trecho. Pela 0022/0027, o "Ir para" sem loop só pulava: o loop só podia ser ligado na tela de Trechos (ou pela tecla L no PC). A lista dos Trechos fazia outra coisa: o 1º toque já ligava o loop e pulava. O mesmo gesto tinha duas regras.

Faltava também um "o cursor está neste trecho" que funcionasse com trechos sobrepostos (`sectionAt` devolvia só o primeiro), e no PC a coluna nem mostrava esse estado.

## Decisão

**Um ciclo de três toques, igual em todo lugar**: o "Ir para" do mixer A (grade em pé, lista deitada e "Todos"), a lista dos Trechos (em pé e deitada) e a coluna Trechos do PC. A regra olha só o estado de agora (`tapAction` em `sections.ts`), não o último toque. Tocar num trecho:

1. **em loop** → desliga o loop; o cursor fica onde está;
2. **com o cursor dentro** → liga o loop nele, sem pular;
3. **senão** → vai para o começo do trecho e desliga o loop de outro, se houver.

Três toques seguidos: vai ao começo → liga o loop → desliga. Se a música saiu do trecho entre um toque e outro, o seguinte leva ao começo de novo.

- **Com loop no Refrão, tocar no Verso** desliga o loop e leva ao começo do Verso; o 2º toque liga o loop nele. Sai o atalho de passar o loop direto (e a nota "o loop vai junto"). Se os trechos se sobrepõem e o cursor já está no Verso, a regra 2 passa o loop num toque só.
- **Rascunho aberto** nos Trechos: tocar num trecho descarta o rascunho e aplica o ciclo.
- O 1º toque deixa uma dica nos Trechos ("No começo de "Tema". Toque de novo para ouvir em loop."). Na gaveta "Todos" do mixer A, ir para o começo deixa a gaveta aberta (o 2º toque é ali); ligar ou desligar fecha.
- **PC:** o clique na coluna segue o ciclo. **T** é o 1º toque no trecho seguinte (vai ao começo, sem loop). **L** é o 2º e o 3º no trecho do cursor: com loop, desliga; sem, liga o do cursor sem pular, ou, fora de todos, religa o último. T e depois L dão o mesmo que dois toques.
- **Trechos sobrepostos:** todos os que contêm o cursor ficam destacados ("· agora", o número em laranja), também na coluna do PC (`useSectionsHere`). "O trecho do cursor", para o L, é o que começa mais tarde (o mais interno, o que acabou de receber o pulo).
- O rótulo acessível diz o que o próximo toque faz: "Ir para Tema, em 0:41", "Ouvir Tema em loop, em 0:41", "Desligar o loop de Tema, em 0:41".

Descartado: um contador de toques por trecho. Dependeria de lembrar o último toque e daria resultados diferentes para o mesmo estado da tela.

## Consequências
- O loop liga e desliga do mesmo jeito em todas as telas, inclusive sem passar pela de Trechos.
- Trocar o loop de um trecho para outro custa um toque a mais (o 1º leva ao começo). É o preço da regra única.
- Ajustar as pontas de um trecho existente nos Trechos continua exigindo o trecho em loop (Começo aqui / Fim aqui da 0027), agora com dois toques.
- Testes: `tapAction`, `sectionsAt` e `sectionAt` (o mais interno) em `sections.test.ts`; o ciclo no "Ir para" (grade, "Todos", deitado), nos Trechos (com o rascunho descartado) e no PC (T e L) em `simpleMixer.test.tsx`, `MixerPage.test.tsx` e `landscape.test.tsx`.
