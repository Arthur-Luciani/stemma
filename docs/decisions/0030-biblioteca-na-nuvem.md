# 0030: Biblioteca na nuvem (Google Drive): OAuth, transporte, token e sincronia

- **Status:** proposta (2026-12-07), resultado do spike da issue [#55](https://github.com/Arthur-Luciani/stemma/issues/55). Vira "aceita" quando o [roteiro de validação](#roteiro-de-validação-local-windows--google-cloud) passar no PC de referência.
- **Etapa 1 implementada** (#173): conexão pelo fluxo de dispositivo (a validação local confirmou que o Google aceita o escopo `drive.file` nele; o plano B não foi preciso), token na DPAPI, fila com a lane `cloud` e backup do banco. Ver [Implementação](#implementação).
- Complementa a [0003](0003-banco-como-verdade-e-fila.md) e a [0009](0009-workers-em-threads-e-eventos.md) (fila), a [0004](0004-pipeline-via-subprocess.md) e a [0010](0010-pipeline-de-audio.md) (pipeline e layout de arquivos), a [0014](0014-instalador-e-conta-do-sistema.md) (LocalSystem, pastas protegidas) e a [0015](0015-atualizar-pelo-app.md) (estado no banco, reinício do serviço).

## Contexto

Cada música guarda cerca de 37 MB de stems mais o original (#153, ~1 MB/min). O disco do PC só cresce, tudo mora num disco só e não há como levar a biblioteca para outro PC. A #55 decidiu, com o usuário (2026-12-05):

- só **Google Drive** na v1 (OneDrive depois, com o mesmo desenho);
- **orçamento local** padrão de **2 GB**, configurável no app;
- **excluir a música** manda a cópia remota para a **lixeira do Drive na hora**;
- OAuth com projeto do mantenedor, **sem verificação**, publicado em "In production";
- tudo **por dentro do app**: quem instala conecta a própria conta sem editar arquivo, criar credencial ou mexer no `.env`.

Ficaram para o spike: se o fluxo de dispositivo aceita `drive.file`, rclone ou cliente nativo, onde guardar o token rodando como LocalSystem e o modelo de dados da sincronia.

### Limites do spike

O spike foi feito num container Linux sem acesso à documentação do Google nem a uma conta real. O que segue é desenho e leitura de protocolo; os pontos marcados **(validar)** dependem do [roteiro local](#roteiro-de-validação-local-windows--google-cloud) e podem mudar a decisão no ponto indicado. Nenhum código de produção entra com esta ADR.

## Decisão

### 1. OAuth: fluxo de dispositivo com `drive.file`

- **Fluxo:** *OAuth 2.0 for TV and Limited-Input Devices* (RFC 8628). O app mostra o código e o link (`https://www.google.com/device`, com QR), a pessoa autoriza em qualquer aparelho (inclusive no celular que acessa o Stemma pelo Tailscale) e o backend consulta o endpoint de token até a resposta.
  - `POST https://oauth2.googleapis.com/device/code` com `client_id` e `scope`;
  - `POST https://oauth2.googleapis.com/token` com `grant_type=urn:ietf:params:oauth:grant-type:device_code`, `client_id`, `client_secret` e `device_code`, no intervalo devolvido (`interval`, tipicamente 5 s). `authorization_pending` continua, `slow_down` soma 5 s ao intervalo, `access_denied` e `expired_token` encerram;
  - a resposta traz `access_token` (1 h) e `refresh_token`.
- **Escopo único: `https://www.googleapis.com/auth/drive.file`.** A conta conectada aparece pelo `GET /drive/v3/about?fields=user(displayName,emailAddress)`, que funciona com `drive.file`; não pedimos `openid`/`email`.
  - A lista de escopos permitidos no fluxo de dispositivo inclui, para o Drive, `drive.file` e `drive.appdata` (é o que a documentação do Google lista em "Allowed scopes"). **(validar: passo 3)** Um escopo fora da lista devolve `invalid_scope` já no `device/code`, então a prova é imediata.
  - O `drive.file` é classificado pelo Google como **não sensível**. Consequência provável: sem tela de "app não verificado" e sem o teto de 100 usuários, que valem para escopos sensíveis e restritos. A decisão da #55 (seguir sem verificação) continua valendo, só fica mais folgada. **(validar: passo 4)**
  - "In production" evita a expiração do refresh token em 7 dias, que vale para apps "Testing". **(validar: passo 9)**
  - `drive.appdata` (pasta oculta do app) foi descartado: a pessoa não vê nem baixa os arquivos pelo Drive, e a cota é a mesma.
- **Credencial do app:** um cliente OAuth do tipo **"TVs and Limited Input devices"** no projeto do mantenedor. `client_id` e `client_secret` vêm como **padrão no `config.py`** (`GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`), sobrescrevíveis pelo `.env` para ensaio. Em apps instalados o Google não trata o secret como confidencial (qualquer um extrai do binário); o que protege a conta é o consentimento da pessoa e o escopo mínimo. Sem client ID configurado, a tela de nuvem mostra "indisponível nesta instalação".
- **URLs configuráveis** (`GOOGLE_OAUTH_URL`, `GOOGLE_DRIVE_API_URL`, `GOOGLE_DRIVE_UPLOAD_URL`), como o `MUSICBRAINZ_URL`: os testes sobem um Drive falso local.
- **Plano B, se `drive.file` não for aceito no fluxo de dispositivo:** cliente do tipo **"Desktop app"** com **loopback + PKCE**. O redirect é `http://127.0.0.1:<porta do Stemma>/api/cloud/oauth/callback` (o Google aceita qualquer porta no loopback para clientes desktop).
  - No PC, o navegador volta sozinho para o Stemma;
  - no celular, o redirect para `127.0.0.1` falha no aparelho, e a tela pede para **colar a URL da barra de endereço** no Stemma (o padrão do `rclone authorize` e do `gcloud --no-browser`).
  - **Redirect pelo HTTPS do Tailscale foi descartado:** o redirect URI tem de estar cadastrado no cliente OAuth, e o endereço `https://<pc>.<tailnet>.ts.net` é diferente em cada instalação. Funcionaria só para o mantenedor.

### 2. Transporte: cliente nativo da Drive API v3 (sem rclone)

| | rclone (subprocess) | Cliente nativo (`httpx`) |
|---|---|---|
| Retomada | sim (interna, perdida se o processo morre) | upload *resumable* do Drive: a URI da sessão vale ~1 semana e fica no banco, então sobrevive a restart |
| Rate limit / 429 / 5xx | sim | backoff exponencial próprio, com um único thread (concorrência 1) |
| Conferência | `--checksum` | `md5Checksum` e `size` devolvidos pelo Drive, comparados com o MD5 local |
| Token | **refresh grava o token novo em texto puro no `rclone.conf`**, o que anula a DPAPI; o contorno (config por stdin ou token só em memória a cada chamada) é frágil | o token só existe decifrado na memória do processo |
| Instalador | +~25 MB no `tools\`, versão/SHA256 no catálogo e mais uma ferramenta para atualizar | 0 MB a mais (`httpx` puro Python) |
| Manutenção | flags e saída do rclone mudam; erros chegam como texto do stderr | ~400 linhas nossas sobre uma API estável e versionada; erros estruturados (`reason`) |
| Testes no CI | binário extra no runner | Drive falso em `httpx.MockTransport` / servidor local |

**Decisão: cliente nativo.** O peso do rclone (sync de árvores, dezenas de provedores) não se paga para arquivos de 1–40 MB enviados um a um, e o token em texto puro contraria o item 3. O OneDrive depois ganha um segundo cliente com a mesma interface (`CloudStore`).

- **Onde fica:** `app/pipeline/cloud/` (`drive.py` com o cliente, `oauth.py` com o fluxo de dispositivo, `handlers.py` com os jobs). É trabalho de rede, não de CPU, então roda **in-process** na thread do worker, como a busca do yt-dlp e o MusicBrainz já rodam (exceção à regra do subprocess da [0004](0004-pipeline-via-subprocess.md), que existe para processos pesados e travados). Mesmo assim:
  - toda requisição tem timeout (`CLOUD_HTTP_TIMEOUT_S`, padrão 60 s por requisição, não por arquivo);
  - o upload vai em **pedaços de 8 MiB** (múltiplo de 256 KiB, exigido pelo Drive), e o cancelamento é checado entre pedaços (`ctx.check_cancelled()`);
  - o download grava em `.partial`, confere o MD5 e só então renomeia.
- **Dependência:** `httpx` entra no grupo `api` (hoje só existe como `httpx2` no `dev`). Escolhido no lugar do `urllib` por timeouts por fase, streaming e `MockTransport` nos testes.
- **Pedidos:** `files.create` com `uploadType=resumable` (o `PUT` de cada pedaço leva `Content-Range`; `308` = continue, com `Range` dizendo até onde chegou; para retomar, `PUT` vazio com `Content-Range: bytes */<total>`). Reenvio de uma versão nova do mesmo arquivo usa `files.update` no **mesmo id**. Lixeira com `files.update {"trashed": true}`, nunca `files.delete`.
- **Erros do Drive:**
  - transitórios (rede, timeout, 429, 5xx, 403 `rateLimitExceeded`/`userRateLimitExceeded`): o job volta para a fila com `next_attempt_at` em backoff exponencial (30 s, 1 min, 2 min… até 1 h), **sem** gastar tentativa e sem marcar falha. Internet fora = a fila espera, o app segue normal;
  - `401`/`invalid_grant` no refresh: a conta vira `needs_reauth`, **todos** os jobs de nuvem pausam, e o app mostra "Conectar de novo";
  - `403 storageQuotaExceeded`: pausa os envios (downloads continuam) e mostra "Seu Drive está cheio";
  - `404` num arquivo remoto conhecido: a linha volta a "sem cópia remota" e a reconciliação decide (reenviar ou acusar perda).
- **Limites do Drive:** 750 GB/dia de upload por usuário e cota de requisições por minuto muito acima do que um thread faz. Não há limitador próprio além do backoff. **(validar o número atual: passo 10)**

### 3. Token no Windows: DPAPI do LocalSystem, fora do banco

- **Só o refresh token é guardado**, cifrado com **DPAPI** (`CryptProtectData`/`CryptUnprotectData` do `crypt32.dll`, via `ctypes`, sem `pywin32`):
  - escopo **de usuário** (sem `CRYPTPROTECT_LOCAL_MACHINE`). Como o serviço roda como LocalSystem ([0014](0014-instalador-e-conta-do-sistema.md)), a chave é a mestra da conta SYSTEM: só processos rodando como SYSTEM decifram. Com `LOCAL_MACHINE`, qualquer processo do PC decifraria;
  - `CRYPTPROTECT_UI_FORBIDDEN` e uma entropia fixa (`b"stemma-cloud-google-v1"`), para o blob não abrir com uma chamada genérica.
- **Onde:** `<STORAGE_ROOT>\secrets\google-drive.bin`, **fora do banco**. O banco vai para a nuvem como backup; o token não pode ir junto, nem cifrado (o blob só abre neste PC, então no PC novo seria lixo, e no Drive seria um alvo à toa). O banco guarda só o estado da conexão (seção 4).
  - A pasta `secrets\` recebe uma ACL **só SYSTEM e Administradores** (o resto da pasta de dados deixa Usuários lerem, [0014](0014-instalador-e-conta-do-sistema.md)). Quem cria é o instalador (`Protect-StemmaDirectory -Private`), e o backend recusa gravar se a pasta não existir em produção. Defesa em profundidade: mesmo legível, o blob não abre fora do SYSTEM.
  - Administradores conseguem virar SYSTEM e decifrar. Aceito, como na 0014 (PC pessoal).
- **Access token** (1 h) só na memória do processo, renovado pelo refresh quando faltar menos de 5 min. Não é estado de job, é credencial efêmera; a regra "banco é a fonte da verdade" continua valendo para tudo o que é estado.
- **Interface `TokenVault`** (`save`, `load`, `clear`): `DpapiVault` no Windows; `MemoryVault` nos testes; em dev fora do Windows, só com `CLOUD_TOKEN_STORE=plain` (arquivo em texto, com aviso no log). Rodando o `dev.ps1` com a conta do usuário, a DPAPI usa a chave do usuário e funciona igual.
- **Nunca em log nem na API:** os schemas de saída não têm campo de token; o logger do `httpx`/`httpcore` fica em `WARNING`; erros do Google são registrados só com `error`/`reason`, sem corpo da requisição.
- **Desconectar:** `POST https://oauth2.googleapis.com/revoke`, apaga o blob e marca a conta como desconectada. Se a revogação falhar (sem internet), apaga localmente do mesmo jeito e avisa que a pessoa pode revogar em myaccount.google.com.
- O Google limita os refresh tokens vivos por conta e cliente (o mais antigo é invalidado além do limite). Reconectar muitas vezes só invalida tokens antigos deste mesmo app, sem efeito para o usuário.

### 4. Modelo de dados

Migrations novas (números na ordem de quem implementar):

**`cloud_accounts`** (no máximo uma linha, `id = 1`): `provider` (`google_drive`), `state` (`disconnected` | `connecting` | `connected` | `needs_reauth` | `paused`), `account_email`, `account_name`, `root_folder_id`, `install_id` (UUID desta instalação, ver seção 6), `device_code`, `user_code`, `verification_url`, `code_expires_at` (só durante o `connecting`; o `device_code` expira em minutos e é zerado ao terminar), `last_error_code`, `last_error_message`, `connected_at`, `last_backup_at`, `last_reconcile_at`.

**`app_settings`** (chave → valor JSON): `local_budget_bytes` (padrão `2 * 1024**3`), separado da conta para sobreviver a desconectar e reconectar.

**`cloud_files`**: uma linha por arquivo sincronizável.

| coluna | |
|---|---|
| `id` | PK |
| `session_id` | FK `sessions.id` **`ON DELETE SET NULL`**, índice. Nulo com `remote_id` preenchido = **órfão a mandar para a lixeira** (seção 5) |
| `kind` | `source`, `stem`, `peaks`, `cover`, `db_backup` (constantes em `domain/cloud.py`) |
| `name` | `vocals`, `drums`… para stems; vazio nos outros |
| `rel_path` | relativo ao `STORAGE_ROOT` (helper único do `Storage`) |
| `size_bytes`, `md5` | do arquivo local quando foi conferido |
| `local_state` | `present` \| `absent` |
| `remote_state` | `none` \| `uploading` \| `verified` \| `stale` (o local mudou depois do envio) \| `trashed` \| `missing` (sumiu do Drive) |
| `remote_id`, `remote_md5` | id e `md5Checksum` do Drive |
| `upload_uri`, `upload_offset` | sessão *resumable* em andamento |
| `uploaded_at`, `verified_at`, `updated_at` | |
| `last_error_code` | |

Únicos: `(session_id, kind, name)` e `remote_id`.

**`sessions`** ganha `pinned` (bool, "Manter no PC") e `last_used_at` (atualizado ao abrir o mixer e, espaçado em 60 s, ao servir `/stems/*`), que define "menos usada". **`setlists`** ganha `keep_local` (bool, "Deixar o repertório no PC").

**Onde a música está** é derivado, nunca gravado à parte:
- `local`: todos os stems e o original `present`;
- `cloud_only`: algum `absent` e todos `verified`;
- `uploading` / `downloading`: há job ativo do tipo;
- `local_only`: sem conta, ou algum `none`/`stale`.
O `SessionOut` ganha `storage` com esse valor (é o momento previsto na [0010](0010-pipeline-de-audio.md) de expor o original).

**`jobs`** (fila da [0003](0003-banco-como-verdade-e-fila.md)): `session_id` vira **nulo** para jobs sem música (backup, reconciliação, lixeira de órfãos, conexão). Entram `priority` (int) e `next_attempt_at` (o claim só pega `next_attempt_at IS NULL OR <= agora`).

### 5. Jobs e worker

- **Kinds novos** (`JobKind`): `cloud_connect` (consulta o token do fluxo de dispositivo), `cloud_upload`, `cloud_fetch`, `cloud_evict`, `cloud_trash`, `cloud_backup`, `cloud_reconcile`, `cloud_restore`.
- **Lane `cloud`**: um terceiro thread com os kinds acima, concorrência 1. É trabalho leve (rede) como o do worker `light`, mas em thread própria, porque uma fila de 500 envios na primeira sincronia não pode segurar um export de 30 s. O `gpu` (separação) fica intocado: a separação nunca espera a nuvem.
- **Prioridade dentro da lane** (`ORDER BY priority, created_at`): `cloud_connect` e `cloud_restore` (0) → `cloud_fetch` (10, alguém está esperando para tocar) → `cloud_backup` (20) → `cloud_upload` (30) → `cloud_trash` e `cloud_evict` (40) → `cloud_reconcile` (50).
- **Um job ativo por (kind, session_id)**: pôr de novo na fila o que já está na fila não duplica.
- **Fora do dock**: os jobs de nuvem recebem `dismissed_at` ao terminar, como o export ([0010](0010-pipeline-de-audio.md)). Progresso e erros aparecem na tela de armazenamento e no estado da música (evento `cloud.updated` e o `session.updated` com o `storage` novo). Só o `cloud_fetch` de uma música aberta mostra progresso no mixer.
- **Gatilhos:**
  - fim do `process` com sucesso → `cloud_upload` da sessão (original, stems, peaks, capa);
  - reprocessar → os stems viram `stale` no início, e o fim do job reenvia (`files.update` no mesmo id; o Drive guarda a revisão anterior por 30 dias, sem custo para nós);
  - excluir a música → o `ON DELETE SET NULL` deixa as linhas órfãs na mesma transação, e um `cloud_trash` vai para a fila **na hora**;
  - abrir uma música `cloud_only` → `cloud_fetch`;
  - depois de um `cloud_upload` conferido, de um `cloud_fetch` e de mudar o orçamento → `cloud_evict` (calcula e libera o que passar do orçamento);
  - `cloud_backup`: 10 min depois da última mudança no banco (sessões, mix, presets, trechos, repertórios), no máximo uma vez por hora, e uma vez por dia em todo caso;
  - `cloud_reconcile`: no startup, ao reconectar e a cada 6 h.
- **Restart**: um job de nuvem `running` no startup volta para a fila (regra da [0009](0009-workers-em-threads-e-eventos.md)), e o upload retoma do `upload_offset` pedindo ao Drive o `Range` atual.

### 6. Regras de segurança

1. **Nunca apaga do PC sem cópia remota conferida.** O `cloud_evict` só libera uma música se, **no momento da liberação**, cada arquivo dela estiver `verified`, com `remote_md5 == md5` e o `size_bytes` local batendo com o do disco. Se o tamanho mudou, recalcula o MD5; se divergir, vira `stale` e reenvia, sem liberar.
2. **Libera só stems e original.** Peaks, capas e metadados ficam sempre no PC (a Biblioteca e a onda continuam aparecendo).
3. **Nunca libera** música:
   - `pinned`, ou num repertório `keep_local`;
   - com job ativo (`process`, `export`, `cloud_*`) ou em estado não pronto;
   - usada nos últimos 30 min (`last_used_at`; `CLOUD_EVICT_GRACE_S`). É o "tocando": o player toca do servidor por Range, e o `last_used_at` é renovado enquanto ele busca stems.
   A checagem é refeita na transação que marca `absent`, e os arquivos são movidos para a lixeira local (`TRASH_DIR`) **antes** do commit e apagados depois, como o `SessionService.delete` já faz.
4. **Nunca apaga na nuvem sozinho.** Só dois caminhos mandam algo para a lixeira do Drive: excluir a música (órfãos) e descartar os backups do banco além de `CLOUD_BACKUPS_KEEP` (padrão 7). A reconciliação **acusa**, não apaga.
5. **Uma instalação por Drive.** O manifesto guarda o `install_id`. Se a reconciliação ou o backup acham outro `install_id` no manifesto, esta instalação pausa a sincronia (`paused`, "Esta biblioteca na nuvem passou para outro PC") em vez de sobrescrever. Evita dois PCs liberando arquivos um do outro.
6. **Orçamento estourado temporariamente** (abrir uma música só na nuvem com o PC cheio) é permitido: tocar vence o orçamento, e o `cloud_evict` libera as menos usadas depois.
7. **Desconectar com músicas só na nuvem** é recusado (409 `cloud_has_remote_only`). A tela oferece "Trazer tudo para o PC" (baixa tudo, suspendendo o orçamento) antes de desconectar.
8. Com a atualização do app rodando ([0015](0015-atualizar-pelo-app.md)), o `cloud_evict` não roda (o instalador para o serviço no meio).

### 7. Layout no Drive, manifesto e backup do banco

```
Stemma/                                  pasta criada pelo app (appProperties stemma_root=1)
  manifest.json
  backups/stemma-20261207-153000.db      últimos CLOUD_BACKUPS_KEEP
  musicas/{session_id}/source.webm
  musicas/{session_id}/stems/vocals.mp3 … other.mp3
  musicas/{session_id}/stems/vocals.peaks.json …
  musicas/{session_id}/cover.json (e cover.auto.json / cover.upload.json, quando existem)
```

- Cada arquivo leva `appProperties` (`stemma=1`, `session_id`, `kind`, `name`). Com `drive.file`, o app só enxerga o que ele criou, então a raiz é achada por `appProperties has {key='stemma_root' and value='1'} and trashed=false`, e a reconciliação lista por `appProperties`, sem depender de nomes. Pastas com o UUID (e não "Artista - Título") porque renomear a música não pode mexer no Drive.
- **`manifest.json`** (reescrito a cada backup):
  ```json
  {"format": 1, "app_version": "1.20.0", "alembic_revision": "0016_…",
   "install_id": "…", "generated_at": "2026-12-07T15:30:00Z",
   "backup": {"file_id": "…", "name": "stemma-20261207-153000.db", "md5": "…", "size": 123},
   "sessions": 312, "files": 1874}
  ```
  A lista de arquivos não vai no manifesto: está no próprio banco do backup (`cloud_files`) e nas `appProperties`.
- **Backup do banco**: a API de backup do SQLite (`services/backup.py`, já usada no update) gera a cópia em `backups/cloud/` local, o job envia, confere o MD5, reescreve o manifesto e só então manda para a lixeira os backups remotos além do limite. O token não está no banco (seção 3). Os backups locais do `update.ps1` continuam como estão.
- **Exports não vão** para a nuvem (decisão da #55).

### 8. Restaurar num PC novo

1. Instalar, conectar a conta. Se o banco local não tem músicas e o Drive tem `Stemma/manifest.json`, a tela de armazenamento oferece **"Restaurar da nuvem"**.
2. `cloud_restore` baixa o backup do manifesto para `restore/stemma.db`, confere o MD5 e grava `restore/pending.json`.
3. O backend **sai com código ≠ 0** de propósito; o WinSW reinicia o serviço (`onfailure restart`, já configurado). Restaurar um SQLite com o app no ar não é seguro (conexões abertas, WAL).
4. No startup, antes de abrir o engine, o `lifespan` vê o `pending.json`: guarda o banco atual em `backups/`, troca pelo restaurado, roda `alembic upgrade head` (o backup pode ser de uma versão anterior), marca todos os `source`/`stem` como `absent`, mantém a linha de `cloud_accounts` **desta** instalação (a conexão atual, não a do backup), grava o `install_id` novo e reescreve o manifesto (o PC antigo passa a pausar, regra 5).
5. Um `cloud_fetch` de prioridade alta baixa peaks e capas de todas as músicas, para a Biblioteca aparecer completa. Stems e originais ficam na nuvem até alguém abrir a música ou até o orçamento permitir.

## Alternativas descartadas

- **rclone**: ver a tabela da seção 2; o motivo decisivo é o token em texto puro no `rclone.conf`.
- **Redirect OAuth pelo HTTPS do Tailscale**: redirect URI não cadastrável por instalação (seção 1).
- **`drive` completo ou `drive.appdata`**: o primeiro é restrito (verificação + auditoria de segurança) e dá acesso a tudo; o segundo esconde os arquivos da pessoa.
- **Token no banco** (cifrado): iria para a nuvem com o backup.
- **DPAPI com `LOCAL_MACHINE`**: qualquer processo do PC decifraria.
- **Jobs de nuvem no worker `light`**: a primeira sincronia (centenas de envios) seguraria os exports.
- **Tabela própria de fila para a nuvem**: duplicaria claim, recuperação e eventos que a `jobs` já tem.
- **Recomprimir stems para caber mais** (proposta antiga da #55): perda a cada recompressão; a #55 já descartou.

## Consequências

- `httpx` vira dependência de produção. Nenhuma ferramenta nova no `tools\`, e o instalador não cresce.
- O instalador ganha a pasta `secrets\` com ACL privada.
- Sem conta conectada, nada muda: nenhum job de nuvem é criado, e tudo fica no PC como hoje.
- A fila ganha uma terceira thread, `priority` e `next_attempt_at`; `jobs.session_id` passa a aceitar nulo.
- O CI testa tudo com Drive falso e `MemoryVault`; DPAPI e Google real só no roteiro local (DPAPI tem teste marcado `windows_only`, pulado no Linux).
- Trocar de PC sem restaurar (instalar e começar do zero com a mesma conta) pausa o PC antigo pelo `install_id`, mas a biblioteca nova começa vazia até a pessoa escolher "Restaurar".
- O OneDrive (#55, item 5) implementa outro `CloudStore` e outro `TokenVault` de mesmo formato, com `Files.ReadWrite.AppFolder`.

## Roteiro de validação local (Windows + Google Cloud)

Para o mantenedor, no PC de referência, antes de implementar a primeira issue. O resultado de cada passo vai como comentário na #55; se um passo marcado como **decisivo** falhar, esta ADR é corrigida antes.

**Google Cloud (uma vez):**
1. Criar o projeto `stemma` no Google Cloud, ativar a **Google Drive API**.
2. Tela de consentimento: tipo **Externo**, nome "Stemma", e-mail de suporte, escopo `.../auth/drive.file`. Publicar em **In production**. Anotar se o console pede verificação para esse escopo (esperado: não, por ser não sensível).
3. **(decisivo)** Criar o cliente OAuth **"TVs and Limited Input devices"** e rodar, no PowerShell:
   ```powershell
   $r = Invoke-RestMethod -Method Post https://oauth2.googleapis.com/device/code -Body @{ client_id = '<id>'; scope = 'https://www.googleapis.com/auth/drive.file' }
   $r   # esperado: device_code, user_code, verification_url, expires_in, interval
   ```
   `invalid_scope` aqui = plano B (loopback + PKCE, seção 1).
4. Abrir o `verification_url` **no celular**, digitar o `user_code` e autorizar com uma conta Gmail comum (não a do projeto). Anotar se aparece a tela de "app não verificado" e o que ela diz.
5. Trocar o código pelo token:
   ```powershell
   Invoke-RestMethod -Method Post https://oauth2.googleapis.com/token -Body @{ client_id='<id>'; client_secret='<secret>'; device_code=$r.device_code; grant_type='urn:ietf:params:oauth:grant-type:device_code' }
   ```
   Esperado: `access_token`, `refresh_token`, `scope` só com `drive.file`.

**Drive (com o access token):**
6. Criar a pasta `Stemma` com `appProperties`, enviar um MP3 de ~40 MB por upload *resumable* em pedaços de 8 MiB, **matar a conexão no meio** (desligar o Wi-Fi), retomar pelo `PUT` com `Content-Range: bytes */<total>` e conferir que o `md5Checksum` devolvido bate com o `Get-FileHash -Algorithm MD5` local.
7. Listar por `appProperties`, baixar o arquivo, mandar para a lixeira (`trashed: true`) e conferir que ele aparece na lixeira do Drive pelo navegador.
8. Criar um arquivo **pelo navegador** na pasta `Stemma` e confirmar que a listagem do app **não** o enxerga (prova do `drive.file`).

**Token:**
9. Renovar o access token pelo refresh token; repetir **8 dias depois** (prova de que "In production" não expira em 7 dias).
10. Anotar os limites atuais na página de cotas da Drive API no console (requisições por minuto por usuário).

**DPAPI como LocalSystem:**
11. **(decisivo)** Com o `psexec -s -i powershell` (Sysinternals) ou uma tarefa agendada como SYSTEM, rodar:
    ```powershell
    Add-Type -AssemblyName System.Security
    $e = [Text.Encoding]::UTF8.GetBytes('stemma-cloud-google-v1')
    $blob = [Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes('<refresh token>'), $e, 'CurrentUser')
    [IO.File]::WriteAllBytes('D:\stemma-data\secrets\google-drive.bin', $blob)
    ```
    No mesmo console SYSTEM, `Unprotect` devolve o token. Num PowerShell de **administrador comum** (não SYSTEM), o `Unprotect` do mesmo arquivo **falha** (`CryptographicException`). Num PowerShell sem elevação, nem a leitura do arquivo é permitida (ACL de `secrets\`).
12. Reiniciar o PC e repetir o `Unprotect` como SYSTEM (a chave mestra sobrevive ao reboot).
13. Rodar o mesmo `Protect`/`Unprotect` por `ctypes` (`crypt32.CryptProtectData`) com o Python de `C:\stemma\tools\python`, como SYSTEM, para confirmar que a implementação do app (sem `pywin32`) faz o mesmo que o .NET.

**Serviço:**
14. Confirmar que o `onfailure restart` do WinSW reinicia o serviço quando o processo sai com código ≠ 0 (pré-requisito do restaurar, seção 8): `Stop-Process` no `python.exe` do serviço e ver o serviço voltar em ~10 s.

## Implementação

### Etapa 1: conta e backup do banco (#173)

O que entrou, e onde o código diverge do texto acima (sem mudar a decisão):

- **`httpx2`** no grupo `api`, no lugar de "httpx": é a linha mantida do `httpx` (mesma API, `MockTransport` incluído), a que o `TestClient` do Starlette 1.x já usa; ela só saiu do grupo `dev`. Os loggers `httpx2`/`httpcore2` (e `httpx`/`httpcore`) ficam em `WARNING`.
- **Fila**: além de `priority` e `next_attempt_at`, a migration `0014` põe **`jobs.retries`**, a contagem de erros transitórios seguidos que dá o expoente do backoff (30 s · 2ⁿ, até 1 h). O erro transitório devolve a tentativa (`attempt`) e zera ao terminar. Os jobs de nuvem não aparecem no `/api/jobs` nem no dock (o join com `sessions` já os deixa de fora e o `dismissed_at` é gravado ao terminar), não podem ser cancelados pelo `DELETE /api/jobs/{id}` e **não contam** como job ativo para as atualizações do app e do yt-dlp (um backup esperando a internet não pode travar a atualização; o interrompido volta para a fila).
- **`cloud_accounts`**: a linha `id = 1` nasce na migration, já com o `install_id`. Colunas além das listadas: `code_interval_s` (intervalo do polling), `last_backup_fingerprint`, `last_backup_name` e `last_backup_size`. A impressão digital (`library_fingerprint`: contagens e `max(updated_at)` de sessões, mix, trechos e repertórios, mais os presets e a ordem dos repertórios por inteiro) é o que o agendador compara para saber se a biblioteca mudou desde o último backup; o "quando mudou" fica na memória do agendador (é relógio, não estado).
- **`app_settings`** criada vazia; o `local_budget_bytes` entra com a etapa do orçamento.
- **Agendador** (`CloudScheduler`, thread própria, a cada `CLOUD_SCHEDULER_INTERVAL_S`): backup na regra da seção 5 e reconciliação no startup e a cada 6 h. A **reconciliação desta etapa só cuida dos backups**: atualiza nome e e-mail da conta, confere o `install_id` do manifesto (outro = `paused`) e manda para a lixeira os backups além do limite.
- **Upload**: a retomada é dentro do job (até 3 quedas seguidas, pedindo o `Range` com `bytes */total`); se o job voltar para a fila, o backup recomeça do zero (um banco de poucos MB). A URI da sessão no banco (`cloud_files.upload_uri`) chega com os stems, na etapa seguinte. O manifesto também vai por upload resumable (um pedaço só), e a versão nova usa o mesmo id (`PATCH` no endpoint de upload).
- **MD5 divergente**: a cópia errada vai para a lixeira do Drive e o job falha com `cloud_md5_mismatch` (o próximo backup automático tenta de novo).
- **Pasta `secrets\`**: `Initialize-StemmaSecrets` (instalar e cada atualização) cria a pasta e chama `Protect-StemmaDirectory -Private` (SYSTEM e Administradores, sem Usuários). Em dev, o `scripts/dev.ps1` cria a pasta (a DPAPI usa a chave do usuário).
- **Secret**: o padrão no `config.py` é vazio (o mantenedor decidiu não versionar o secret); ele vai no `.env`. Até haver um jeito de a release levar o secret, a instalação sem `.env` mostra "indisponível nesta instalação".
- **Tela**: `/nuvem` (sai da seção "Armazenamento na nuvem" do Sobre), com conectar (código, link e QR), conectado como, último backup, "Fazer backup agora", último erro, conectar de novo, pausado e desconectar (com confirmação). Ao vivo pelo `cloud.updated`.
