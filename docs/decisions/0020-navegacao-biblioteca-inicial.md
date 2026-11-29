# 0020: Navegação: Biblioteca como tela inicial, Adicionar como ação

- **Status:** aceita (2026-11-29)
- Substitui a navegação de 3 destinos (Descobrir · Biblioteca · Mixer) do design da F3/F4. Muda um item da [0011](0011-frontend-dados-ao-vivo-e-url.md): a busca do Descobrir empilhava `?q=`. Mexe na pilha do celular da [0017](0017-player-global.md).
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
| `/sessions` | redireciona para `/` com a mesma query (links e favoritos antigos) |
| `/sessions/:id`, `/sessions/:id/mix` | não mudam |

O `start_url` do PWA continua `/`, e agora abre na Biblioteca. O código do Adicionar fica em `features/add`.

### Histórico (back do Android)
- **A busca do Adicionar troca a entrada** (`replace`), em vez de empilhar. Assim, de `/add`, o back sempre volta para a Biblioteca, por mais buscas que se tenha feito. O `?pick=` continua empilhando no celular (0011), e o back fecha o sheet.
- **O "‹" do Adicionar** volta no histórico quando a entrada anterior é do app. Aberto direto (link ou PWA), ele troca a entrada por `/` (`useGoBack`). O "‹" e o back fazem a mesma coisa, e a Biblioteca não fica duas vezes no histórico.
- **Separar abre a tela da música** (`/sessions/:id`) no lugar do Adicionar: primeiro fecha o pick (o pop que o `useUrlParam` empilhou) e depois troca o `/add` pela música. O histórico fica Biblioteca → música. O toast "entrou na fila" perde o "Acompanhar", porque a tela já está aberta. O rascunho mantido (falha no `process`) continua no Adicionar, com "Continuar" no toast.

### Celular: sem bottom nav, linha de pé
- **No pé da tela fica uma linha fixa**: a pílula de processamento ocupa o resto da linha, e **Adicionar** (tinta cheia, moldura deslocada, 56px) fica à direita. O Adicionar só aparece na Biblioteca, porque é a ação da tela inicial. Nas outras telas, a linha só tem a pílula. Vazia, ela some.
- **A barrinha (0017) fica acima da linha.** Empilhamento: safe area → 12 → linha (56) → 8 → barrinha (64) → toast. Isso vem do `--foot-offset` do `AppLayout`, que a barrinha e os toasts leem. A pílula não sobe mais pelo `--player-offset`.
- **Deitado**, linha e barrinha ficam à direita, com até 420px.
- **O mixer continua em tela cheia**, sem a linha.
- **Os avisos do topo** (versão nova, yt-dlp) ficam só na Biblioteca.

### PC: topbar sem abas
Logo (vai para `/`) e, à direita: aviso de versão nova, Sobre, yt-dlp, Abrir no celular e **+ Adicionar** (com moldura). O `/add` no PC continua uma página. O painel de duas colunas sobre a Biblioteca escurecida é da #85.

### Ponte entre Biblioteca e Adicionar
- **Busca sem resultado** na Biblioteca oferece "Buscar "q" no YouTube" (`/add?q=`).
- **Colar um link** na busca da Biblioteca vai direto para `/add?q=<link>`, e o Adicionar já escolhe o vídeo.

### Uma tela por música (direção; implementação na #92)
A tela da música e o mixer viram uma tela só. Enquanto processa, ela mostra o esqueleto do mixer; ao terminar, vira o mixer no mesmo lugar. Esta ADR só registra a direção. A #92 escolhe a URL (`/sessions/:id` ou `/mix`, com redirect da outra) e implementa depois do mixer simples da #74, porque o esqueleto é o próprio mixer simples.

## Consequências
- Sai o `lastSession` (localStorage `stemma.lastSession`). A chave antiga fica órfã no aparelho; não faz mal.
- O token `--bottomnav-height` sai e entram `--foot-row-height` e `--foot-gap`. O `--z-nav` fica só para a topbar.
- O `ToastProvider` passa para dentro da casca do `AppLayout`, para herdar os offsets da linha e da barrinha.
- "Continuar de onde parou" sai: a Biblioteca, que já ordena por mais recentes, é a tela inicial.
- A animação de subir e descer do Adicionar e a porta são da #68. A barra lateral e o Adicionar em painel no PC são da #85.
