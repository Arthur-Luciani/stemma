# CLAUDE.md

Guia para o Claude Code (e humanos) trabalhando neste repositório. Leia inteiro no início de cada sessão.

## O que é

**Stemma**: app pessoal, single-user, que baixa uma música (busca ou link do YouTube via yt-dlp), separa em 4 stems com o BS-RoFormer SW via audio-separator (voz, bateria, baixo, outros; [ADR 0031](docs/decisions/0031-motor-de-separacao-roformer.md)) e oferece um mixer por stem (volume, pan, mute, solo, loop A–B, presets) e export do mixdown. Roda como serviço no PC Windows com GPU NVIDIA e é usado no desktop e no celular via Tailscale (HTTPS + PWA).

Nasceu como reescrita do `music-analyzer` (v1), aposentada no corte (F6). O inspetor de bateria e o catálogo MIDI da v1 **não** existem aqui ([ADR 0001](docs/decisions/0001-repo-novo-e-escopo.md)).

## Onde está cada coisa

| O quê | Onde |
|---|---|
| Plano e status das fases | `docs/plan/README.md` (comece por aqui) |
| Fase atual: escopo, checklist, critério de pronto, handoff | `docs/plan/F*.md` |
| Decisões de arquitetura (e o porquê) | `docs/decisions/` (ADRs) |
| Design: tokens, componentes, telas | `docs/design/README.md` |
| **Projeto de design (fonte da verdade visual)** | Painel da direção **Impresso** (Design artifact): https://claude.ai/artifact/LepaQsZL2pTcuJckKy14u1 — páginas `Telas · Impresso` (celular, em pé e deitado), `PC · Impresso` e `Movimento`; decisões e porquês em `docs/design/exploracao-identidade.md` |
| Prática de rudimentos: navegação em abas, engine, contratos e protótipo | [ADR 0038](docs/decisions/0038-abas-musicas-partituras-pratica.md) + [ADR 0039](docs/decisions/0039-engine-de-pratica.md); contratos e módulos (celular, PC e bateria): [ADR 0040](docs/decisions/0040-contratos-da-pratica.md); protótipo da Prática (fonte da verdade visual): https://claude.ai/artifact/R1PwW9gst5penk7xRNyYvL; épicos #288 e #335 |
| Histórico: de onde veio cada lógica da v1 | `docs/reference-v1.md` (só consulta; a v1 foi aposentada) |
| Prompt padrão das sessões | `docs/SESSION_PROMPT.md` |
| Abrir e ler issues (tipos, labels, templates) | `docs/issues.md` + `.github/ISSUE_TEMPLATE/` |
| Instalar (instalador `.exe`), atualizar, parar, rollback, logs (produção) | `docs/operacao.md` |
| Dependências: Dependabot semanal e o que sobe à mão | [ADR 0036](docs/decisions/0036-atualizacao-de-dependencias.md) + `docs/desenvolvimento.md` |
| Demo e prints do README/site (`docs/demo/biblioteca.json`, workflow Prints) | [ADR 0037](docs/decisions/0037-biblioteca-de-demonstracao.md) + `docs/desenvolvimento.md` |

## Arquitetura

```
backend/   FastAPI + SQLAlchemy 2 + Alembic (SQLite) — Python 3.12, deps via uv
  app/api/        routers finos (sem lógica de negócio), deps.py com Depends
  app/services/   regras de negócio (sessions, identity, mix, exports, events)
  app/pipeline/   JobRunner (fila persistente) + download/separate/audio (subprocess)
  app/db/         models ORM, engine/sessão
  app/schemas/    Pydantic da API (separado do ORM)
  app/domain/     enums, erros de domínio, regras puras
frontend/  React + TypeScript + Vite
  src/api/        ÚNICO lugar com fetch/WebSocket; tipos gerados do OpenAPI
  src/features/   add, library, session, mixer (hooks + componentes da feature)
  src/ui/         componentes base do design system
  src/audio/      AudioEngine (fora do React)
deploy/    WinSW XML, start.ps1, setup.ps1 (motor do instalador), install.ps1, update.ps1 (funções no StemmaDeploy.psm1, divididas por assunto em StemmaDeploy.<Assunto>.ps1)
installer/ Inno Setup (stemma.iss) + build.ps1 + qr.py — casca sem lógica sobre o deploy/
```

Um processo uvicorn (1 worker) serve `/api`, `/ws` e o `frontend/dist` na mesma origem, atrás de `tailscale serve`.

## Regras (não negociáveis)

**Backend**
- Rotas só validam entrada, chamam um service e serializam a saída. Nada de SQL ou regra de negócio em `api/`.
- Services não chamam outros services por atalhos privados; dependências entram por construtor/`Depends`.
- **O banco é a fonte da verdade.** Nada de cache de estado de job em memória; o EventBus só propaga eventos.
- Trabalho pesado (yt-dlp, separação de stems, ffmpeg) só dentro de `pipeline/`, sempre via subprocess com timeout, stderr capturado e binário vindo de `config`.
- Paths no banco são **relativos** ao `STORAGE_ROOT`; resolva com o helper único que também valida contenção.
- Erros: levante `AppError(code, message, status)`; a API responde sempre `{"error": {"code", "message"}}`. Mensagens ao usuário em PT-BR.
- Datas com timezone (`datetime.now(UTC)`). Logging via `logging`, nunca `print`.
- Toda mudança de schema = migration Alembic. Testes de persistência sobem o banco via `alembic upgrade head`, não `create_all`.
- Constantes de domínio (stems, estados) definidas **uma vez** em `domain/`.

**Frontend**
- `fetch`/`WebSocket` só em `src/api/`. Server state via TanStack Query; nada de duplicar sessão em contexts.
- Toda tela tem URL (React Router). O back do Android tem que funcionar.
- Estilo só com tokens (`var(--…)`) e CSS Modules. Sem hex solto, sem `style={{}}` exceto valores dinâmicos (ex.: posição do playhead).
- Áudio só pelo `AudioEngine`; React não roda nada a 60 fps. O engine é do `player` do app ([ADR 0017](docs/decisions/0017-player-global.md)): o mixer só se conecta a ele, e o `AudioContext` é fechado ao fechar a barrinha ou trocar de música (nunca no unmount do mixer).
- Mobile-first; alvos de toque ≥ 44px; nada depende de hover.
- UI em português do Brasil com acentuação correta; sem CAIXA ALTA em botões.

**Idioma**
- Código em inglês (nomes, chaves de JSON, códigos da API); textos da tela, comentários e documentação em português. O glossário da Prática fica na [ADR 0039](docs/decisions/0039-engine-de-pratica.md).

**Processo**
- Uma branch por tarefa, PR com squash merge, título em Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, `refactor:`, `test:`).
- CI verde é obrigatório. Não desabilite regra de lint para passar; corrija.
- Antes de mudanças transversais (que tocam muitos arquivos), **liste tudo o que será afetado e só depois implemente** num passo consistente.
- Ao terminar uma fase, atualize o checklist e a seção **Handoff** do arquivo da fase e a tabela de status em `docs/plan/README.md`.
- Handoff, tabela de status e pegadinhas entram **no PR da fase ou do item, antes de pedir o merge**, já com o status "mergeado" (checklist com o número do PR e a tabela de `docs/plan/README.md`): o squash merge torna isso verdade, e cada entrega é um merge só. Avise quando o último commit estiver no PR e o CI estiver verde.
- Só o que não dá para saber antes do merge (uma pegadinha achada depois, o release) vira **na hora** um PR `docs:` à parte, antes de começar a fase ou o item seguinte. Nada fica anotado para depois.
- Decisão de arquitetura nova ou mudada → ADR em `docs/decisions/`.
- Issues seguem `docs/issues.md`: abrir pelo template do tipo; antes de implementar uma, ler corpo **e** comentários e resolver o "Em aberto" com o usuário; o PR leva `Closes #N`.

## Comandos

```bash
# tudo junto (Windows): backend :8010 (--reload) + Vite :5183 com proxy de /api, /ws e /health
powershell -ExecutionPolicy Bypass -File scripts/dev.ps1   # -SkipInstall pula uv sync/npm ci

# backend (Python 3.12 fixado em backend/.python-version; o uv instala se faltar)
cd backend
uv sync --group api --group dev          # o que o CI usa
uv sync --all-groups                     # + torch cu126/audio-separator (só no PC com GPU)
uv run pytest
uv run ruff check . && uv run ruff format --check . && uv run mypy app
uv run alembic upgrade head             # cria/atualiza o banco (o dev.ps1 já roda)
uv run alembic revision --autogenerate -m "descrição"   # após mudar app/db/models.py
uv run uvicorn app.main:app --reload --port 8010
uv run python -m app.cli cleanup --dry-run   # órfãos parados há 60+ min + exports/backups além de EXPORTS_KEEP/BACKUPS_KEEP (sem --dry-run apaga)
uv run python -m app.cli prune-backups --dry-run   # só os backups do banco além de BACKUPS_KEEP
uv run python -m app.cli fetch-model   # baixa o modelo de separação para SEPARATION_MODELS_DIR e confere o SHA256 (grupo pipeline)
uv run python -m app.cli demo-seed --fixture ../docs/demo/biblioteca.json   # carga da demo num banco vazio (sem áudio)
uv run python -m app.cli demo-export --out ../docs/demo/biblioteca.json --codes ST-001,ST-002   # troca as músicas da demo a partir da biblioteca real
uv run python -m app.cli practice-recheck --db <stemma.db>   # refaz a conta das tentativas da Prática com as regras de agora; só lê o banco

# frontend (Node >= 22.12)
cd frontend && npm ci
npm run dev          # http://127.0.0.1:5183
npm run lint && npm run format:check && npm run typecheck && npm test && npm run build
npm run e2e          # Playwright ponta a ponta (build + app real com pipeline falso, porta 8011); antes: npx playwright install chromium
npm run prints       # refaz as imagens de docs/assets a partir da demo (ou Actions → Prints → Run workflow)
npm run format       # aplica Prettier
npm run gen:api      # regenera src/api/openapi.json + schema.d.ts (após mudar rotas/schemas; precisa do uv)
npm run gen:icons    # regenera os ícones do PWA em public/ (só se a marca mudar)

# deploy (produção no PC; detalhes em docs/operacao.md): instalar/atualizar = Stemma-Setup-vX.Y.Z.exe da Release
powershell -ExecutionPolicy Bypass -File C:\stemma\current\deploy\update.ps1 -Rollback   # ou -YtDlpOnly (administrador)
Invoke-Pester deploy/tests   # testes dos scripts (Pester 5, no Windows PowerShell 5.1)
bash scripts/package.sh v1.2.3 build                                    # zip da release (precisa do frontend/dist)
powershell -File installer\build.ps1 -ZipPath build\stemma-v1.2.3.zip   # instalador (Inno Setup 6.3+: winget install JRSoftware.InnoSetup)
```

Cuidados:
- `uv sync` sem `--inexact` **remove** o grupo `pipeline` se ele estiver instalado; para manter torch/audio-separator use `uv sync --all-groups` ou `--inexact`.
- Mudou rota ou schema da API → `npm run gen:api` e commite os dois arquivos gerados; o CI acusa drift.
- Scripts `.ps1`/`.psm1` e o `installer/stemma.iss` são salvos com **BOM** (o Windows PowerShell 5.1 lê sem BOM como ANSI e estraga os acentos); o Pester confere.
- Versão do app: `backend/pyproject.toml` e `frontend/package.json` são atualizados **só** pelo release-please (PR de release). Não edite à mão.

## Ambiente

- Windows 11, GPU NVIDIA (CUDA, torch cu126; driver ≥ 528.33), FFmpeg via winget.
- Dados fora do repo: `STORAGE_ROOT` (padrão de produção `D:\stemma-data`).
- CI (GitHub Actions, runners Linux gratuitos) **nunca** instala o grupo `pipeline` (torch/audio-separator). O processo filho da separação é testado com um `audio_separator` e um `torch` falsos (`backend/tests/separator_fakes.py`).
