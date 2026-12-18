# 0020: Navegação: Biblioteca como tela inicial, Adicionar como ação

- **Status:** aceita (2026-11-29)
- Substitui a navegação de 3 destinos (Descobrir · Biblioteca · Mixer) do design da F3/F4. Muda um item da [0011](0011-frontend-dados-ao-vivo-e-url.md): a busca do Descobrir empilhava `?q=`. Mexe na pilha do celular da [0017](0017-player-global.md).
- **Revista pela [0038](0038-abas-musicas-partituras-pratica.md)** (2026-12-18): o app ganhou abas no pé (Músicas, Partituras e Prática). A Biblioteca continua sendo a tela inicial, como raiz de Músicas; o pé do celular passa a começar pelas abas, com a barrinha e o Adicionar acima delas.
- Issue [#67](https://github.com/Arthur-Luciani/stemma/issues/67), item 2 da [F7](../plan/F7-impresso.md). Direção visual: painel Impresso ([`exploracao-identidade.md`](../design/exploracao-identidade.md), Sessão 2).

## Contexto

O app tinha três destinos.
- **Descobrir e Biblioteca** eram duas telas de "busca + lista" que se confundiam. O Descobrir vazio repetia a Biblioteca ("Continuar de onde parou").
- **A aba Mixer** só apontava para a última sessão aberta (`lastSession`), e a barrinha de reprodução (0017) já faz isso melhor.
- **No celular**, a bottom nav ocupava 64px + safe area para três destinos, e um deles era redundante.

O painel Impresso fecha a questão: a Biblioteca é a tela inicial, e adicionar música é uma ação.

## Decisão

### Rotas
| Rota | Tela |
|---|---|
| `/` | Biblioteca (busca `?q`, filtro `?f`, ordem `?sort`, ações `?act`) |
| `/add` | Adicionar (antes Descobrir): busca no YouTube `?q`, escolha `?pick` |
| `/sobre` | Sobre o Stemma em tela cheia no celular (#83); no PC, redireciona para o diálogo `?sobre=1` |
| `/sessions` | redireciona para `/` com a mesma query (links e favoritos antigos) |
| `/sessions/:id` | a tela da música: rascunho, processando, falhou ou o mixer (desde a #92) |
| `/sessions/:id/mix` | redireciona para `/sessions/:id` com a mesma query (links, favoritos e o bundle antigo do PWA; #92) |

O `start_url` do PWA continua `/`, e agora abre na Biblioteca. O código do Adicionar fica em `features/add`.

### Histórico (back do Android)
- **A busca do Adicionar troca a entrada** (`replace`), em vez de empilhar. Assim, de `/add`, o back sempre volta para a Biblioteca, por mais buscas que se tenha feito. O `?pick=` continua empilhando no celular (0011), e o back fecha o sheet.
- **O "‹" do Adicionar** volta no histórico quando a entrada anterior é do app. Aberto direto (link ou PWA), ele troca a entrada por `/` (`useGoBack`). O "‹" e o back fazem a mesma coisa, e a Biblioteca não fica duas vezes no histórico.
- **Separar abre a tela da música** (`/sessions/:id`) no lugar do Adicionar: primeiro fecha o pick (o pop que o `useUrlParam` empilhou) e depois troca o `/add` pela música. O histórico fica Biblioteca → música. O toast "entrou na fila" perde o "Acompanhar", porque a tela já está aberta. O rascunho mantido (falha no `process`) continua no Adicionar, com "Continuar" no toast.

### Celular: sem bottom nav
> Desde a [0038](0038-abas-musicas-partituras-pratica.md), o celular tem a barra de abas no pé (64 px), fora das telas em tela cheia. O empilhamento abaixo continua, mas começa acima das abas: safe area → abas → barrinha → Adicionar → toast.

- ~~**No pé da tela fica uma linha fixa**: a pílula de processamento ocupa o resto da linha, e **Adicionar** fica à direita. A barrinha (0017) fica acima da linha.~~ Desde a #124 (itens 5 e 6b da issue [#124](https://github.com/Arthur-Luciani/stemma/issues/124)), **a barrinha (0017) fica no pé**, como num app de música, e o **Adicionar** (tinta cheia, moldura deslocada, 56px, só na Biblioteca) fica à direita e **sobe acima dela** quando há música; sem música, desce para o pé. Empilhamento: safe area → 12 → barrinha (64) → 8 → Adicionar (56) → toast. `--player-offset` (barrinha + respiro) levanta o Adicionar, e `--foot-offset` (Adicionar + respiro) é lido pelos toasts e pelo respiro da lista.
- ~~**A pílula de processamento** ao lado do Adicionar.~~ Saiu do pé: espremida entre o Adicionar e a barrinha, ela aparecia como um bloco em branco no celular (a causa exata não foi reproduzida; o componente saiu). O processamento é um **ícone de aviso no cabeçalho da Biblioteca**, ao lado do ⓘ, só quando há job: anel de progresso, selo com a quantidade (cor do estado do job em destaque) e o mesmo sheet `?jobs=1`. Fora da Biblioteca não há ícone; a tela da música acompanha a separação.
- **O ✕ da barrinha fica**: é o que solta o player (`AudioContext`) e a notificação de mídia do Android (0017).
- **Abrir a música pronta por qualquer caminho descarta o job `done` dela** (#124, 6a): a `SessionPage` chama o descarte, em silêncio, uma vez por job. Antes só o "Abrir mixer" da fila fazia isso.
- ~~**Deitado**, linha e barrinha ficam à direita, com até 420px.~~ Desde a #84, seguem a coluna em pé centralizada (ver "Celular deitado").
- **O mixer continua em tela cheia**, sem o Adicionar.
- ~~**Os avisos do topo** (versão nova, yt-dlp) ficam só na Biblioteca.~~ Desde a #83 não há faixas: o cabeçalho da Biblioteca tem o chip "vX disponível" e o ⓘ (com um ponto quando o yt-dlp está atrasado), que abrem o `/sobre`.

### PC: topbar sem abas
> Desde a [0038](0038-abas-musicas-partituras-pratica.md), o PC também tem as três seções; onde elas ficam, a #291 decide com print e registra na 0038.

Logo (vai para `/`) e, à direita: aviso de versão nova, Sobre, yt-dlp, Abrir no celular e **+ Adicionar** (com moldura). O aviso de versão nova e o Sobre abrem o diálogo do Sobre em `?sobre=1` (#83; o back fecha); o `?atualizacao=1` antigo vira `?sobre=1`. O `/add` no PC continua uma página. O painel de duas colunas sobre a Biblioteca escurecida é da #85.

### Ponte entre Biblioteca e Adicionar
- **Busca sem resultado** na Biblioteca oferece "Buscar "q" no YouTube" (`/add?q=`).
- **Colar um link** na busca da Biblioteca vai direto para `/add?q=<link>`, e o Adicionar já escolhe o vídeo.

### Uma tela por música (#92)
A tela da música e o mixer são uma tela só, em **`/sessions/:id`**. O `mixPath` saiu: a Biblioteca, a barrinha, o dock, a fila e os toasts abrem a mesma URL. O `/sessions/:id/mix` antigo redireciona com `replace` e mantém a query (`?view=`, `?export=`…).
- **Rascunho:** o formulário de identidade e Separar. Ao Separar, a mesma tela vira o esqueleto.
- **Processando:** o esqueleto do mixer simples (A) no celular em pé:
  - no visor, % (ou a posição na fila), a barra e as etapas;
  - presets e "Ir para" tracejados;
  - Cancelar no lugar do transporte.
- **Falhou:** o mesmo esqueleto com a moldura vermelha, "Falhou", o motivo, Tentar de novo e Descartar (excluir).
- **No PC**, até a #85, o cartão da #69 faz as vezes de esqueleto.
- **Pronta:** o mixer.
- **A virada** acontece no lugar, pelo `/ws`, sem navegação: o esqueleto fica em 100% até o mix carregar. Quando o engine nasce está na [0017](0017-player-global.md).
- A rota é `fullscreen` (sem o Adicionar) em todos os estados.
- **O ‹ da tela da música** usa o `useGoBack('/')`, como o do Adicionar. O ‹ e o back do Android voltam para a Biblioteca sem empilhá-la de novo.

### Trocar o vídeo (#82)
Na falha, **Escolher outro vídeo** abre `/add?q=<artista título>&troca=<id>`, empilhando: o back do Android volta para a falha.
- O Adicionar em modo troca mostra a faixa "Trocando o vídeo de …" (o ✕ tira o `troca` com `replace` e o Adicionar volta ao normal). Um `troca` de música que não está mais em Falhou é ignorado.
- A confirmação vem com o artista e o título da música; **Trocar e separar** chama `POST /api/sessions/{id}/source` em vez de criar uma sessão. A rota troca a fonte e a identidade e põe na fila num commit só (só em Falhou e sem job ativo; 409 fora disso). A capa em LED, os trechos, o mix e os exports do vídeo antigo saem (linhas e arquivos), e o histórico da sessão ganha `source_replaced`. A música continua uma só, com o mesmo código.
- Depois de trocar, o Adicionar fecha o pick e volta no histórico (`useGoBack(<música>)`): a tela da música vira o processando no lugar, e o histórico fica Biblioteca → música.

### Celular deitado (#84)
Num PWA não dá para travar a orientação por tela. Então, deitado (`LANDSCAPE_QUERY` em `ui/useMediaQuery.ts`: `(orientation: landscape) and (max-height: 599px)`), toda tela tem pelo menos que não quebrar.
- **O breakpoint não se sobrepõe ao PC** (≥ 900×600). Tablets deitados ficam no layout do PC; celulares deitados, até 599px de altura, no layout deitado. O CSS repete a mesma query.
- **Girar troca só o layout.** A URL é a mesma de em pé (`?view=trechos|mixagem|presets`, `&preset=`, `?todos=1`, `?pan=`, `?ir=todos`, `?acoes=1`, `?export=1`, `?edit=1`, `?trecho=1`), e o back do Android faz o mesmo nas duas orientações.
- **O `MixerScreen` escolhe a tela só pela `view`.** Cada tela (mixer A, Trechos, Mixagem, presets) é o mesmo componente em pé e deitado, com os hooks acima dos dois layouts. Por isso girar não perde:
  - o trecho ativo e o loop;
  - o rascunho do editor de presets;
  - a tecla de origem do Personalizado;
  - a gaveta aberta.
- **A música não para:** ela está no player global (0017).
- **Família do mixer com desenho próprio** (painel "Telas · Impresso", última linha):
  - mixer A, Trechos e Mixagem;
  - o editor de presets, com as faixas verticais da Mixagem.
- **Telas só adaptadas** (Biblioteca, Adicionar, Sobre, a música processando ou com falha, rascunho, lista de presets): a coluna em pé de 390px, centralizada e rolando, com bordas e a retícula nas laterais. A família do mixer sai da coluna marcando a raiz com `data-layout="wide"`.
- **A barrinha** (compacta, 52px) e o Adicionar seguem a coluna.
- **Toda gaveta** (`BottomSheet`) vira um painel lateral de 340px à direita, com ✕. O ⋯ do mixer vira um menu suspenso no mesmo `?acoes=1`.
- **O console antigo (1g) saiu.**

## Consequências
- Sai o `lastSession` (localStorage `stemma.lastSession`). A chave antiga fica órfã no aparelho; não faz mal.
- O token `--bottomnav-height` sai e entram `--foot-row-height` e `--foot-gap`. O `--z-nav` fica só para a topbar.
- O `ToastProvider` passa para dentro da casca do `AppLayout`, para herdar os offsets da linha e da barrinha.
- "Continuar de onde parou" sai: a Biblioteca, que já ordena por mais recentes, é a tela inicial.
- ~~A animação de subir e descer do Adicionar e a porta são da #68.~~ Vieram com a #68 ([ADR 0024](0024-movimento.md)). A barra lateral e o Adicionar em painel no PC são da #85.
