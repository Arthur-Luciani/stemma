# 0032 — PR de release reaproveita o CI verde da main

- **Status:** aceita (2026-12-09)

## Contexto
O PR do release-please é aberto com `GITHUB_TOKEN`, então o CI dele fica em `action_required` e nunca roda sozinho; o ruleset `protect_main` exige `backend`, `frontend`, `installer` e `pr-title` (GitHub Actions) e o PR ficava bloqueado (na 1.26.0 foi preciso fechar e reabrir). O PR só mexe em versão, CHANGELOG e lockfiles.

## Decisão
- `release.yml` dispara por `workflow_run` do **CI** na `main` (evento `push`, `conclusion == success`): só há release com a main verde.
- Depois do release-please, se há PR de release aberto, o job cria **check runs** `backend`, `frontend`, `installer` e `pr-title` com sucesso no SHA da cabeça do PR (`GITHUB_TOKEN`, `checks: write`), com link para o CI da main. Como vêm do app GitHub Actions, satisfazem o ruleset.
- `ci.yml` pula os jobs em branches `release-please--*` (caso alguém aprove o run manualmente).
- O `package`/`installer` seguem no mesmo workflow e usam a tag (`ref`), então não dependem do SHA do gatilho. O "Notificar OpenBot" continua escutando `workflow_run` do workflow `Release`.

## Consequências
- O PR de release já nasce com os checks verdes e entra com squash merge, sem aprovação manual.
- Se o PR de release passar a conter algo além de versão/changelog/lockfiles, ele **não** é testado antes do merge; o CI da main pós-merge é a rede de segurança.
