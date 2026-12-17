# 0037 — Biblioteca de demonstração e prints refeitos pelo workflow

- **Status:** aceita (2026-12-17)

## Contexto
Os prints do README e do site saíam de uma biblioteca de dev à mão, e ninguém conseguia refazê-los com as mesmas músicas: o banco e o áudio só existiam numa máquina. A ideia é rever o README e o GitHub Pages a cada duas semanas, então as imagens precisam sair do repositório, sempre iguais, sem o PC com GPU. O áudio das músicas não pode ir para um repositório público (direito autoral).

## Decisão
- **A demo é um arquivo**, `docs/demo/biblioteca.json` (`DemoFixture` em `app/schemas/demo.py`, `format: 1`): para cada música, os metadados, a capa 16×16, as ondas de cada stem (255 níveis em base64), as batidas, os trechos e a mixagem; mais os repertórios, o `now` (relógio dos prints) e os resultados de uma busca do Adicionar. **Sem áudio:** a carga grava silêncio no lugar dos stems (`write_silent_stems`), e as ondas vêm do arquivo.
- **Carga e exportação pelo CLI** (`DemoService`): `demo-seed --fixture` enche um banco vazio (recusa se houver músicas) com as músicas prontas; `demo-export --out --codes` faz o caminho inverso a partir de uma biblioteca de verdade, para trocar as músicas da demo sem copiar áudio.
- **Busca de mentira** com `STEMMA_FAKE_PIPELINE=1` e `DEMO_FIXTURE`: o `FakeSearchClient` devolve os resultados do arquivo.
- **Prints por um roteiro do Playwright** à parte do E2E (`frontend/playwright.prints.config.ts`, `e2e/prints/`, porta 8012): sobe o app com a demo, fixa o relógio e tira as telas do celular (412×915, um Android grande, com escala 2; o 390×844 de referência do design aperta a Mixagem, #282) e do PC (1440×900) em `docs/assets/`.
- **Workflow `Prints`**, fora do CI obrigatório: rodado à mão numa branch (Run workflow), commita nela as imagens que mudaram. Num PR que mexe na demo ou no roteiro, roda sozinho só para conferir o roteiro e entrega as imagens no artefato `prints`, sem commit (cada rodada muda alguns bytes, e um commit por push viraria ruído). Na branch padrão, só o artefato.
- **O site usa as mesmas imagens**: o workflow do Pages copia `docs/assets/*.png` para `site/assets/` ao publicar.

Descartado:

- **Versionar o áudio** (ou trechos dele): direito autoral, e o repositório é público.
- **Tirar os prints no CI de todo PR**: gasta minutos à toa; as telas só mudam de vez em quando.
- **Baixar o artefato e commitar à mão** como único caminho: funciona para quem tem o navegador do GitHub, mas não para uma sessão automática, e é um passo a mais a cada revisão.

## Consequências
- As ondas e as capas da demo são aproximadas (sintetizadas e redesenhadas), não as das músicas de verdade, até alguém rodar o `demo-export` no PC.
- Mudou o modelo de dados de uma música (nova coluna que aparece na tela)? O `DemoFixture`, o `DemoService` e o `docs/demo/biblioteca.json` acompanham; o `test_demo.py` acusa quando a demo e o banco divergem.
