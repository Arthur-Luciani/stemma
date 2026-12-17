# Desenvolvimento

Como rodar o Stemma em dev. Arquitetura, regras e todos os comandos (teste, lint, release) estão no [CLAUDE.md](../CLAUDE.md).

## Rodar em dev

Pré-requisitos: [uv](https://docs.astral.sh/uv/), Node 22.12+ e FFmpeg no PATH. No Windows:

```powershell
copy .env.example .env      # opcional; tudo tem padrão
powershell -ExecutionPolicy Bypass -File scripts/dev.ps1
```

Sobe o backend em `http://127.0.0.1:8010` e o frontend em `http://127.0.0.1:5183`. Para abrir no celular via Tailscale:

```powershell
tailscale serve --bg --https=5183 http://127.0.0.1:5183
```

Para separar áudio de verdade (GPU NVIDIA): `cd backend; uv sync --all-groups`. Comandos de teste e lint estão no [CLAUDE.md](../CLAUDE.md#comandos).

## Teste ponta a ponta (E2E)

O Playwright sobe o app de verdade (FastAPI servindo o `frontend/dist`, banco e storage numa pasta temporária, porta 8011) com o pipeline falso, e roda dois fluxos no Chromium, em tela de PC (1440×900) e de celular (Pixel 7): o caminho feliz (adicionar, separar, abrir o mixer, tocar, silenciar a voz, exportar e baixar, loop de um trecho) e a falha (`[falha]` no título, tentar de novo, descartar). Não usa rede: a busca é falsa e fontes externas são bloqueadas. Os testes ficam em `frontend/e2e/` (`*.e2e.ts`, fora do Vitest).

```bash
cd frontend
npx playwright install chromium   # uma vez por máquina
npm run e2e                       # build + os dois projetos (desktop e celular)
npm run e2e -- --project=celular  # só um projeto
npm run e2e:ui                    # modo interativo para depurar
npx playwright show-report        # relatório da última execução (traces das falhas)
```

Precisa do backend sincronizado (`uv sync`) e do FFmpeg no PATH. O servidor roda com `uv run --no-sync`, então não mexe no grupo `pipeline` de quem tem a GPU. No CI o job `e2e` roda só em PR que mexe em `backend/` ou `frontend/` (e sempre na `main`), usa o Chrome que já vem no runner e sobe o relatório como artefato quando falha. Ainda não é check obrigatório (#38).

## Dependências

O Dependabot abre PRs agrupados toda segunda (Python, npm e Actions); a CI verde é o portão e o merge é à mão. O que ele atualiza, o que ignora e por quê está na [ADR 0036](decisions/0036-atualizacao-de-dependencias.md).

### Dependências fora do Dependabot

Sobem à mão, num PR próprio (`chore(deps): …`, ou `fix(deps): …` para sair numa release):

- **uv, FFmpeg e Deno** do instalador: `$script:Tools` em `deploy/StemmaDeploy.Tools.ps1`. Troque `Version`, `Url` e `Sha256` juntos; o hash é o do arquivo baixado (`Get-FileHash <zip> -Algorithm SHA256` ou `sha256sum`). Na instalação seguinte, o `Install-StemmaTool` vê que a marca `.stemma-tool` não bate e reinstala.
- **WinSW**: `$script:WinSWUrl` e `$script:WinSWSha256` em `deploy/StemmaDeploy.Service.ps1` (e o texto "Baixando o WinSW …").
- **Tailscale**: `$script:TailscaleMsiUrl` e `$script:TailscaleMsiSha256` em `deploy/StemmaDeploy.Network.ps1`.
- **torch e audio-separator** (grupo `pipeline`, [ADR 0031](decisions/0031-motor-de-separacao-roformer.md)): mude a versão no `backend/pyproject.toml`, rode `uv lock` e valide uma separação real na GPU do PC antes do merge.
- **TypeScript além de 6.0.x, React 19, `@types/node` maior e `signalsmith-stretch`**: cada um é uma migração, não uma atualização semanal.

Mudanças em `deploy/` disparam o job `installer` da CI (Pester e build do instalador no Windows).

## Documentação

- [CLAUDE.md](../CLAUDE.md): arquitetura, regras e comandos
- [docs/plan](plan/README.md): plano e status das fases
- [docs/design](design/README.md): marca, tokens e telas
- [docs/decisions](decisions): decisões de arquitetura
- [docs/operacao.md](operacao.md): instalar, atualizar e operar em produção
- [docs/SESSION_PROMPT.md](SESSION_PROMPT.md): prompt padrão para sessões do Claude Code
- [docs/issues.md](issues.md): como abrir e ler issues

## Prints do README

Os prints em `docs/assets/` foram tirados do app em dev com o Chrome headless: desktop a 1440×900 e celular a 390×844 com escala 2 e emulação de toque.
