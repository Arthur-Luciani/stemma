# 0036 — Atualização de dependências pelo Dependabot

- **Status:** aceita (2026-12-16, issue #36)

## Contexto
Nenhuma dependência andava sozinha: nem as do Python (`backend/uv.lock`), nem as do npm (`frontend/package-lock.json`), nem as GitHub Actions. Elas só subiam quando alguém lembrava. Ao mesmo tempo, algumas versões são fixadas de propósito e não podem subir num PR semanal.

## Decisão
- **Dependabot** (`.github/dependabot.yml`), não Renovate: é nativo do GitHub, sem app para instalar, e já tem o ecossistema `uv` (lê o `pyproject.toml` e atualiza o `uv.lock`).
- Três ecossistemas, **toda segunda às 7h** (horário de Brasília): `uv` em `backend/`, `npm` em `frontend/` e `github-actions` na raiz.
- **Grupos**, para não abrir um PR por pacote:
  - Python: `python` (minor e patch de tudo, menos o yt-dlp) e `yt-dlp` (um PR só dele, de qualquer tamanho). O `uv` do Dependabot não separa dependência de produção e de dev, então o Python fica num grupo só.
  - npm: `npm-prod` e `npm-dev` (minor e patch de cada tipo).
  - Actions: `actions` (todas juntas, inclusive versão maior; a CI roda os workflows de PR com elas).
  - **Versão maior** de pacote Python ou npm vem num PR só dela, fora dos grupos, para ser lida com calma.
- **Títulos** em Conventional Commits: `chore(deps): …` (produção, Python e Actions) e `chore(deps-dev): …` (npm de dev). Passam no check `pr-title` e não geram release sozinhos: entram na próxima release que tiver `feat` ou `fix`. No `uv` o escopo vai fixo no prefixo (`chore(deps)`), sem `include: scope`: o Dependabot trata os grupos `api` e `dev` do pyproject como dependências de dev e daria `chore(deps-dev)` até para o FastAPI.
- **Python só no lock** (`versioning-strategy: lockfile-only`): o PR sobe o `uv.lock` e deixa o piso `>=` do `pyproject.toml` como escrevemos. A estratégia padrão do `uv` reescreve o piso de cada pacote para a versão nova.
- **Espera de 5 dias** (`cooldown`) antes de propor uma versão nova, para não pegar uma versão publicada por engano ou comprometida no primeiro dia. O yt-dlp fica fora da espera.
- **Ignorados** (fixados de propósito):
  - `torch` e `audio-separator` (grupo `pipeline`, cu126; [ADR 0031](0031-motor-de-separacao-roformer.md)): sobem à mão, validados na GPU do PC;
  - `typescript` além do patch (`~6.0`: o typescript-eslint 8 aceita `<6.1`; [F0](../plan/F0-fundacao.md));
  - versão maior de `react`, `react-dom`, `@types/react` e `@types/react-dom` (React 18, [ADR 0005](0005-frontend-stack.md)) e de `@types/node` (Node 22);
  - `signalsmith-stretch` (versão exata, [ADR 0035](0035-esticador-signalsmith.md)): muda o som e só sobe com teste de ouvido;
  - versão maior do `react-router` (a 8 exige React 19, ver acima) e do `msw` (a 3 muda a API e o comportamento de dois testes; migração feita de propósito);
  - `jsdom` a partir do 31.3 (preso em `~31.2`): o Vitest 5.1 lê os bytes do `Blob` por dentro do jsdom, o 31.3 mudou esses arquivos de lugar e o teste que envia a capa quebra. Volta a subir quando o Vitest aceitar o 31.3.
- **Sem auto-merge.** A CI verde continua sendo o portão, e o merge é sempre à mão (squash, como todo PR).

## Alternativas descartadas
- **Renovate.** Mais flexível (prefixo por pacote, agenda por grupo), mas exige instalar o app e manter mais configuração. O Dependabot cobre o que a issue pede.
- **`fix(deps)` e agenda mais frequente para o yt-dlp.** O Dependabot não aceita duas configurações para o mesmo ecossistema e pasta, e o prefixo e a agenda valem para a configuração inteira. Também não é mais necessário: desde a [ADR 0016](0016-atualizar-yt-dlp.md), o PC atualiza o yt-dlp todo dia sozinho, e o `uv.lock` é só o piso de cada release. Se um yt-dlp precisar sair numa release própria, troque o título do PR para `fix(deps): …` antes do merge.
- **Workflow agendado que roda `uv lock --upgrade` e abre o PR.** O PR aberto com `GITHUB_TOKEN` não dispara a CI (o mesmo problema da [ADR 0032](0032-pr-de-release-reaproveita-ci-da-main.md)).

## Fora do Dependabot
As ferramentas baixadas pelo instalador têm versão e SHA256 fixados no código e sobem à mão, como está em [desenvolvimento.md](../desenvolvimento.md#dependências-fora-do-dependabot): uv, FFmpeg e Deno (`deploy/StemmaDeploy.Tools.ps1`), WinSW (`deploy/StemmaDeploy.Service.ps1`) e o MSI do Tailscale (`deploy/StemmaDeploy.Network.ps1`). O Python continua 3.12 ([ADR 0008](0008-python-e-deps.md)).

## Consequências
- Toda segunda podem chegar até 5 PRs de grupo (`python`, `yt-dlp`, `npm-prod`, `npm-dev`, `actions`), mais um por versão maior (no máximo 5 abertos por ecossistema, o padrão do Dependabot).
- Os PRs do Dependabot rodam a CI sem os secrets do repositório; o "Notificar OpenBot" pula o envio quando eles faltam.
- Um PR de Actions que mexe numa action usada só no `release.yml` (como o release-please) não é testado antes do merge; a próxima release é o teste.
- O Dependabot só valida o `dependabot.yml` depois que ele chega na `main`: um erro aparece em *Insights → Dependency graph → Dependabot*.
