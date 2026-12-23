<p align="right"><a href="README.md">English</a> · <strong>Português</strong></p>

<p align="center">
  <img src="docs/assets/logo.svg" width="88" alt="">
</p>

<h1 align="center">stemma</h1>

<p align="center">
  <strong>Tire a voz. Isole o baixo. Toque junto.</strong><br>
  Separe qualquer música em voz, bateria, baixo e outros com IA, no seu próprio PC,<br>
  e mixe cada parte do celular ou do desktop.
</p>

<p align="center">
  <a href="https://github.com/Arthur-Luciani/stemma/releases/latest"><img src="https://img.shields.io/github/v/release/Arthur-Luciani/stemma?label=vers%C3%A3o&color=d0602f" alt="Última versão"></a>
  <a href="https://github.com/Arthur-Luciani/stemma/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Arthur-Luciani/stemma/ci.yml?branch=main&label=CI" alt="CI"></a>
  <img src="https://img.shields.io/badge/Windows-GPU%20NVIDIA-1f9373" alt="Windows com GPU NVIDIA">
  <a href="LICENSE"><img src="https://img.shields.io/badge/licen%C3%A7a-MIT-2f86c9" alt="Licença MIT"></a>
</p>

<p align="center">
  <a href="https://github.com/Arthur-Luciani/stemma/releases/latest"><strong>Baixar para Windows</strong></a>
  ·
  <a href="#como-funciona">Como funciona</a>
  ·
  <a href="#instalar">Instalar</a>
</p>

<p align="center">
  <img src="docs/assets/celular-biblioteca.png" width="250" alt="Biblioteca no celular: músicas com capas em painel de LED, busca e filtros">
  &nbsp;
  <img src="docs/assets/celular-mixer.png" width="250" alt="Mixer no celular: Turn It On Again com o Refrão em loop, presets de um toque, capa em LED e controles de reprodução">
  &nbsp;
  <img src="docs/assets/celular-ajustar.png" width="250" alt="Mixagem no celular: fader, pan, mute e solo de voz, bateria, baixo e outros">
</p>

> As imagens mostram uma biblioteca de demonstração que qualquer um refaz a partir do repositório (veja [Para desenvolvedores](#para-desenvolvedores)).

## Para que serve

- 🎤 **Cantar por cima**: o preset **Sem voz** transforma qualquer música em karaokê.
- 🥁 **Tocar no lugar da banda**: tire a bateria, o baixo ou a guitarra e assuma a parte.
- 🪘 **Praticar rudimentos**: toque na bateria eletrônica ou no pad e veja o quanto você está no tempo.
- 🎧 **Tirar de ouvido e treinar**: isole o instrumento em **solo**, salve trechos em **loop A–B**, reduza a velocidade em **BPM** sem mudar o tom e ative um **clique** sincronizado com a música.

## Como funciona

1. **Busque.** Digite o nome da música ou cole um link do YouTube (dá para ouvir uma prévia de 30 segundos antes de separar).
2. **Separe.** O modelo BS-RoFormer SW ([audio-separator](https://github.com/nomadkaraoke/python-audio-separator)) roda na sua GPU e divide a música em 4 stems. Uma música de 5 minutos fica pronta em cerca de 2 minutos[^tempo].
3. **Toque junto.** Abra o mixer no celular ou no PC, escolha ou edite um preset, marque um trecho em loop, ajuste o BPM e dê o play.

## Pensado para o celular

O Stemma roda no seu PC e abre no celular como app (PWA), com HTTPS, pelo [Tailscale](https://tailscale.com/). Não precisa abrir porta no roteador nem expor nada na internet. Para abrir, aponte a câmera para o QR code do app ou do ícone na bandeja do Windows.

<p align="center">
  <img src="docs/assets/celular-adicionar.png" width="250" alt="Tela Adicionar no celular: resultados da busca com prévia de 30 segundos e separação em um toque">
  &nbsp;
  <img src="docs/assets/celular-trechos.png" width="250" alt="Tela Trechos no celular: trechos nomeados como Refrão salvos para repetir em loop A–B">
  &nbsp;
  <img src="docs/assets/celular-treino.png" width="250" alt="Gaveta do Treino no celular: velocidade em BPM sem alterar o tom, aceleração aos poucos no loop e clique">
</p>

## E no desktop

As quatro faixas com forma de onda colorida lado a lado, presets, trechos salvos, faixa de clique, painel de treino e atalhos de teclado. A biblioteca vira uma tabela com capas, estado e os seus repertórios.

<p align="center">
  <img src="docs/assets/mixer-desktop.png" alt="Mixer do Stemma no desktop: Turn It On Again com quatro faixas coloridas, preset Sem bateria ativo e o trecho Refrão em loop A–B">
</p>

<p align="center">
  <img src="docs/assets/biblioteca-desktop.png" alt="Biblioteca do Stemma no desktop: músicas com capas em LED, código, estado, duração e data, além de filtros e a coluna de repertórios">
</p>

## Recursos

| Recurso | O que faz |
|---|---|
| 🎚️ **Mixer por stem** | Volume, pan, mute e solo em voz, bateria, baixo, outros e faixa de clique. |
| ⚡ **Presets editáveis** | Presets prontos (Original, Sem voz, Sem bateria, Sem baixo, Só voz) e mixagens personalizadas. |
| 🔁 **Trechos e loop A–B** | Salve partes da música (como Intro, Refrão ou Solo) e repita em loop com um toque. |
| 🥁 **Gaveta do Treino** | Mude a velocidade (50–150%) em BPM sem mudar o tom, acelere um pouco a cada repetição do loop e ligue um clique que segue as batidas da música, com o Tempo 1 ajustável. |
| 🪘 **Prática de rudimentos** | Os 40 rudimentos da PAS, cada um com as mãos escritas, o clique e um som guia. Cada tentativa mostra o seu tempo, as mãos e os acentos, e o seu BPM limpo vai subindo. |
| 🔌 **Bateria eletrônica por Bluetooth** | Com uma Roland TD-07, o celular conecta por Bluetooth MIDI: o app prepara um kit só da Prática, a própria bateria toca o clique e a guia, e o seu kit volta quando você sai. Sem bateria eletrônica, o microfone do celular ouve o pad. |
| 📚 **Biblioteca com capas em LED** | Busca, filtros, tema claro e escuro, prévia de 30 segundos, capas encontradas sozinhas e desenhadas em painel de LED, e o mix de cada música salvo. |
| 📋 **Repertórios** | Junte músicas na ordem do show, filtre a biblioteca pelo repertório e ensaie o set de cima a baixo. |
| ▶️ **Continua tocando** | A música segue enquanto você navega pelo app, com a capa em LED e os controles na tela de bloqueio e nas notificações. |
| ☁️ **Google Drive opcional** | Backup da biblioteca na sua própria conta, limite de disco local com download sob demanda e restauração em um PC novo. |
| 💾 **Exportar** | Baixe a sua mixagem em MP3 ou WAV. |
| 📊 **Loudness** | LUFS e true peak de cada música. |
| ⌨️ **Atalhos** | No desktop: espaço toca, 1–4 silenciam, ⇧1–4 dão solo, A/B marcam o loop, além de atalhos de treino e clique. |
| 🔄 **Atualiza sozinho** | Quando sai uma versão nova, o próprio app avisa e se atualiza, sem você ir até o PC. |

## Seu PC, suas músicas

Tudo roda localmente: o download, a separação e o mixer. Não tem conta, não tem assinatura e nenhum áudio vai para servidores de terceiros. Se quiser backup na nuvem ou economizar espaço no disco, você pode conectar o seu próprio Google Drive de forma opcional. No celular, o acesso fica restrito aos seus dispositivos, dentro da sua rede Tailscale.

## Instalar

**Você precisa de:** Windows 11, placa de vídeo NVIDIA com driver instalado e uns 6 GB livres (mais ~50 MB por música). Sem GPU NVIDIA o Stemma funciona, mas a separação na CPU é bem mais lenta.

1. Baixe o `Stemma-Setup-vX.Y.Z.exe` da [última versão](https://github.com/Arthur-Luciani/stemma/releases/latest).
2. Abra. O instalador não tem assinatura de código, então o Windows avisa: clique em **Mais informações → Executar assim mesmo**.
3. Escolha onde guardar as músicas. Portas, HTTPS e Tailscale o instalador resolve sozinho e só pergunta quando precisa de você.
4. No fim, clique em **Abrir o Stemma** ou aponte o celular para o QR code.

Para atualizar, é só aceitar o aviso de versão nova no app ou rodar o instalador da versão nova. Se a atualização falhar, ele volta para a versão anterior com o banco intacto. Detalhes, rollback e logs estão em [docs/operacao.md](docs/operacao.md).

## Feito com

[audio-separator](https://github.com/nomadkaraoke/python-audio-separator) + BS-RoFormer SW (separação) · [yt-dlp](https://github.com/yt-dlp/yt-dlp) (download) · [FFmpeg](https://ffmpeg.org/) · [FastAPI](https://fastapi.tiangolo.com/) · [React](https://react.dev/) + [Vite](https://vite.dev/) · Web Audio API · [Tailscale](https://tailscale.com/)

## Uso responsável

O Stemma é feito para estudo e uso pessoal. Respeite os direitos autorais e os termos de uso dos serviços de onde vêm as músicas, e não redistribua stems de obras protegidas.

## Para desenvolvedores

Backend em FastAPI + SQLite, frontend em React + TypeScript, servidos juntos por um único processo que roda como serviço do Windows. Para rodar em dev, veja [docs/desenvolvimento.md](docs/desenvolvimento.md). As imagens daqui e do site saem de uma biblioteca de demonstração ([docs/demo/biblioteca.json](docs/demo/biblioteca.json)) com os dados, capas e ondas das músicas, sem o áudio, refeitas com `npm run prints` ou pelo workflow **Prints**. Arquitetura, regras e comandos estão no [CLAUDE.md](CLAUDE.md), e as decisões de arquitetura em [docs/decisions](docs/decisions).

## Licença

[MIT](LICENSE) © Arthur Luciani

[^tempo]: Medido no PC de referência, com GPU NVIDIA, contando o download.
