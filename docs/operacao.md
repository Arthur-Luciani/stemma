# Operação — Stemma no PC

Como instalar, atualizar, parar, voltar versão e conferir o Stemma rodando como serviço do Windows ([ADR 0002](decisions/0002-runtime-nativo-windows.md), [ADR 0007](decisions/0007-processo-de-release.md), [ADR 0014](decisions/0014-instalador-e-conta-do-sistema.md)).

## Instalar

1. Baixe `Stemma-Setup-vX.Y.Z.exe` da [GitHub Release](https://github.com/Arthur-Luciani/stemma/releases/latest).
2. Abra. O Windows avisa "O Windows protegeu o computador" (o instalador não tem assinatura de código): **Mais informações → Executar assim mesmo**. Aceite o pedido de administrador.
3. O assistente pergunta só a **pasta de dados** (padrão `D:\stemma-data`): músicas, stems, exportações e banco. O resto é automático:
   - **porta local**: a primeira livre a partir da 8000 (ver [Portas](#portas); `/PORT=` força outra);
   - **endereço HTTPS**: `https://<pc>.<tailnet>.ts.net` (443) ou, se esse endereço já for de outro app do PC, `:8443`, sem mexer no outro app;
   - **Tailscale**: a tela só aparece quando há o que fazer. Se não estiver instalado, o botão instala; se não estiver logado, **Entrar** abre o login no navegador; se o tailnet não tiver HTTPS, **Abrir o painel** leva a DNS → _HTTPS Certificates_ (ative e clique em **Verificar de novo**).
4. **Pronto para instalar**: o endereço, quanto vai baixar (quase nada se o torch já estiver no cache do uv do PC; ~3 GB se não estiver) e o espaço em disco necessário e livre. Sem espaço no drive de `C:\stemma`, não começa.
5. Progresso em etapas numeradas ("Etapa 6 de 9: Reaproveitando os componentes deste PC"), com barra de percentual: conferir o PC, proteger as pastas, extrair, ferramentas (uv, FFmpeg, Deno), Python, reaproveitar o cache do uv, componentes, banco e serviço (com o `tailscale serve`).
6. No fim: o endereço, um **QR code** para abrir no celular e o botão **Abrir o Stemma**.

Tempos no PC de referência (2026-10-06): **~1 min** com o torch já no cache do uv do PC (antes: ~8 min); atualização em ~20 s.

**Espaço:** ferramentas + Python ~0,5 GB; componentes ~5,5 GB descompactados (~3 GB de download) se não estiverem no PC; cada música ~50 MB (de 40 a 100 MB), mais ~700 MB do modelo de separação (BS-RoFormer SW), uma vez, na pasta de dados (`<dados>\cache\models`). A tela **Pronto para instalar** soma o modelo ao espaço exigido quando ele ainda não está lá.

Pré-requisito que o instalador só confere: driver da NVIDIA (`nvidia-smi`), **528.33 ou mais novo** (o torch cu126 não enxerga a GPU com um driver da série 11; [ADR 0031](decisions/0031-motor-de-separacao-roformer.md)). Sem GPU NVIDIA, a separação roda na CPU (bem mais lenta). Com o driver antigo, o instalador avisa antes das telas (continuar ou cancelar), e o **Sobre o Stemma** mostra o mesmo aviso enquanto o driver não for atualizado (`gpu: "driver_old"` no `/health`).

**Modelo de separação:** a etapa "Modelo de separação" (depois dos componentes) roda o `app.cli fetch-model` da versão nova, que baixa ~700 MB na primeira vez e confere o SHA256; com o modelo já lá, não baixa nada. Na atualização, ela roda com o serviço ainda no ar. Uma falha (sem rede, por exemplo) só vira aviso no log: a primeira separação tenta baixar de novo.

**Torch (~3 GB):** na primeira instalação, o instalador liga por hardlink, do cache do uv do seu usuário (`uv cache dir`) para `C:\stemma\cache\uv`, **só os pacotes que o `uv.lock` da versão usa**, mais o build backend (`hatchling`, com as dependências dele e o `editables`). Cada arquivo ligado ganha uma ACL protegida: só administradores alteram, inclusive no seu cache, porque é o mesmo arquivo. Depois o instalador tenta montar o ambiente só com isso (`uv sync --offline`); se faltar algo, baixa só o que falta. O log diz qual caso foi ("Componentes encontrados no PC" ou "Baixando o que falta").

## Atualizar

Baixe e rode o `Stemma-Setup-vX.Y.Z.exe` da versão nova. Ele detecta a instalação, mostra a tela **Pronto para instalar** (versão atual → nova, download e espaço) com o botão **Atualizar** e segue em etapas numeradas:

download conferido (já vem dentro do `.exe`) → ambiente da versão nova (com o serviço ainda no ar) → para o serviço → **backup do banco** em `<dados>\backups\` → migrations → `current` aponta para a nova → sobe → espera o `/health` responder com a versão nova (até 3 min). Ficam as 3 versões mais novas e os 5 backups mais novos (`BACKUPS_KEEP`).

**Se algo falhar depois de parar o serviço**, o instalador restaura o banco do backup, volta o `current`, sobe a versão anterior e mostra "Não deu certo… A versão anterior continua no ar".

Para testar o rollback: `Stemma-Setup-vX.Y.Z.exe /SIMULATEFAILURE` (a checagem do `/health` falha de propósito).

No celular, o app avisa "Nova versão disponível" com o botão **Recarregar**.

### Atualizar pelo app (sem ir ao PC)

Quando sai uma release nova (com o instalador já anexado), o app mostra **"vX.Y.Z disponível"**: um chip na topbar do desktop ou no cabeçalho da Biblioteca no celular. Ele abre o **Sobre o Stemma** (tela cheia no celular, diálogo no PC), com a versão instalada, as novidades e o botão **Atualizar agora** (ADR 0015):

- o backend roda a tarefa agendada `\Stemma\Atualizar` (SYSTEM), que baixa o `Stemma-Setup-vX.Y.Z.exe` da Release, confere o SHA256 e o roda em modo silencioso. É a mesma atualização de rodar o `.exe` à mão, com backup e rollback;
- o app fica fora do ar por ~1 min, mostra "Atualizando…" e volta sozinho. Depois aparece o "Recarregar" do PWA;
- se falhar, o app mostra o motivo e a versão anterior continua no ar;
- com o driver da NVIDIA abaixo do 528.33, a atualização **é recusada** antes de copiar qualquer coisa ("O driver da NVIDIA (X) é antigo para esta versão. Atualize para 528.33 ou mais novo e tente de novo."), e a versão instalada continua no ar: ninguém está diante do PC para ler um aviso, e a separação cairia na CPU sem aviso. Atualize o driver e toque em **Atualizar agora** de novo. Sem GPU NVIDIA, a atualização segue normalmente;
- não começa com música sendo processada ou exportada (o botão fica desabilitado);
- a consulta ao GitHub tem cache de 1 h no servidor. Para ver uma release recém-publicada na hora, abra **Sobre o Stemma** (ícone ⓘ) e toque em **Verificar atualizações** (no máximo uma consulta por minuto); não precisa reiniciar o serviço;
- as tarefas (`Atualizar` e `Bandeja`, que reabre o ícone da bandeja) são criadas pelo instalador. Uma instalação anterior à F5c ganha as tarefas no próximo `.exe` rodado à mão.

Linha de comando do instalador usada pela tarefa: `/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /NOTRAY /RESULTFILE=<arq> /LOG=<arq>`. O código de saída é 1 na falha.

Ensaio sem publicar release (como foi feito na F5c): `UPDATE_RELEASES_URL=file:///C:/…/releases.json` no `.env` (lista no formato da API do GitHub) e `-InstallerPath <exe>` (com `-SimulateFailure`, se for o caso) nos argumentos da tarefa.

### Comandos da CLI em produção

Num PowerShell **como administrador**: `C:\stemma` e `<dados>` são protegidos (ADR 0014), e sem elevação o comando só consegue ler. O ambiente é o mesmo do serviço (`start.ps1`). Use o Python do venv, não `uv run`, que sincronizaria o venv da versão:

```powershell
Import-Module C:\stemma\current\deploy\StemmaDeploy.psm1 -Force
Set-StemmaToolEnv -Root C:\stemma                  # FFmpeg, Deno e uv de C:\stemma\tools no PATH
Import-DotEnv -Path C:\stemma\.env | Out-Null      # o .env do serviço
$env:PYTHONUTF8 = '1'
Set-Location C:\stemma\current\backend
.\.venv\Scripts\python.exe -m app.cli <comando>    # ex.: cleanup --dry-run
```

### Capa das músicas

Músicas novas ganham a capa sozinhas no processamento: a do álbum (MusicBrainz + Cover Art Archive, com iTunes Search de reserva), senão a thumb do vídeo, senão a gerada da música ([ADR 0025](decisions/0025-origem-da-capa-e-capa-gerada.md)). Para as antigas, ou para trocar qualquer uma, use **Trocar capa** no ⋯ da música: ela busca a capa do álbum na hora, uma vez. O antigo `app.cli covers` saiu.

## Ícone na bandeja, parar e iniciar

O Stemma fica sempre no ar, como o Tailscale: um **serviço do Windows** sobe com o Windows (início automático atrasado, mesmo sem login) e reinicia sozinho se cair (10 s, 30 s, depois a cada 60 s). Ocioso, usa ~250 MB de RAM e nada de CPU/GPU; a GPU só trabalha durante uma separação.

O **ícone do Stemma perto do relógio** (`C:\stemma\setup\Stemma.exe`, abre no login) mostra o estado (ícone colorido = no ar; cinza = parado ou iniciando) e tem:

- **clique**: abre o Stemma no navegador;
- **Abrir no celular…**: o QR code do endereço do Tailscale;
- **Parar o Stemma**: para o serviço e deixa a inicialização **manual** (não volta quando o Windows reiniciar). Pede administrador;
- **Iniciar o Stemma**: volta ao início automático, sobe e confere o `/health`. Pede administrador;
- **Sair**: fecha só o ícone (o Stemma continua no ar). Para trazer de volta: Menu Iniciar → **Stemma**.

No Menu Iniciar, **Stemma** abre o navegador (e põe o ícone na bandeja, se não estiver). No app, no desktop, o botão de QR no canto da barra do topo mostra o mesmo QR.

Equivalente em linha de comando (administrador): `Stop-Service stemma`, `Start-Service stemma`, `services.msc`.

## Desinstalar

**Configurações → Aplicativos → Stemma → Desinstalar.** Para e remove o serviço, desliga o `tailscale serve` da 443 (ou 8443) **se ela ainda publica este Stemma**, remove os atalhos e apaga `C:\stemma` (ferramentas, versões, cache, logs). Pergunta se apaga também a pasta de dados (padrão: **não**). O Tailscale continua instalado.

## Portas

Cada app escuta só em `127.0.0.1:<porta>`, e o `tailscale serve` publica em HTTPS. Para vários apps no mesmo PC:

- **Escolha portas entre 1024 e 49151.** Abaixo disso são do sistema; acima, o Windows sorteia para conexões de saída.
- **Um bloco por app, produção e dev separados**, numa tabelinha sua. Ex.: Stemma 8000 (dev 8010 + Vite 5183); próximo app 8100 (dev 8110 + 5283).
- **No Tailscale, uma porta HTTPS por app**: `https://<pc>.ts.net` (443) para um, `:8443` para outro, e assim por diante. Separar por caminho (`/app2`) costuma quebrar SPAs.
- **Portas reservadas pelo Windows** (Hyper-V, WSL, Docker) falham com "acesso negado" mesmo parecendo livres.

```powershell
Get-NetTCPConnection -State Listen | Sort-Object LocalPort | Select-Object LocalAddress, LocalPort, OwningProcess   # quem escuta
netsh int ipv4 show excludedportrange protocol=tcp                                                                 # reservadas
tailscale serve status                                                                                             # o que o Tailscale publica
```

O instalador do Stemma já aplica isso, sem perguntar nada:

- usa a primeira porta livre (nem em uso, nem reservada) a partir da 8000;
- nunca toma a 443 de outro app: nesse caso usa a 8443 (se as duas forem de outros apps, pede para liberar uma);
- só desliga a porta HTTPS na desinstalação se ela ainda aponta para ele;
- na atualização, refaz o `serve` só se ele sumiu, nunca por cima de outro app.

Para mudar a porta de uma instalação existente:

1. Edite `PORT` no `C:\stemma\.env` como administrador.
2. Veja a porta HTTPS dela em `C:\stemma\install.json` (`httpsPort`: 443 ou 8443) e rode `tailscale serve --bg --https=<httpsPort> http://127.0.0.1:<nova>`.
3. Reinicie o Stemma (ícone da bandeja → Parar e depois Iniciar).

## Espaço em disco

O Explorer ("Propriedades") soma cada caminho de um arquivo, e o Stemma usa **hardlinks**: o mesmo arquivo no disco aparece no cache do uv (`cache\uv`), no venv de cada versão (`releases\vX.Y.Z`), no `current` (junction) e no cache do uv do seu usuário. Por isso `C:\stemma` "parece" ter 20+ GB, mas ocupa de verdade ~6 GB, quase tudo torch com CUDA, que é inevitável. As 3 versões guardadas para rollback quase não custam espaço a mais enquanto usam o mesmo torch.

- O instalador e cada atualização **enxugam o cache do uv** (`Optimize-StemmaUvCache`): fica só o que os `uv.lock` das versões instaladas usam.
- Para enxugar à mão (administrador): `powershell -ExecutionPolicy Bypass -File C:\stemma\setup\engine\setup.ps1 -Mode PruneCache`.
- **Quanto o Stemma guarda de dados** (`<dados>`, ex. `D:\stemma-data`; `Sobre o Stemma` mostra stems, originais, exportações, backups e o espaço livre do volume):
  - **Stems** (`sessions\{id}\stems\`): os 4 stems de cada música. As processadas desde a #167 ficam em Opus 160 kbps (`.webm`, cerca de 2,5 vezes menores); as de antes continuam em MP3 320 kbps (`.mp3`) e só mudam se forem reprocessadas.
  - **Originais** (`sessions\{id}\source\`, #153): o áudio baixado do YouTube, como veio (~1 MB por minuto). Fica enquanto a música existir: é dele que o reprocessar separa de novo, sem depender do YouTube. Sai ao excluir a música ou trocar o vídeo; o `cleanup` nunca apaga.
  - **Backups do banco**: ficam os `BACKUPS_KEEP` mais novos (padrão 5, mínimo 1; o da última atualização nunca sai). A poda roda no fim de cada atualização bem-sucedida (`prune-backups`) e no `cleanup`. Atualização que falha ou volta (rollback) nunca poda.
  - **Exportações**: ficam as `EXPORTS_KEEP` mais recentes **prontas** de cada música (padrão 5, mínimo 1). Ao pedir um export novo, o mais antigo além do limite é apagado (arquivo e registro) e a lista "Anteriores" do mixer acompanha. Export na fila, rodando ou que falhou não conta nem é apagado. Se o Windows não deixar apagar o arquivo (em download), ele fica para a próxima poda.
  - Os dois limites vão no `C:\stemma\.env` (`BACKUPS_KEEP`, `EXPORTS_KEEP`; reinicie o serviço).
  - **Prévias de 30 s do Adicionar** (`previews\`, [ADR 0026](decisions/0026-previa-de-30s.md)): somem sozinhas, sem `cleanup`. O app apaga as dele ao sair do Adicionar; o serviço apaga cada uma 15 min depois do último uso (`PREVIEW_TTL_S`) e as mais antigas quando o total passa de 200 MB (`PREVIEW_MAX_BYTES`), na subida e a cada minuto.
  - **Aplicar agora** (e pegar o que já existia), pela [CLI em produção](#comandos-da-cli-em-produção): `cleanup --dry-run` mostra o que sairia (órfãos, exportações e backups além do limite); sem `--dry-run` apaga. Só os backups: `prune-backups [--dry-run]`.
- O cache do uv do seu usuário (`uv cache dir`) é outra coisa. Ele guarda os pacotes de todos os seus projetos de dev, e o Stemma não depende dele depois de instalado. `uv cache clean` libera o que nenhum venv usa; os venvs continuam funcionando.

## Layout

```
C:\stemma\
  .env                  configuração de produção (PORT, STORAGE_ROOT, FFMPEG_BIN…; ver .env.example)
  install.json          serviço e se o instalador ligou o tailscale serve (usado no update e no desinstalador)
  current\              junction → releases\vX.Y.Z (a versão no ar)
  releases\vX.Y.Z\      uma pasta por versão, cada uma com o próprio venv (backend\.venv)
  tools\                uv, ffmpeg\bin, deno e python\ (versões e SHA256 fixados no StemmaDeploy.Tools.ps1)
  cache\uv\             cache do uv (no mesmo volume dos venvs, para o hardlink)
  setup\                Stemma.exe (ícone da bandeja), desinstalador, motor (engine\setup.ps1 + StemmaDeploy.psm1 e StemmaDeploy.*.ps1), pacote, QR
  winsw\                stemma.exe (WinSW 2.12) + stemma.xml
  logs\                 serviço (stemma.out.log / stemma.err.log, rotação), setup-*.log do instalador,
                        update-vX.Y.Z.log (instalador rodado pelo app), app-update-result.txt e
                        ytdlp-update.log (tarefa diária do yt-dlp)
  downloads\            instalador baixado pela atualização pelo app
D:\stemma-data\         STORAGE_ROOT: banco, stems, exports, cache do torch
  backups\              backups do banco feitos antes de cada atualização (ficam os `BACKUPS_KEEP` mais novos)
  secrets\              token da nuvem (google-drive.bin, cifrado com a DPAPI do SYSTEM); ACL só SYSTEM e
                        Administradores, criada pelo instalador e por cada atualização (ADR 0030)
  previews\             prévias de 30 s do Adicionar (temporárias: 15 min, até 200 MB no total)
```

- O serviço `stemma` roda como **LocalSystem** (não pede senha) e executa `current\deploy\start.ps1`: põe `tools\` no `PATH`, carrega o `.env`, aplica as migrations e sobe o uvicorn (1 worker) em `127.0.0.1:<porta>`, servindo também o `frontend\dist` da versão.
- Tarefas agendadas `\Stemma\Atualizar` (SYSTEM, sob demanda) e `\Stemma\Bandeja` (grupo Usuários): atualização pelo app. O `.env` aponta para a primeira em `UPDATE_TASK`.
- Tarefa agendada `\Stemma\AtualizarYtDlp` (SYSTEM, diária às 5h e sob demanda): atualização do yt-dlp. O `.env` aponta para ela em `YTDLP_UPDATE_TASK`.
- Acesso de fora só pelo `tailscale serve`: `https://<pc>.<tailnet>.ts.net` → `http://127.0.0.1:<porta>`.

## Armazenamento na nuvem (Google Drive)

[ADR 0030](decisions/0030-biblioteca-na-nuvem.md): o **backup do banco** (etapa 1, #173), as **músicas** (etapa 2, #174) e o **orçamento do disco local** (etapa 3, #175) vão para o Drive, e a **restauração num PC novo** (etapa 4, #176) traz tudo de volta (seção [Trocar de PC](#trocar-de-pc)).

- **Espaço no PC** (`/nuvem`, bloco "Espaço no PC"; limite padrão 2 GB, editável em `/nuvem/orcamento`): passando do limite, o Stemma libera do PC os originais e stems das músicas menos usadas, **só** das que têm cópia conferida (MD5) no Drive, não estão em "Manter no PC" nem em repertório "Deixar o repertório no PC", não têm job ativo e não foram usadas nos últimos 30 min (`CLOUD_EVICT_GRACE_S`). Abrir uma música só na nuvem baixa de volta (com barra de andamento) e pode passar do limite até o próximo ciclo. Sem conta conectada nada é liberado. Desconectar com música só na nuvem pede antes "Trazer tudo para o PC".

- **Conexão e backup do banco.** **Sobre o Stemma → Armazenamento na nuvem** (`/nuvem`): **Conectar Google Drive** mostra um código; abra `google.com/device` em qualquer aparelho (o link e o QR estão na tela), digite o código e autorize. Escopo único `drive.file`: o Stemma só enxerga a pasta `Stemma/` que ele mesmo cria.
- **Credencial**: o `GOOGLE_OAUTH_CLIENT_ID` vem como padrão; a release oficial já traz o `GOOGLE_OAUTH_CLIENT_SECRET` embutido: o `release.yml` passa o GitHub Secret de mesmo nome ao `scripts/package.sh`, que o grava em `backend\app\embedded_defaults.json` **dentro do zip** (nunca no git). O instalador e o **Sobre → Atualizar** extraem o zip inteiro, então não há nada a editar. Precedência: variável de ambiente/`C:\stemma\.env` > arquivo embutido > vazio; o `.env` segue valendo como override local (reinicie o serviço depois de mudar). Sem o secret no build e sem `.env`, a tela mostra "indisponível nesta instalação".
- **Token**: só o refresh token é guardado, cifrado com a DPAPI do SYSTEM em `<dados>\secrets\google-drive.bin` (fora do banco, que vai para a nuvem). Só o serviço abre; nem um administrador abre sem virar SYSTEM. Nunca aparece no log nem na API.
- **No Drive**: `Stemma/manifest.json` (com o `install_id` desta instalação) e `Stemma/backups/stemma-AAAAMMDD-HHMMSS.db`. Ficam os `CLOUD_BACKUPS_KEEP` mais novos (padrão 7); os mais antigos vão para a **lixeira do Drive** (30 dias para recuperar).
- **Quando**: 10 min depois da última mudança na biblioteca (no máximo um por hora), uma vez por dia em todo caso, e no **Fazer backup agora**. Sem internet, o backup espera em fila (30 s, 1 min, 2 min… até 1 h) e volta sozinho; o app segue normal.
- **Estados**: "Precisa conectar de novo" = o Google recusou o token (revogado em myaccount.google.com, por exemplo): use **Conectar de novo**. "Pausado" = o manifesto do Drive é de outra instalação (o Drive passou para outro PC): este PC não sobrescreve.
- **Desconectar** revoga o acesso no Google e apaga o token. Sem internet, apaga só aqui e avisa para remover o acesso em myaccount.google.com/permissions.

## Trocar de PC

Reinstalar o Stemma ou passar a biblioteca para outro PC ([ADR 0030](decisions/0030-biblioteca-na-nuvem.md), seção 8; #176). Pré-condição: o PC antigo já fez backup (`Stemma/manifest.json` no Drive; **Fazer backup agora** antes de sair dele).

1. **No PC novo**, instale o Stemma (o `Stemma-Setup-vX.Y.Z.exe`), abra o **Sobre o Stemma → Armazenamento na nuvem** e conecte a **mesma conta do Google**.
2. Com a biblioteca **vazia** e um backup no Drive, o topo da tela mostra **Restaurar da nuvem** (com a data da cópia e quantas músicas ela tem). Toque nele e depois em **Restaurar agora**. Com **uma música que seja** na biblioteca a oferta some, e a API recusa (`409 restore_library_not_empty`): nunca se restaura por cima de uma biblioteca com músicas.
3. A tela acompanha: **baixando a cópia** → **reiniciando o Stemma** (o serviço sai de propósito com código 75 e o WinSW o sobe de novo em 10 s; a tela espera o `/health` voltar e continua sozinha, uns 30 s a 1 min) → **trazendo capas e ondas** (a Biblioteca já aparece e se completa) → **Biblioteca restaurada**. O áudio de cada música (original e faixas) fica na nuvem e baixa quando você a abre, ou dentro do limite de espaço do PC.
4. **O PC antigo, se ainda estiver ligado, pausa** ("Esta biblioteca na nuvem passou para outro PC"): o Drive passa a ser deste PC (um `install_id` novo é gravado no `manifest.json`). Para voltar a usar o Drive naquele PC, desconecte e conecte de novo; ele só deve ser reconectado se for para ser **o** PC da biblioteca, ou o contrário.
5. A conexão com o Google continua a **deste PC** (o token fica fora do banco), e o banco que havia aqui é guardado em `<dados>\backups\pre-restauro-AAAAMMDD-HHMMSS.db`.

**Backup de uma versão mais nova do Stemma** (a cópia foi feita com um app mais novo que este): a tela diz "Atualize o Stemma antes de restaurar" e nada é baixado. Atualize (**Sobre → Atualizar**) e tente de novo. Um backup de uma versão **anterior** sobe sozinho para o formato atual na troca.

**Se algo falhar** (cópia baixada com defeito, pedido ilegível, conta desconectada no meio): nada é trocado, o banco daqui fica como estava e a tela mostra o motivo com **Tentar de novo**. O pedido de troca (`<dados>\restore\pending.json`) é consumido no startup, falhe ou não: ele nunca se repete sozinho.

**Em dev (sem WinSW, `scripts/dev.ps1` ou `uvicorn` à mão): o reinício é manual.** O backend sai com código 75 depois de baixar a cópia (a tela fica em "Reiniciando o Stemma" e, passado um minuto e meio, sugere abrir o Stemma de novo). Suba o backend de novo (`scripts/dev.ps1` ou `uv run uvicorn app.main:app --port 8010`): o `lifespan` encontra o `restore\pending.json` e troca o banco antes de abrir o engine. O `--reload` do uvicorn **não** reinicia um processo que saiu sozinho.

**Ensaio sem mexer no PC de produção** (critério de pronto da #176): instale numa pasta de ensaio (`Stemma-Setup.exe /ROOT=D:\ensaio\stemma /DATAROOT=D:\ensaio\dados`, com outra porta), conecte e restaure como acima. Confira: Biblioteca com capas e ondas, abrir uma música baixa e toca, e a instalação de produção ainda ligada pausa com "passou para outro PC".

## Voltar versão (rollback manual)

```powershell
powershell -ExecutionPolicy Bypass -File C:\stemma\current\deploy\update.ps1 -Rollback
```

Volta para a versão instalada imediatamente anterior. Faz backup do banco, desfaz as migrations até o head daquela versão (`alembic downgrade`), troca o `current` e sobe. Os dados novos continuam no banco; só o schema volta.

## Só o yt-dlp

O yt-dlp é a peça que mais quebra (o YouTube muda). Ele se atualiza sozinho ([ADR 0016](decisions/0016-atualizar-yt-dlp.md)):

- **Todo dia às 5h** a tarefa `\Stemma\AtualizarYtDlp` confere o PyPI. Se o PC estava desligado, ela roda assim que ele ligar. Com versão nova e nenhum job na fila ou rodando, ela para o serviço, instala a versão nova no venv da versão no ar, sobe de novo e confere o `/health` (uns 30 s fora do ar). Se ele não voltar, ela reinstala a versão anterior. Com job ativo, fica para o dia seguinte.
- **Pelo app**: quando um download ou uma busca falha com erro típico de yt-dlp velho e já existe versão nova, o card do job (ou o erro da busca) mostra **Atualizar yt-dlp**. Depois é só tocar em **Tentar de novo**. Se a tarefa diária não instalar uma versão que saiu há mais de 2 dias, aparece o aviso "yt-dlp desatualizado" (chip na topbar do PC; no celular, um ponto no ⓘ da Biblioteca), e o **Sobre o Stemma** mostra a versão e o botão **Atualizar**.
- **No PC** (administrador), o mesmo que a tarefa faz, na hora:

```powershell
powershell -ExecutionPolicy Bypass -File C:\stemma\current\deploy\update.ps1 -YtDlpOnly
```

O `/health` mostra a versão (`ytdlp`). Atualizar o Stemma **não** volta o yt-dlp: se a versão anterior tinha um mais novo que o do `uv.lock` da nova, o update instala esse. Log da tarefa: `C:\stemma\logs\ytdlp-update.log`. O resultado de cada atualização fica no banco (`system_updates`, componente `ytdlp`).

## Cookies do YouTube

Se o download falhar com "YouTube pediu login. Atualize os cookies.":

1. Exporte os cookies do youtube.com no formato Netscape (extensão "Get cookies.txt LOCALLY", logado numa conta).
2. Copie para `D:\stemma-data\cookies.txt` e, no `C:\stemma\.env`, ponha `YTDLP_COOKIE_FILE=D:\stemma-data\cookies.txt`. As duas pastas são protegidas (só administradores alteram; ADR 0014): use o Explorer e confirme o pedido de administrador, ou um editor aberto como administrador.
3. Reinicie: ícone da bandeja → Parar o Stemma e depois Iniciar o Stemma (ou `Restart-Service stemma`).

## Logs e diagnóstico

```powershell
Get-Content C:\stemma\logs\stemma.err.log -Tail 50 -Wait   # o log do app vai para o stderr
Get-ChildItem C:\stemma\logs\setup-*.log                   # cada execução do instalador
Get-Content C:\stemma\logs\app-update-result.txt          # resultado da última atualização pelo app
Get-ScheduledTask -TaskPath '\Stemma\'                    # tarefas da atualização pelo app e do yt-dlp
Get-Content C:\stemma\logs\ytdlp-update.log -Tail 30      # o que a tarefa do yt-dlp fez
Get-Service stemma
Invoke-RestMethod http://127.0.0.1:8000/health
tailscale serve status
```

## App no celular (PWA)

1. Escaneie o QR code do fim da instalação, ou abra `https://<pc>.<tailnet>.ts.net` no Chrome do Android (sem `:5183`, que é o Vite do dev).
2. Menu ⋮ → **Instalar app**.
3. Se você tinha instalado o atalho antigo (do `:5183`), remova-o: é outra origem e não atualiza.

Instalado, o app abre em tela cheia, com splash escura e o ícone da marca. Segurar não seleciona texto nem abre menu, e não há zoom com dois dedos (campos de texto continuam normais). O service worker guarda só o app (HTML, JS, CSS, ícones). Áudio, stems, exports e API sempre vêm do PC.

## Smoke manual pós-update

O CI não tem GPU. Depois de cada update:

- [ ] `Invoke-RestMethod http://127.0.0.1:8000/health`: `version` nova, `status: ok`, `gpu: ok`, `db: ok`.
- [ ] Desktop: abrir `https://<pc>.<tailnet>.ts.net`, a Biblioteca carrega.
- [ ] Processar uma faixa curta (busca → Separar) até "Pronta".
- [ ] Celular (app instalado): aparece "Nova versão disponível" → Recarregar; abrir o mixer, tocar, mutar um stem.
- [ ] Exportar MP3 e baixar no celular.
- [ ] `Get-Content C:\stemma\logs\stemma.err.log -Tail 30` sem `ERROR`.

## Apêndice: scripts (sem o instalador)

O instalador é uma casca sobre `deploy\StemmaDeploy.psm1`. Os mesmos fluxos existem como scripts, para diagnóstico e ensaio (PowerShell **como administrador**):

| Script                | Para quê                                                                                                          |
| --------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `deploy\install.ps1`  | instalação nova sem telas (`-ZipPath`, `-Version`, `-Root`, `-DataRoot`, `-Port`, `-ServiceId`, `-SkipTailscale`) |
| `deploy\update.ps1`   | atualizar (`-Version`, `-ZipPath`, `-SimulateFailure`), `-Rollback`, `-YtDlpOnly`                                 |
| `deploy\setup.ps1`    | motor do instalador (`-Mode Check/Install/Update/Uninstall/Start/Stop/…`)                                         |
| `installer\build.ps1` | compila o `.exe` a partir de um `stemma-vX.Y.Z.zip` (precisa do Inno Setup 6.3+)                                  |
| `scripts/package.sh`  | monta o `stemma-vX.Y.Z.zip` (precisa do `frontend/dist`)                                                          |

**Ensaio numa instalação paralela** (não mexe no `C:\stemma` nem na 443):

```powershell
Stemma-Setup-vX.Y.Z.exe /ROOT=C:\stemma-ensaio /SERVICEID=stemma-ensaio /PORT=8001 /DATAROOT=D:\stemma-ensaio-data /SKIPTAILSCALE
```

Aparece como "Stemma (stemma-ensaio)" no Menu Iniciar e em Aplicativos, separado da instalação real.
