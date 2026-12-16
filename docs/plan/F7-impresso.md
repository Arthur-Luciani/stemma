# F7 — UI Impresso

## Objetivo
Trocar a cara e a navegação do app pela direção visual **Impresso**, no celular (em pé e deitado) e no PC, e lançar tudo numa release só. Recorte decidido com o usuário em 2026-11-29.

**Fonte da verdade visual:** o painel Impresso (link no `CLAUDE.md`). Decisões e porquês estão em [`docs/design/exploracao-identidade.md`](../design/exploracao-identidade.md), seção "Sessão 2". Cada issue consulta a página do painel correspondente antes de implementar.

## Como a release sai
- As tarefas entram direto na `main`, como sempre: uma branch por issue, squash merge e CI verde.
- **O PR de release do release-please fica aberto até a UI estar inteira.** O app se atualiza sozinho, então uma release no meio do caminho mandaria para o celular uma mistura de telas velhas e novas.
- Se aparecer um bug urgente no meio da fase, ele não sai sozinho: a correção iria junto com a UI pela metade. Nesse caso, a decisão é tomada com o usuário, caso a caso.
- A fase termina com o merge do PR de release, que lança tudo de uma vez.

## Escopo (em ordem)
Cada item é uma sessão própria, com o prompt "Sessão a partir de uma issue" do [`SESSION_PROMPT.md`](../SESSION_PROMPT.md). Antes de cada uma, ler o corpo e os comentários da issue e resolver o "Em aberto".

1. **#69 Linguagem Impresso** (transversal: listar tudo o que é afetado antes de implementar):
   - tokens claro e escuro (Bateria clara `#d0602f`);
   - fonte Archivo, bordas de 3px sem raio, moldura deslocada, retícula e cursor com contorno;
   - componentes de `src/ui/`;
   - as telas que nenhuma outra issue redesenha passam para o visual novo: Biblioteca, Adicionar, Processando e a barrinha.

   A seção de tokens e componentes de `docs/design/README.md` é reescrita no mesmo PR. A "Proposta" da issue (os 3 caminhos) já foi decidida pelo Impresso: atualizar a issue antes.
2. **#67 Navegação**: Biblioteca como tela inicial, botão Adicionar e fim da aba Mixer (ADR 0020).
3. **#80 Capa em painel de LED**:
   - backend: grade de cores gerada da thumb do YouTube ao baixar, com migration e `gen:api`;
   - front: canvas, ícone em cor ou cinza e acendendo durante a separação.

   A #81 (capa do álbum, capa gerada, Trocar capa) fica de fora: por enquanto a grade vem só da thumb.
4. **Celular em pé, família do mixer:**
   - #74 mixer simples (presets à vista e "Ir para"). Vem antes da #73 e da #76, com um recorte (decidido em 2026-11-30, na issue): Ir para vazio, os 3 primeiros presets visíveis, Mixagem → 1e e Trechos e loop escondido. A #73 e a #76 só ligam os dados: a #73 trocou a lista vazia do "Ir para" pelos trechos (`useSections` em `sections.ts`), mostrou o link "Trechos e loop" e tirou o loop do 1e e do 1g ([ADR 0022](../decisions/0022-trechos-e-loop.md)); a #76 troca o `simplePresets` (`presets.ts`) pelo "Na Mixagem" e a marca da #62 pelas mini-barras;
   - #73 trechos com nome e loop preciso. Recorte (decidido em 2026-11-30, na issue): o loop é o trecho ativo e sai do `PUT /mix`; tela `?view=trechos`; coluna Trechos no PC já agora (o resto do mixer do PC é da #85); Ir para com mais de 4 = 3 + "Todos · N";
   - #75 Mixagem em tela cheia. Recorte (decidido em 2026-11-30, na issue): `?view=mixagem`; as 3 teclas e o "Na Mixagem" da gaveta Todos são os do mixer A (3 primeiros visíveis); marca da #62; transporte compacto no rodapé; Gerenciar abre o gerenciador atual. A #76 troca o `simplePresets`/`mixingSections` pelo "Na Mixagem" de verdade e a marca pelas mini-barras;
   - #76 gerenciar presets (com solo salvo, que pede migration). Recorte (decidido em 2026-12-01, na issue): o "Na Mixagem" fica em `mixing_slot` (0 = Original fixo, 1–2 = escolhidos), sai o `visible` e o `PUT /order`; o solo entra no match e no apply; ícone e cor saem para as mini-barras ([ADR 0023](../decisions/0023-presets-na-mixagem-e-solo.md)); celular em `?view=presets`; o painel do PC no lugar dos Trechos entra já aqui (o cabeçalho do PC é da #85);
   - #92 tela da música e mixer numa só: processando no esqueleto do mixer (depois da #74). Recorte (decidido em 2026-12-01, na issue): `/sessions/:id` é a tela única e `/mix` redireciona; esqueleto do mixer A no processando e na falha (Descartar = excluir; "Escolher outro vídeo" é da #82); rascunho em tela própria; virada no lugar sem tocar sozinho; no PC o cartão da #69 até a #85 ([ADR 0020](../decisions/0020-navegacao-biblioteca-inicial.md), [0017](../decisions/0017-player-global.md)).
5. **Celular em pé, o resto:** #82 "Escolher outro vídeo" e #83 Sobre em tela cheia.
   - #82. Recorte (decidido em 2026-12-01, na issue): `POST /api/sessions/{id}/source` troca o vídeo e põe na fila (só em Falhou; capa, trechos, mix e exports saem; mesmo código); `/add?q=&troca=<id>` com a faixa "Trocando o vídeo de …", artista e título da música e "Trocar e separar", que volta para a música; o botão só no esqueleto do celular, em toda falha (PC, fila e dock com a #85); seção na [ADR 0020](../decisions/0020-navegacao-biblioteca-inicial.md).
   - #83. Recorte (decidido em 2026-12-01, na issue): `/sobre` em tela cheia no celular, com Aplicativo, Download do YouTube, Espaço em disco e Aparência (o tema da #69); entra pelo chip "vX disponível" e pelo ⓘ da Biblioteca, e as faixas do topo saem (yt-dlp atrasado = ponto no ⓘ); no PC, o diálogo de duas colunas em `?sobre=1` pela topbar atual; `?atualizacao=1` leva ao Sobre e o `UpdateSheet` sai.
6. **#84 Celular deitado**: mixer, Trechos e Mixagem com desenho próprio; as outras telas só não podem quebrar. Recorte (decidido em 2026-12-01, na issue): um PR só; girar troca só o layout (mesma URL, mesmo componente, nada se perde); `LANDSCAPE_QUERY` até 599px de altura, sem sobrepor o PC; o 1g sai; pan pela mesma `?pan=`; ⋯ com Exportar, Gerenciar presets e Editar; editor de presets com as faixas verticais; todas as gavetas viram painel lateral; telas só adaptadas na coluna em pé de 390px, com a barrinha e a linha de pé seguindo a coluna; seção "Celular deitado" na [ADR 0020](../decisions/0020-navegacao-biblioteca-inicial.md).
7. **#85 PC**: dividir em sub-issues antes de implementar (mixer; Biblioteca com fila e dock; Adicionar em painel). O Sobre em diálogo já veio com a #83; falta só a topbar nova.
   - ~~A barra lateral da Biblioteca entra **sem** a seção Repertórios, que chega com a #77.~~ Veio na #77, depois da F7.
   - ~~O ▶ de prévia do Adicionar fica de fora até a #79.~~ Veio na #79, depois da F7 (PR #126).
   - Sub-issues (decididas em 2026-12-01, na #85), nesta ordem: **#114** Biblioteca do PC (topbar com o chip de versão sempre à vista, barra lateral com a barrinha no pé, tabela do painel, **8 por página** já com o `limit`/`offset` da API, dock e fila com "Escolher outro vídeo"; Artista ▾ fica com a #78); **#115** Adicionar em painel sobre a Biblioteca (↑↓, Enter, Esc); **#116** mixer do PC (cabeçalho com as 3 teclas, "Todos · N" e Salvar; transporte com moldura; régua com os trechos; atalhos P, T e L) com o **esqueleto do PC** no processando e na falha, no lugar do cartão da #69.
8. **#68 Movimento**: a porta (usa o painel de LED da #80), a volta para a barrinha, gavetas, toque, cascata e Adicionar. Recorte (decidido em 2026-12-01, na issue, que foi reescrita): um PR só; tokens de curva e duração (sem mola) com guarda por teste; a porta numa camada própria (canvas 48×48 + keyframes, `GET /api/sessions/{id}/cover.json`), com tocar ou Esc para pular, só para música pronta fora do player; View Transitions do roteador nas trocas (Adicionar, barrinha ↔ mixer, volta para a barrinha); gavetas e barrinha com saída (`usePresence`); afundar 6px, tinta no ativo, cascata, luz na barrinha e os tracejados se preenchendo na virada ([ADR 0024](../decisions/0024-movimento.md)).
9. **Fechamento**: ensaio no celular e no PC, checagem do design README, cores da bandeja (`installer/tray`) e do QR do instalador (`installer/qr.py`) no Impresso (pendência da #69), Handoff e merge do PR de release. Depois de instalar a release no PC, rodar uma vez `uv run python -m app.cli covers` para dar a capa em LED às músicas antigas (#80; ver `docs/operacao.md`).

## Fora do escopo (releases seguintes)
- ~~#77 Repertórios~~ — feita depois da F7, PR #164 (mergeado; [ADR 0029](../decisions/0029-repertorios.md))
- ~~#78 Filtros compactos com paginação no servidor. Nesta fase a Biblioteca ganha o visual novo com os filtros que já existem.~~ — feita depois da F7, PR #163 (mergeado)
- ~~#79 Prévia de 30 s e etiqueta do tipo de vídeo~~ — feita depois da F7, PR #126 (mergeado; [ADR 0026](../decisions/0026-previa-de-30s.md))
- #81 Capa do álbum, capa gerada e "Trocar capa"

## Checklist
- [x] #69 linguagem Impresso (tokens, fonte, componentes, telas sem issue própria) — PR #88
- [x] #67 navegação + ADR 0020 — PR #93
- [x] #80 capa em painel de LED + ADR 0021 — PR #95
- [x] #74 mixer simples no celular (recorte: Ir para vazio, 3 primeiros presets visíveis) — PR #98
- [x] #73 trechos com nome e loop preciso + ADR 0022 (loop = trecho ativo, fora do `PUT /mix`; coluna Trechos no PC; loop sai do 1e e do 1g) — PR #101
- [x] #75 Mixagem em tela cheia (`?view=mixagem`, gaveta Todos com Na Mixagem / Outros, pan em gaveta, Salvar preset na URL; o 1e saiu) — PR #103
- [x] #76 gerenciar presets com solo salvo + ADR 0023 (Na Mixagem = Original fixo + 2 em `mixing_slot`, solo no match, mini-barras, `?view=presets` no celular, painel Presets no lugar dos Trechos no PC; ícone e cor da #62 saem) — PR #104
- [x] #92 tela da música e mixer numa só (`/sessions/:id` única e `/mix` redireciona; esqueleto do mixer A no processando e na falha, com Descartar = excluir; virada no lugar sem autoplay; rascunho próprio; PC com o cartão da #69 até a #85) — PR #110
- [x] #82 "Escolher outro vídeo" (`POST /source` só em Falhou, `/add?troca=` com volta para a música, só no esqueleto do celular) — PR #111
- [x] #83 Sobre em tela cheia / diálogo (`/sobre` no celular, `?sobre=1` no PC, sem faixas no topo, Aparência no fim) — PR #112
- [x] #84 celular deitado (mixer A, Trechos, Mixagem e editor de presets deitados; o 1g saiu; gavetas em painel lateral; telas só adaptadas na coluna em pé, com a barrinha e a linha de pé; girar não perde nada) — PR #113
- [x] #85 PC (sub-issues abertas e implementadas)
  - [x] #114 Biblioteca do PC (topbar, barra lateral com a barrinha, tabela de 8 por página, dock e fila) — PR #117
  - [x] #115 Adicionar em painel sobre a Biblioteca (↑↓, Enter, Esc; a Biblioteca de onde se veio por trás) — PR #118
  - [x] #116 mixer do PC numa tela só (3 teclas, "Todos · N" e Salvar; transporte com moldura; régua com os trechos; P, T e L) e o esqueleto do PC no processando e na falha — PR #119
- [x] #68 movimento + ADR 0024 (tokens e guarda; porta em camada própria com pular; View Transitions no roteador; gavetas e barrinha com saída; afundar, tinta, cascata, luz e tracejados) — PR #120
- [x] `docs/design/README.md` descreve o Impresso; o aviso de "design implementado hoje" sai — PR #121
- [x] bandeja (`installer/tray`, segue o tema do Windows) e QR do instalador (`installer/qr.py`) no Impresso — PR #121
- [x] ensaio no celular e no PC com a release instalada: a v1.11.0 foi usada no PC (tela de notebook) e no celular, e os achados viraram a #124 (ver Handoff)
- [x] PR de release mergeado: #89, v1.11.0, em 2026-12-01
- [x] release instalada no PC e `app.cli covers` rodado nas músicas antigas (#80); depois o comando saiu do app, na #81 (ADR 0025)

## Critério de pronto
A release instalada no PC, atualizada pelo app, mostra o Impresso em todas as telas no celular (em pé e deitado) e no PC, nos dois temas. Nenhuma tela fica no visual antigo, o contraste AA foi conferido e o CI está verde.

## Handoff
**Status:** ✅ concluída. A UI inteira foi mergeada e lançada na **v1.11.0** (PR #89, 2026-12-01), instalada no PC e atualizada pelo app. O ensaio foi feito com a release instalada, como o usuário decidiu, e os achados viraram correções nas releases seguintes.

### Feito
- Todas as telas no Impresso, no celular (em pé e deitado) e no PC, nos dois temas: #69, #67, #80, #74, #73, #75, #76, #92, #82, #83, #84, #85 (#114, #115, #116) e #68 (checklist acima, com os PRs).
- ADRs novas: 0020 (navegação), 0021 (capa em LED), 0022 (trechos e loop), 0023 (presets na Mixagem e solo), 0024 (movimento).
- Fechamento (PR #121): o design README sem o aviso de "F7 em andamento", com as telas do celular descritas no Impresso e os Desvios antigos marcados; a bandeja segue o tema dos aplicativos do Windows (claro ou escuro), em papel e tinta, com cantos retos; o QR do instalador com `--qr-dark`/`--qr-light`.

### Depois da release (fechado em 2026-12-05)
- O ensaio da v1.11.0 (PC e celular) virou a ideia #124. Dela saíram:
  - as correções e melhorias #129, #131, #134 e #135;
  - a capa do álbum e a prévia de 30 s, que estavam fora do escopo da F7 (#81 e #79), nas releases 1.12 e 1.13;
  - a decisão da ADR 0027 (loop e trechos), com as issues #137, #138 e #139, todas feitas (a #138 e a #139 juntas no PR #158, release 1.17).
- O celular deitado ficou ruim no uso e ganhou um redesenho próprio: #136.
- **A regra de segurar o release terminou com a v1.11.0.** Da 1.12 à 1.16, cada mudança saiu na sua própria release, como antes da F7 (nota na ADR 0007).

### Ações do usuário (fora do repo) — feitas
1. Mergear o PR de release (#89) e atualizar o PC pelo app (ou pelo `Stemma-Setup-v1.11.0.exe`).
2. Rodar uma vez o `covers` (antes com `--dry-run`), como administrador e pelo venv da versão (`docs/operacao.md`, "Comandos da CLI em produção"), para as músicas antigas ganharem a capa em LED. Sem ela, essas músicas ficam com o ícone do app (papel + 4 barras) na Biblioteca, na barrinha e no mixer, e abrem sem a porta; nada quebra.
3. Ensaio no Android (em pé e deitado) e no PC, claro e escuro. Do movimento (#68), o que só dá para ver no aparelho: a porta fluida (o desfoque na GPU), sem estalo nem atraso entre os stems com música tocando nas transições, o back do Android voltando do mixer para a barrinha, e "Remover animações" ligado (sem porta, só fades). Da bandeja: o menu e a janela "Abrir no celular" no tema claro e no escuro do Windows.

### Pegadinhas
- Treino (#249, PR #254): a rampa termina no original e toda mudança de velocidade do usuário passa por `setUserSpeed` (reancora a rampa); o arrastar da gaveta move o elemento direto (`TrainingDrag`), sem estado React a 60 fps; o que só se vê no aparelho está no [ADR 0034](../decisions/0034-clique-e-batidas.md).
- Duração ou curva de animação só por token (`tokens.css`); o `motion.test.ts` acusa literal ([ADR 0024](../decisions/0024-movimento.md)).
- Link novo para a tela da música precisa de `viewTransition`, senão o back dela não anima (o roteador só anima o POP se a ida foi com transição).
- Arquivo que só difere de outro da mesma pasta na maiúscula (`Pagination.tsx` × `pagination.ts`, `LedCover.tsx` × `ledCover.ts`) quebra o `tsc` no Windows, e o CI só compila o front no Windows quando `installer/` muda; por isso passou da #117 e da #80. Renomeados para `pageItems.ts` e `ledGrid.ts` no PR #121, e o `src/fileNames.test.ts` acusa o próximo.
- A bandeja (`installer/tray/StemmaTray.cs`) só compila no Windows (C# 5, `csc` do .NET Framework, pelo `installer/build.ps1`); o CI confere no job `installer`.

### Pendências descobertas
- Achados do `/code-review` da #68 em código já mergeado (presets do PC, trechos, troca de vídeo, nome de preset só com espaços): ficaram fora da fase; viram issue se o usuário quiser. O nome de preset só com espaços virou a issue #155 e foi corrigido no PR #156 (mergeado); o schema agora tira os espaços antes de conferir o tamanho.
