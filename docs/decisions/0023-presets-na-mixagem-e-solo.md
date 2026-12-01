# 0023: Presets "Na Mixagem", Original fixo, solo salvo e mini-barras

- **Status:** aceita (2026-12-01)
- Issue [#76](https://github.com/Arthur-Luciani/stemma/issues/76), item 4 da [F7](../plan/F7-impresso.md), depois da #74, da #73 e da #75. Desenho: painel Impresso, "Gerenciar presets" (Telas) e o painel Presets no lugar da coluna Trechos (PC); porquês em [`exploracao-identidade.md`](../design/exploracao-identidade.md), seção "Sessão 2".
- **Substitui a [0019](0019-marca-dos-presets.md)** (ícone e cor).
- **Muda a [0018](0018-presets-editaveis.md)** nos pontos abaixo: solo, visibilidade, ordem, nome e gerenciador. O resto da 0018 continua valendo: presets globais, match derivado do mix, `exports.preset` como snapshot do nome.

## Contexto

A 0018 deixava escolher quais presets aparecem no seletor com "Mostrar no seletor" (`visible`, um conjunto de qualquer tamanho) e reordenar com Subir/Descer. A #74 e a #75 usaram os 3 primeiros visíveis como as teclas do mixer A e da Mixagem, como provisório.

O painel desenha outra coisa:
- **Na Mixagem** são 3 lugares: o **Original**, que é sempre o 1º e não muda, e mais **2 escolhidos**;
- o resto fica em **Outros**;
- criar e editar acontecem numa tela com as 4 faixas, **inclusive o S**;
- cada preset é reconhecido pelas **mini-barras** do volume dos 4 stems, sem ícone nem cor.

O solo não era salvo: aplicar um preset limpava o solo. Por isso não dava para guardar um "Só o baixo" que use o S.

## Decisão

### Banco (migration 0009)
- **`mix_presets.mixing_slot`** (inteiro, único, anulável):
  - `0` = o Original;
  - `1` e `2` = os escolhidos "Na Mixagem", na ordem;
  - nulo = Outros.

  Uma coluna só, em vez de reaproveitar `visible` + `position`. Assim o banco garante que não há dois no mesmo lugar, e o Original não depende do nome (renomeado, ele continua sendo o Original).
- **Solo salvo**: `stems` passa a ser `{stem: {volume, pan, mute, solo}}`. A migration grava `solo: false` em todo preset.
- **Original**: o 1º preset (por `position`) com os 4 stems em 100%, centro e sem mute, mesmo que tenha sido renomeado. Se não houver nenhum neutro, a migration cria um "Original" no fim (ou "Original (100%)", "Original (100%) 2"…, se o nome estiver tomado por um preset editado).
- **Lugares 1 e 2**: os 2 primeiros presets com "Mostrar no seletor" (por `position`) que não são o Original. Assim, o que o usuário via nas teclas até aqui continua quase igual.
- Saem **`visible`**, **`icon`** e **`color`** (drop). Nenhum nome muda: a coluna continua com 40 letras.
- **Downgrade**:
  - recria `visible` (ligado só para quem estava na Mixagem: o seletor antigo mostra os mesmos 3) e `icon`/`color` com a marca de fábrica da 0006;
  - tira o `solo` do JSON e apaga `mixing_slot`.

  Um Original criado pela 0009 fica como preset comum.

### API
- `PresetOut` = `{id, name, position, mixing_slot, stems}`, e `PresetStem` ganha `solo` (padrão `false`).
- `PresetCreate` = `{name, stems}`; `PresetUpdate` = `{name?, stems?}`.
- **Nome com até 24 letras ao criar ou editar** (`MAX_PRESET_NAME`). Os nomes antigos de até 40 ficam no banco (`MAX_PRESET_NAME_STORED`) e só precisam encolher quando o preset é editado. O snapshot em `exports.preset` continua aceitando 40.
- **`PUT /api/presets/mixing`** `{ids}` (até 2, na ordem) escolhe os lugares 1 e 2 e devolve a lista. Repetido dá 422 (`preset_mixing_invalid`); o Original na lista dá 409; id desconhecido dá 404.
- **O Original não se edita nem se exclui**: 409 `preset_original_fixed`.
- Excluir um preset da Mixagem libera o lugar (o que ficou sobe para o 1).
- **`PUT /api/presets/order` sai.** Os Outros ficam na ordem de criação (`position`), sem Subir/Descer.
- `GET /api/presets` devolve o Original, os 2 da Mixagem e os Outros, nessa ordem. Ela é também o desempate do match.

### Match e aplicar
- **Aplicar restaura o solo salvo** (e limpa o solo que o preset não tem).
- **O solo entra no `matchPreset`, exato**: mexer no S vira Personalizado. Mixes antigos com algum S ligado passam a aparecer como Personalizado; o mix salvo não muda.

### Identidade: mini-barras
- Cada preset aparece com um quadrado de papel com borda de tinta e **4 mini-barras** nas cores dos stems (`PresetBars`).
- A altura é o volume que se ouve: um stem mudo, ou calado pelo solo de outro, vira um traço no pé.
- O nome continua sendo o rótulo acessível.
- Valem em todos os seletores: as teclas do mixer A e da Mixagem, a gaveta Todos, as pílulas e o "Mais" do 1g e do PC, e as listas do gerenciador.
- Saem `PresetIcon`, `PresetColor`, os tokens `--preset-red/yellow/gray`, `PresetMark` e o seletor de ícone e cor.

- **Enquanto o editor do PC está aberto, o mix da música não é salvo** (`hold` no `useMixer`): o rascunho nas faixas nunca vira o mix salvo, nem se a aba fechar. Ao sair, o mix volta ao de antes (Cancelar) ou fica com o preset (Salvar), e aí é salvo.

### Telas
- **Teclas e seletores**:
  - o mixer A e a Mixagem mostram o Na Mixagem (Original + 2; lugar vazio tracejado);
  - a gaveta Todos separa Na Mixagem e Outros;
  - o 1g e o PC, até a #84 e a #85, mostram o Na Mixagem nas pílulas e os Outros no "Mais · N". Um preset ativo fora das pílulas aparece em texto ("Ativo: …").
- **Celular**:
  - `?view=presets` é a lista;
  - `?view=presets&preset=<id|novo|atual>` é o editor;
  - substituem o `?painel=presets` (gerenciador em modal) e o `?salvar=1` (diálogo).

  O **Novo preset** nasce do Original (100%, centro, sem M nem S); o **Salvar preset** da Mixagem (`atual`) nasce do mix que está tocando.

  O editor toca a música aberta com o rascunho aplicado (o "Ouvir" é play/pause) e devolve o mix do mixer ao sair, sem mexer no mix salvo.

  O back do Android volta do editor para a lista (ou para a Mixagem, se o editor abriu direto) e da lista para a Mixagem.
- **PC**: `?painel=presets` troca a coluna Trechos pelo painel Presets (‹ Trechos volta). Ao criar ou editar (`&preset=…`):
  - as **próprias faixas do mixer são o editor**: recebem o preset (ou o Original, num novo);
  - o painel pede só o nome e mostra o resumo das faixas;
  - Salvar grava o mix que está nas faixas;
  - Cancelar (ou sair) devolve o mix de antes.

  O "Salvar preset" e o Gerenciar do "Mais" abrem esse painel.
- Saem o gerenciador antigo (Mostrar no seletor, ⋯ com Atualizar/Subir/Descer, diálogos de confirmação) e o `SavePresetDialog`. Excluir pede confirmação **na própria linha**.

## Consequências
- A ordem dos Outros não se escolhe mais; quem quer um preset à mão põe ele na Mixagem.
- Editar um preset no PC muda o mix da música enquanto o painel está aberto (as faixas são o editor). Cancelar devolve o mix de antes, e o mix salvo acompanha.
- Um nome antigo com mais de 24 letras aparece inteiro (em até 2 linhas), mas não se salva sem encurtar.
- *Mudado na #84 (2026-12-01):* o 1g e as pílulas saíram. Deitado, as teclas e a gaveta Todos são as de em pé; só o PC continua com as pílulas e o "Mais · N" até a #85.
