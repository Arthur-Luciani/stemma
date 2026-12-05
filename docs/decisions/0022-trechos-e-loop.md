# 0022: Trechos com nome; o loop é o trecho ativo e não é salvo

- **Status:** aceita (2026-11-30)
- Issue [#73](https://github.com/Arthur-Luciani/stemma/issues/73), item 4 da [F7](../plan/F7-impresso.md), depois da #74. Desenho: painel Impresso, "Trechos" e "Mixer A" (Telas) e a coluna Trechos do mixer (PC); porquês em [`exploracao-identidade.md`](../design/exploracao-identidade.md), seção "Sessão 2".
- **Mudada em parte pela [0028](0028-ciclo-de-tres-toques.md)** (2026-12-05, #160): tocar num trecho, no "Ir para" e nos Trechos, segue o ciclo de três toques (vai ao começo, liga o loop, desliga).
- **Mudada em parte pela [0027](0027-loop-acompanha-o-player.md)** (2026-12-02; implementada na #138 e na #139): o loop continua ao sair da tela de Trechos e só termina ao sair da música; o "Ir para" leva o loop; o trecho nasce no cursor (Começo aqui / Fim aqui), com nome e sem loop. As regras dos trechos e "arrastar na onda move só o cursor" seguem valendo.
- Muda a seção "Loop A–B" da [0013](0013-estado-do-mixer.md). Segue a [0003](0003-banco-como-verdade-e-fila.md) (banco como verdade), a [0012](0012-audio-engine-sincronia.md) (o loop roda no `AudioEngine`) e a [0017](0017-player-global.md) (o áudio segue fora do mixer).

## Contexto

O loop A–B era marcado arrastando na onda (1e, 1g e PC) ou com as teclas A/B, e era salvo no mix (`loop_a_s`/`loop_b_s` no `PUT /mix`). Não dava precisão, nem como guardar vários momentos da música (intro, solo, refrão) para voltar a eles. A #74 já tinha tirado o loop do mixer simples: ao abrir, ele mandava `null`.

O painel desenha **trechos com nome**. Na tela de Trechos, tocar num trecho liga o loop dele, e **Marcar aqui** e **±0,1 s** ajustam as pontas do trecho ativo (*mudado na [ADR 0027](0027-loop-acompanha-o-player.md): Começo aqui e Fim aqui gravam no cursor; o ±0,1 move o cursor*). No PC: "Sem trecho, a música toca inteira". O "Ir para" do mixer simples pula para os trechos, sem loop. Ou seja, **o loop não é um par A/B solto: é sempre um trecho**.

## Decisão

### Trechos
- Tabela `session_sections` (`SectionModel`): `id`, `session_id` (FK com `ON DELETE CASCADE`), `name` (até 40), `start_s`, `end_s`, `created_at`, `updated_at`. Excluir a música leva os trechos.
- API `GET/POST /api/sessions/{id}/sections` e `PATCH/DELETE /api/sessions/{id}/sections/{section_id}` (`SectionService`). O `PATCH` muda só o que vier (renomear, ajustar A ou B).
- Regras (constantes em `domain/sections.py`): B pelo menos **0,5 s** depois do A (com tolerância de 1e-6, a mesma do app: #105); B no máximo **1 s além** da duração da música, quando ela é conhecida (a duração vem dos metadados do yt-dlp, e o áudio decodificado, que o app usa como fim, pode passar dela: #106); até **50 trechos** por música. Trechos podem se sobrepor. Trecho de outra música é 404.
- **Ordem do tempo** (`start_s`; empate: o criado primeiro), sem posição manual. É a numeração do "Ir para" e da lista.

### O loop
- *Mudado na [ADR 0027](0027-loop-acompanha-o-player.md): o loop é o trecho ativo, mas deixa de ser da tela de Trechos; vive no editor da tela da música (`MixerScreen`) e continua ao sair dos Trechos, até sair da música.* **O loop é o trecho ativo, e só existe na tela de Trechos** (no celular, `?view=trechos`; no PC, na coluna Trechos do mixer). Ele sai do `PUT /mix`: o mix volta a ser só os níveis dos stems.
- *Mudado na [ADR 0027](0027-loop-acompanha-o-player.md): o editor sobe para o `MixerScreen`; desmontar desliga o loop ao sair da música, não dos Trechos.* O trecho ativo é estado da tela (`useSectionEditor`). Ativar, ajustar ou desativar chama `engine.setLoop`; **desmontar a tela chama `setLoop(null)`**. Por isso, sair (‹, back do Android ou ir para outra tela com a música tocando na barrinha) desliga o loop. Ao entrar, nenhum trecho está ativo.
- Na tela, A e B são arredondados a 0,1 s. **Arrastar na onda move só o cursor** em todas as variações do mixer; não há mais gesto de marcar loop.

### Persistência dos trechos
- Como no `useMixer` (0013), **a tela é a verdade enquanto está aberta**: cada mudança vai na hora para a lista e para o cache do TanStack Query (o "Ir para" lê dali) e é salva logo depois.
- Ajustes de A/B têm **debounce de 400 ms** por trecho (três toques no ±0,1 viram um `PATCH`); renomear salva na hora. Os pedidos vão numa fila, um de cada vez. Sair da tela salva o pendente.
- Falha num pedido vira toast, e a lista volta para o que o servidor tem.

### Migração
- A migration `0008` cria a tabela, **transforma cada loop salvo num trecho "Loop salvo"** (um loop com menos de 0,5 s ganha esse mínimo: #108) e remove `mix_states.loop_a_s`/`loop_b_s`. O downgrade devolve as colunas vazias.
- Um app antigo, ainda aberto quando o servidor atualiza, manda `loop_a_s`/`loop_b_s` no `PUT /mix` até recarregar. O `MixStateIn` **descarta esses dois campos** em vez de responder 422, para o mix não deixar de ser salvo nesse meio-tempo. Os outros campos desconhecidos continuam proibidos.

### "Ir para" do mixer simples
- *Mudado na [ADR 0028](0028-ciclo-de-tres-toques.md) (#160): tocar num trecho vai ao começo; tocar de novo, com o cursor dentro, liga o loop; no que está em loop, desliga. O "Ir para" deixa de ser só pulo.*
- *Mudado na [ADR 0027](0027-loop-acompanha-o-player.md): com o loop ligado, tocar num trecho leva o loop para ele (no que está em loop, desliga); sem loop, continua sem loop. O em loop fica em tinta.* Grade 2×2 com os trechos. **Com mais de 4**, os 3 primeiros e uma tecla **"Todos · N"**, que abre a lista inteira num sheet (`?ir=todos`). É o mesmo padrão do "Todos · N" dos presets.
- A onda do mixer simples mostra uma divisão no começo de cada trecho.

## Consequências
- O loop não sobrevive a sair da tela, nem a recarregar a página. É de propósito: o loop é uma ferramenta da tela de Trechos, e o mixer simples (a mesinha) toca a música inteira.
- O export nunca usou o loop, e nada muda nele.
- O 1g (deitado) perde o loop e ganha o link "Trechos e loop"; o desenho deitado dos Trechos é da #84. No PC, a coluna entra agora; o resto do mixer do PC (régua com as marcas dos trechos, teclas T e L) é da #85.
- Trocar o vídeo da música (#82) pode deixar trechos fora da duração nova: o `PATCH` deles será recusado até serem ajustados.
- *Mudado na #84 (2026-12-01):* os Trechos deitados têm desenho próprio: a onda na largura toda com a régua dos trechos, a lista e o ajuste de A/B. O editor fica montado ao girar, então o trecho ativo e o loop continuam.
- *Mudado na [ADR 0027](0027-loop-acompanha-o-player.md) (2026-12-02):* a primeira consequência ("o loop não sobrevive a sair da tela") não vale mais. O "Novo trecho de 10 s a partir do cursor" também sai: o trecho nasce no cursor (Começo aqui / Fim aqui), com nome e sem loop. Os Trechos deitados perdem a régua e a onda em tinta: a onda é a do visor em LED, que apaga fora do loop.
