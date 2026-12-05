# 0029: Repertórios: lista ordenada de músicas, salva de uma vez

- **Status:** aceita (2026-12-05); implementada na issue [#77](https://github.com/Arthur-Luciani/stemma/issues/77).

## Contexto

O usuário ensaia para shows e quer agrupar músicas da biblioteca numa ordem (o "repertório" ou setlist), filtrar a Biblioteca por ele e ver a ordem do show. A biblioteca pode chegar a milhares de músicas (o painel prevê 5000), e o app é single-user.

## Decisão

**Modelo.** Duas tabelas (migration `0012_repertorios`):

- `setlists`: `id`, `name` (até 40), `created_at`, `updated_at`.
- `setlist_items`: chave `(setlist_id, session_id)`, `position` inteiro, as duas FKs com `ON DELETE CASCADE` e índice em `session_id`.

A chave composta garante **no máximo uma vez por repertório**. Excluir a música tira ela de todos os repertórios. Excluir o repertório não toca nas músicas. **Qualquer música entra**, em qualquer estado (rascunho, na fila, com falha): o repertório é sobre o show, não sobre o processamento.

**Ordem do show.** `position` é só a ordem relativa. O servidor regrava 0..N-1 a cada salvamento, então não há buracos nem posições fracionárias. `GET /api/sessions?setlist=<id>` filtra (as contagens por estado também respeitam o filtro) e devolve `show_order` (id → posição 1-based) para a coluna #. A ordenação `sort=show` só vale com repertório. Sem um, cai para "Mais recentes".

**Salvar de uma vez.** O editor não fala com o servidor enquanto o usuário arrasta, tira ou marca músicas. O **Salvar** manda `PUT /api/setlists/{id}` com `{name, session_ids}`, que troca nome e itens numa transação; `POST /api/setlists` faz o mesmo para criar. Cancelar e o back do Android só descartam. O "Adicionar a repertório" do ⋯ da música é o atalho de um toque: `PUT`/`DELETE /api/setlists/{id}/sessions/{session_id}` põe no fim ou tira, de forma idempotente.

**Regras.** Nome sem espaços nas pontas, de 1 a 40 caracteres, único sem diferenciar maiúsculas (409 `setlist_name_taken`). Até **500 músicas** por repertório (`MAX_SETLIST_ITEMS`, em `domain/setlists.py`), ids repetidos são recusados (422), e uma música inexistente dá 422 `setlist_session_missing`. Um repertório inexistente dá 404 `setlist_not_found`, inclusive no filtro da Biblioteca, que então oferece voltar para todas as músicas.

**URL.** `?rep=<id>` é o repertório na Biblioteca. `?editar=<id>`, `?editar=novo` ou `?editar=novo:<música>` abre o editor (o último já começa com a música, a partir do "Adicionar a repertório"). `&musicas=1` é o "Adicionar músicas" do celular. O back fecha um de cada vez.

Descartado:

- **Salvar a cada gesto** (como no "Adicionar a repertório"). Arrastar no celular dispararia uma escrita por linha, e cancelar não teria como desfazer.
- **Posições esparsas** (inserir entre 1 e 2 com 1.5). Com até 500 itens, regravar tudo custa nada e mantém a ordem simples.
- **Repertório como etiqueta** (uma lista de tags por música). Etiqueta não tem ordem, e a ordem é o ponto.

## Consequências

- A Biblioteca ganha um filtro a mais (Repertório ▾ no celular, a barra lateral no PC) que combina com busca, artista e estado.
- O editor guarda o estado só na memória até salvar. Fechar sem salvar perde as mudanças, de propósito.
- Testes: `backend/tests/test_setlists_api.py` (CRUD, validação, cascata, filtro com `show_order`, 5000 músicas) e `frontend/src/features/setlists/Setlists.test.tsx` (barra lateral, editor no PC e no celular, back, excluir, ⋯ da música, link velho).
