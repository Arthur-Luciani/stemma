# Prompt padrão de sessão

Cole no início de **toda** sessão nova do Claude Code neste repo. Troque `<FASE>` pelo arquivo da fase (ex.: `F2a-fila-e-banco`).

---

```
Vamos trabalhar no Stemma.

1. Leia o CLAUDE.md, docs/plan/README.md e docs/plan/<FASE>.md (inclusive o Handoff das fases anteriores que ela referencia). Se a fase envolver UI, leia também docs/design/README.md e docs/design/exploracao-identidade.md e consulte o painel de design citado lá.
2. Confira o estado real: git status, branch atual, último CI na main. Se algo divergir do que o plano diz, me avise antes de seguir.
3. Entre em plan mode e me apresente o plano da sessão: o que vai fazer, em que ordem, quais arquivos vai criar/alterar e como vai verificar cada item do critério de pronto. Liste antes tudo o que for transversal.
4. Depois que eu aprovar: crie uma branch, implemente com testes junto, rode lint/typecheck/testes localmente e mantenha o checklist da fase atualizado.
5. Antes do PR, rode /code-review e corrija o que for relevante.
6. Antes de me pedir o merge, preencha o Handoff da fase (feito, pendente, decisões, pegadinhas), atualize o checklist e a tabela de status já como mergeados e crie ADR se alguma decisão de arquitetura mudou, tudo no mesmo PR.
7. Abra o PR (título em Conventional Commits), acompanhe o CI até ficar verde e só então me diga que pode mergear. Só o que não dá para saber antes do merge (uma pegadinha achada depois, o release) vira na hora um PR `docs:` à parte.

Regras: siga o CLAUDE.md à risca; não expanda o escopo além da fase sem me perguntar; se travar numa decisão que é minha, pergunte; se a sessão ficar longa demais, pare num ponto estável, faça o Handoff e me diga para abrir uma sessão nova.
```

---

## Variações

**Sessões paralelas (backend e frontend ao mesmo tempo)**: acrescente
`Trabalhe num git worktree próprio (EnterWorktree). Não altere arquivos fora de <backend/ ou frontend/> além do Handoff da sua fase.`

**Sessão a partir de uma issue** (na sessão na nuvem o `gh issue view` não funciona, porque o GraphQL é bloqueado; lá a issue se lê com `gh api repos/arthur-luciani/stemma/issues/<N>` e `.../issues/<N>/comments`):
```
Leia o CLAUDE.md e o docs/issues.md. Tarefa: issue #<N>. Leia a issue com os comentários (gh issue view <N> --comments), confira se o que ela cita ainda existe e me pergunte o que estiver em "Em aberto". Depois plan mode, branch, testes junto e PR com "Closes #<N>".
```

**Sessão de um item da F7 (UI Impresso)**: a "a partir de uma issue", com o painel, o recorte da fase e as perguntas do "Em aberto" já listadas. Troque `<N>`, o item da F7, as telas do painel e as perguntas:
```
Leia o CLAUDE.md, o docs/issues.md, o docs/plan/F7-impresso.md, o docs/design/README.md (inclusive os Desvios das issues da F7 já mergeadas) e o docs/design/exploracao-identidade.md (seção "Sessão 2", em especial "<seção das telas da issue>"). Consulte o painel Impresso citado no CLAUDE.md: <páginas e telas do painel, ex.: "Telas · Impresso" (Mixer A, claro e escuro)>.

Tarefa: issue #<N> (item <X> da F7). Leia a issue com os comentários. Ela pode ter sido escrita antes de issues já mergeadas da F7: confira a proposta contra o painel e contra o código atual (<componentes, hooks e ADRs que ela toca>). Atualize a issue com o recorte da F7 antes de implementar.

<O que a issue cita e ainda não existe (dependência de uma issue que vem depois na F7, por exemplo)>. Proponha o recorte e me pergunte, em especial:
- <decisão 1>;
- <decisão 2>;
- ou se é melhor mudar a ordem da F7.

Se houver decisão de arquitetura, escreva a ADR <número> no mesmo PR (ou atualize a ADR afetada).

<Se for transversal:> A mudança é transversal (<camadas: backend, migration, gen:api, componentes>). Em plan mode, liste tudo o que será afetado e só implemente depois que eu aprovar.

Branch própria, testes junto (<os testes esperados>), conferência visual com o Playwright a 390×844 e 1440×900, claro e escuro (<como ter os dados: pipeline falso, API simulada ou stems sintéticos com o ffmpeg>), /code-review antes do PR e PR com "Closes #<N>". O status da F7 (checklist e docs/plan/README.md) entra no mesmo PR, para um merge só. Lembre que o PR de release do release-please fica aberto até o fim da F7.
```
Dicas que vieram das sessões da F7:
- O pipeline falso (`STEMMA_FAKE_PIPELINE=1`) não gera áudio: telas que tocam (mixer, barrinha) precisam de stems sintéticos ou da API simulada para a conferência visual.
- Stems sintéticos com o pipeline falso: a sessão fica pronta sem a coluna `stems` no banco, então `/api/sessions/{id}/stems/*.mp3` responde 404 mesmo com os arquivos no lugar. Receita (com `STORAGE_ROOT` numa pasta temporária, `STEMMA_FAKE_PIPELINE=1` e `SERVE_FRONTEND_DIR` no `frontend/dist`):
  1. crie e processe uma sessão pela API (`POST /api/sessions` e `POST /api/sessions/{id}/process`);
  2. gere os 4 MP3 com o ffmpeg (ex.: `-f lavfi -i "sine=frequency=220:duration=60"`) em `sessions/{id}/stems/{stem}.mp3` e os peaks em `{stem}.peaks.json` (`{"duration_s": 60, "peaks": [0–1, ...]}`, ~1600 pontos), dentro do `STORAGE_ROOT`;
  3. preencha no SQLite (`<STORAGE_ROOT>/stemma.db`) `sessions.stems` com o JSON `{"vocals": "sessions/{id}/stems/vocals.mp3", ...}` (caminhos relativos) e `duration_s`.
- O status da F7 (`docs/plan/README.md` e o checklist com o número do PR) entra no próprio PR do item, já como mergeado: um merge só por item.

**Sessão curta de correção**: 
```
Leia o CLAUDE.md. Tarefa: <descrição>. Plan mode primeiro, depois branch + teste que reproduz o problema + correção + PR.
```
