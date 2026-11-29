# F6 — Corte

## Objetivo
Stemma vira o app em uso; a v1 é desligada e arquivada.

## Escopo
- Usar a v2 no dia a dia por ~1 semana (PC e celular); registrar problemas como issues e corrigir os bloqueantes.
- Desligar a v1 (parar processos/atalhos do `run-local-dev.ps1`); decidir o destino de `D:\music-analyzer-data` (manter como backup por um tempo ou apagar — **decisão do usuário**).
- Arquivar o repo `Arthur-Luciani/music-analyzer` no GitHub (read-only) com README apontando para o Stemma.
- Revisar `CLAUDE.md` e `docs/` do Stemma: remover o que for só da migração, manter ADRs e operação.

## Checklist
- [x] 1 semana de uso real sem bloqueantes (bem mais que isso: em uso diário desde a v1.4.x, confirmado pelo usuário)
- [ ] v1 desligada: ação do usuário no PC (passos no Handoff)
- [ ] dados da v1: destino fica com o usuário (passos no Handoff); nada no Stemma depende deles
- [ ] repo v1 arquivado: ação do usuário no GitHub (passos no Handoff)
- [x] docs do Stemma revisadas

## Critério de pronto
A v2 está em uso diário no PC e no celular e a v1 está arquivada.

## Handoff
**Status:** ✅ concluída em 2026-11-29. O usuário confirmou que o Stemma está em uso diário no PC e no celular há bastante tempo, com bons resultados; as atualizações pelo app foram da v1.5.x até a v1.10.x. O plano da reescrita (F0–F6) termina aqui.

### Feito
- **Docs revisadas**, sem o que só servia à migração:
  - `CLAUDE.md`: o "O que é" não manda mais ler a v1 como referência, a linha "Lógica da v1 a portar" virou "Histórico" e "Arquitetura (alvo)" virou "Arquitetura", porque o alvo foi atingido;
  - `docs/reference-v1.md`: aviso de que é só registro histórico;
  - ADR 0001: nota do corte;
  - `docs/plan/README.md`: aviso de que o plano terminou e de que o trabalho seguinte vai por issues ou por fase nova.
- ADRs, `operacao.md`, design e handoffs das fases ficaram como estão: continuam valendo.

### Ações do usuário (fora do repo)
O que é do PC e do GitHub da v1 não passa por PR. Os passos:
1. **Desligar a v1:** fechar o que o `run-local-dev.ps1` sobe (uvicorn e Vite do `C:\git\music-analyzer`) e apagar atalhos ou tarefas que o iniciem.
2. **Dados da v1** (`D:\music-analyzer-data`): o Stemma não lê nada de lá (sessões da v1 não são migradas, [ADR 0001](../decisions/0001-repo-novo-e-escopo.md)). Pode guardar como backup ou apagar.
3. **Arquivar o repo** `Arthur-Luciani/music-analyzer`: trocar o topo do README por algo como "Projeto aposentado. Substituído pelo [Stemma](https://github.com/Arthur-Luciani/stemma)." e depois Settings → General → Danger Zone → **Archive this repository**.

### Pendências herdadas: destino final
Nada fica anotado para depois. As pendências que vinham passando de fase em fase:
- **Medição numérica do AudioEngine no Android** (F4a): **descartada.** O uso prolongado no celular não mostrou falta de sincronia entre os stems. A tela `/dev/engine` continua no app, caso algum dia apareça "flam".
- **iPhone** (F4a/F5): **descartado.** Não há aparelho e o app é de um usuário só, que usa Android.
- **Branch protection na `main`** (F0): **descartada por ora.** Com checks obrigatórios, o PR do release-please trava, porque o `GITHUB_TOKEN` não dispara o CI (pegadinha da F0), e resolver isso pede um PAT ou GitHub App. Num repo de uma pessoa só, a regra "CI verde antes do merge" do `CLAUDE.md` cobre isso. Se mudar, vira issue.
- **Ramos do Tailscale só no Pester** (F5b): **aceito como está.** As instalações reais e as atualizações pelo app exercitaram o caminho principal.

### Decisões
- O trabalho depois do plano segue por issues ou, quando for grande, por uma fase nova em `docs/plan/` (a primeira prevista é a UI Impresso, #66 e filhas).

### Pegadinhas
- Nenhuma nova.
