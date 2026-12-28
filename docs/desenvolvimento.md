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
- **`jsdom` 31.3 em diante**: espera o Vitest aceitar (ADR 0036).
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

## Prints do README e do site

As imagens em `docs/assets/` (README e GitHub Pages) saem de uma **biblioteca de demonstração** versionada em `docs/demo/biblioteca.json`: as 8 músicas com metadados, capas, ondas, batidas, trechos, mixagens, um repertório e os resultados de uma busca. O áudio não vai para o repositório (direito autoral): a carga grava silêncio no lugar dos stems, e as ondas vêm do arquivo.

- **Carga inicial:** `uv run python -m app.cli demo-seed --fixture ../docs/demo/biblioteca.json` num banco vazio (recusa se já houver músicas). Com `STEMMA_FAKE_PIPELINE=1` e `DEMO_FIXTURE` apontando para o arquivo, a busca do Adicionar devolve os resultados da demo.
- **Gerar as imagens:** no GitHub, Actions → **Prints** → Run workflow numa branch que não seja a `main`. O workflow tira os prints (celular a 412×915, um Android grande, com escala 2, desktop a 1440×900, relógio fixo no `now` da demo) e commita na branch as imagens que mudaram. Se a branch já tem PR, o CI do commit do robô pede aprovação (Approve and run no PR); outro commit seu também dispara o CI. Num PR que mexe na demo ou no roteiro, ele roda sozinho só para conferir o roteiro e deixa as imagens no artefato `prints`, sem commit. Localmente, `cd frontend && npm run prints` faz o mesmo (precisa do Chrome do Playwright e do ffmpeg).
- **Trocar as músicas:** no PC com a biblioteca de verdade, `uv run python -m app.cli demo-export --out ../docs/demo/biblioteca.json --codes ST-001,ST-002,...` grava metadados, capas, ondas, trechos, mixagens e repertórios das músicas escolhidas (sem áudio e mantendo o bloco `search`). Confira o arquivo antes de commitar: ele vai público.
- **Roteiro:** `frontend/e2e/prints/readme.prints.ts` (configuração em `frontend/playwright.prints.config.ts`, porta 8012). Tela nova no README = um passo novo ali.
- **Site:** o workflow do Pages copia `docs/assets/*.png` para `site/assets/` na publicação, então as imagens não ficam duplicadas no repositório.
